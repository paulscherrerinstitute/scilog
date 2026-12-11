import { HttpClient } from '@angular/common/http';
import { inject, Injectable, NgZone, OnDestroy } from '@angular/core';
import { firstValueFrom, Observable, ReplaySubject, timeout } from 'rxjs';
import { AppConfigService } from '../../app-config.service';
import { ServerSettingsService } from '../config/server-settings.service';

export interface AvatarLease {
  url: Observable<string | null>;
  release(): void;
}

type CachedAvatar = {
  url: ReplaySubject<string | null>;
  expiresAt: number;
  users: number;
  objectUrl?: string;
  retired: boolean;
  disposed: boolean;
  retryable: boolean;
  pending: boolean;
  retryTimer?: ReturnType<typeof setTimeout>;
  email: string;
};

/** Share requests, blob URLs and temporary-failure retries between an author's avatars. */
@Injectable({ providedIn: 'root' })
export class AvatarService implements OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly settings = inject(ServerSettingsService);
  private readonly config = inject(AppConfigService);
  private readonly zone = inject(NgZone);
  private readonly avatars = new Map<string, CachedAvatar>();
  // Active streams remain discoverable even when the bounded cache evicts their entry.
  private readonly activeAvatars = new Map<string, CachedAvatar>();
  private readonly entries = new Set<CachedAvatar>();
  private readonly maxEntries = 512;
  private destroyed = false;

  acquire(author: string | null | undefined): AvatarLease {
    const email = author?.trim().toLowerCase() ?? '';
    if (
      this.config.getConfig().gravatarEnabled === false ||
      this.destroyed ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+$/.test(email)
    ) {
      const url = new ReplaySubject<string | null>(1);
      url.next(null);
      url.complete();
      return { url: url.asObservable(), release: () => {} };
    }

    let entry = this.avatars.get(email) ?? this.activeAvatars.get(email);
    // A temporary failure retains its shared stream so mounted consumers see the retry.
    if (entry && !entry.retryable && !entry.pending && entry.expiresAt <= Date.now()) {
      this.avatars.delete(email);
      this.retire(entry);
      entry = undefined;
    }
    if (!entry) {
      entry = {
        url: new ReplaySubject<string | null>(1),
        expiresAt: Infinity,
        users: 0,
        retired: false,
        disposed: false,
        retryable: false,
        pending: false,
        email,
      };
      entry.url.next(null);
      this.entries.add(entry);
      if (this.avatars.size >= this.maxEntries) {
        const oldest = this.avatars.keys().next().value!;
        this.retire(this.avatars.get(oldest)!);
        this.avatars.delete(oldest);
      }
      this.avatars.set(email, entry);
    }
    entry.users++;
    this.activeAvatars.set(email, entry);
    if (!entry.pending && entry.expiresAt <= Date.now() && entry.retryable) {
      this.clearRetry(entry);
      void this.fetchImage(entry);
    } else if (!entry.pending && entry.expiresAt === Infinity) {
      void this.fetchImage(entry);
    } else {
      this.scheduleRetry(entry);
    }
    const acquired = entry;
    let released = false;
    return {
      url: entry.url.asObservable(),
      release: () => {
        if (released) return;
        released = true;
        acquired.users--;
        if (acquired.users === 0) {
          if (this.activeAvatars.get(email) === acquired) this.activeAvatars.delete(email);
          this.clearRetry(acquired);
          if (acquired.retired) this.dispose(acquired);
        }
      },
    };
  }

  private async fetchImage(entry: CachedAvatar): Promise<void> {
    if (entry.pending || entry.disposed) return;
    entry.pending = true;
    entry.retryable = false;
    try {
      const base = this.settings.getServerAddress().replace(/\/$/, '');
      const response = await firstValueFrom(
        this.http
          .get(`${base}/avatars`, {
            params: { email: entry.email },
            observe: 'response',
            responseType: 'blob',
          })
          // Five waves (32 active + 128 queued) can each take five seconds.
          // Allow that queue-inclusive budget plus five seconds for transport.
          .pipe(timeout(30000)),
      );
      if (entry.disposed) return;
      entry.expiresAt = Date.now() + (response.status === 204 ? 60 : 300) * 1000;
      const blob = response.body;
      if (response.status === 204) {
        entry.url.next(null);
      } else if (
        !blob?.size ||
        blob.size > 128 * 1024 ||
        !['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(blob.type)
      ) {
        throw new Error('Invalid avatar image');
      } else {
        entry.objectUrl = URL.createObjectURL(blob);
        entry.url.next(entry.objectUrl);
      }
    } catch {
      if (entry.disposed) return;
      entry.expiresAt = Date.now() + 60 * 1000;
      entry.retryable = true;
      entry.url.next(null);
    } finally {
      entry.pending = false;
      this.scheduleRetry(entry);
    }
  }

  private scheduleRetry(entry: CachedAvatar): void {
    if (
      entry.disposed ||
      !entry.retryable ||
      !entry.users ||
      entry.pending ||
      entry.retryTimer !== undefined
    )
      return;
    // A future retry must not keep Angular's application-stability checks pending.
    entry.retryTimer = this.zone.runOutsideAngular(() =>
      setTimeout(
        () => {
          entry.retryTimer = undefined;
          this.zone.run(() => {
            void this.fetchImage(entry);
          });
        },
        Math.max(0, entry.expiresAt - Date.now()),
      ),
    );
  }

  private clearRetry(entry: CachedAvatar): void {
    if (entry.retryTimer !== undefined) clearTimeout(entry.retryTimer);
    entry.retryTimer = undefined;
  }

  private retire(entry: CachedAvatar): void {
    entry.retired = true;
    if (entry.users === 0) this.dispose(entry);
  }

  private dispose(entry: CachedAvatar): void {
    if (entry.disposed) return;
    entry.disposed = true;
    this.clearRetry(entry);
    if (entry.objectUrl) URL.revokeObjectURL(entry.objectUrl);
    entry.url.complete();
    this.entries.delete(entry);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    for (const entry of this.entries) this.dispose(entry);
    this.avatars.clear();
    this.activeAvatars.clear();
  }
}

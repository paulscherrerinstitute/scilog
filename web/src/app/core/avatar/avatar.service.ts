import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, inject, Injectable, NgZone } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  concatWith,
  defer,
  EMPTY,
  finalize,
  map,
  NEVER,
  Observable,
  of,
  ReplaySubject,
  retry,
  share,
  startWith,
  timeout,
  TimeoutError,
} from 'rxjs';
import { AppConfigService } from '../../app-config.service';
import { ServerSettingsService } from '../config/server-settings.service';

// Angular reports network errors with status 0.
const retryableStatuses = new Set([0, 408, 429, 500, 502, 503, 504]);
const reuseWindowMs = 30_000;
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

@Injectable({ providedIn: 'root' })
export class AvatarService {
  private readonly http = inject(HttpClient);
  private readonly settings = inject(ServerSettingsService);
  private readonly config = inject(AppConfigService);
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);
  private readonly active = new Map<string, { url: Observable<string | null>; expires: number }>();

  urlFor(author: string | null | undefined): Observable<string | null> {
    const email = author?.trim().toLowerCase() ?? '';
    if (
      this.config.getConfig().gravatarEnabled === false ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+$/.test(email)
    ) {
      return of(null);
    }
    return defer(() => {
      const current = this.active.get(email);
      return current && current.expires > Date.now() ? current.url : this.load(email);
    });
  }

  private load(email: string): Observable<string | null> {
    const base = this.settings.getServerAddress().replace(/\/$/, '');
    let objectUrl: string | undefined;
    const url = this.http
      .get(`${base}/avatars`, {
        params: { email },
        observe: 'response',
        responseType: 'blob',
      })
      .pipe(
        timeout(30000), // Includes time spent in the backend download queue.
        map(({ status, body }) => {
          if (status === 204) {
            entry.expires = Date.now() + 60000;
            return null;
          }
          if (!body?.size || body.size > 128 * 1024 || !imageTypes.has(body.type.split(';')[0])) {
            throw new Error('Invalid avatar image');
          }
          objectUrl = URL.createObjectURL(body);
          entry.expires = Date.now() + 300000;
          return objectUrl;
        }),
        retry({
          delay: (error: unknown) =>
            error instanceof TimeoutError ||
            (error instanceof HttpErrorResponse && retryableStatuses.has(error.status))
              ? this.delayOutsideAngular(60_000)
              : EMPTY,
        }),
        startWith(null),
        // Keep HTTP completion from ending the shared stream before its views leave.
        concatWith(NEVER),
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (this.active.get(email) === entry) this.active.delete(email);
          if (objectUrl) URL.revokeObjectURL(objectUrl);
        }),
        share({
          connector: () => new ReplaySubject<string | null>(1),
          // Only cache completed lookups. Cancel pending downloads and retries immediately.
          resetOnRefCountZero: () => {
            const remaining = entry.expires - Date.now();
            return Number.isFinite(remaining) && remaining > 0
              ? this.delayOutsideAngular(Math.min(reuseWindowMs, remaining))
              : of(0);
          },
        }),
      );
    const entry = { url, expires: Infinity };
    this.active.set(email, entry);
    return url;
  }

  // Background timers should not keep Angular's stability checks waiting.
  private delayOutsideAngular(ms: number): Observable<void> {
    return new Observable((subscriber) => {
      const timer = this.zone.runOutsideAngular(() =>
        setTimeout(() => this.zone.run(() => subscriber.next()), ms),
      );
      return () => clearTimeout(timer);
    });
  }
}

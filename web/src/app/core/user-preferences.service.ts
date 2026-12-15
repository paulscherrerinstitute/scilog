import { Injectable, inject, signal, OnDestroy, computed } from '@angular/core';
import { AuthSessionService } from './auth-services/auth-session.service';
import { Subscription, firstValueFrom } from 'rxjs';
import { CollectionConfig, UserPreferences } from '@model/config';
import { UserInfo } from '@model/user-info';
import { UserPreferencesDataService } from '@shared/remote-data.service';

@Injectable({
  providedIn: 'root',
})
export class UserPreferencesService implements OnDestroy {
  private readonly preferences = signal<UserPreferences | undefined>(undefined);
  private readonly identity = signal<UserInfo>({});
  /** Collections available to the current account. */
  readonly collectionConfigs = computed<CollectionConfig[]>(
    () => this.preferences()?.collections ?? [],
  );

  private userInfoRequest?: Promise<void>;
  subscriptions: Subscription[] = [];

  private session = 0;

  constructor(private dataService: UserPreferencesDataService) {
    const auth = inject(AuthSessionService);
    this.subscriptions.push(
      auth.changes.subscribe(() => {
        this.session++;
        this.userInfoRequest = undefined;
        this.userInfo = {};
        this.preferences.set(undefined);
        if (auth.token) this.load();
      }),
    );
    this.load();
  }

  private load(): void {
    const session = this.session;
    this.subscriptions.push(
      this.dataService.getUserPreferences$().subscribe({
        next: (data) => {
          if (session !== this.session) return;
          if (data.length) {
            this.preferences.set(data.at(-1));
            for (const pref of data.slice(0, -1)) {
              void this.dataService
                .deleteUserPreferences(pref.id)
                .catch((error) => console.error('Could not delete duplicate preferences', error));
            }
          } else {
            void this.createDefaults();
          }
        },
        error: (error) => {
          if (error?.statusText && error.statusText == 'Unauthorized') {
            console.warn(
              'Could not load user preferences: unauthorized',
              error?.message ?? String(error),
            );
          } else if (error?.statusText && error.statusText == 'Unknown Error') {
            console.error('Please check the server connection.', error);
          } else {
            console.error('There was an error!', error);
          }
        },
      }),
    );

    void this.ensureUserInfo().catch(() => console.error('Could not load user information'));
  }

  /** Reuse the startup request, but allow a fresh attempt after a failed lookup. */
  ensureUserInfo(): Promise<void> {
    if (this.userInfo.username) return Promise.resolve();
    const session = this.session;
    return (this.userInfoRequest ??= firstValueFrom(this.dataService.getUserInfo$())
      .then((info) => {
        if (session !== this.session) throw new Error('Session changed');
        if (!info?.username) throw new Error('Missing username');
        this.userInfo = info;
      })
      .finally(() => {
        if (session === this.session) this.userInfoRequest = undefined;
      }));
  }

  public set userInfo(data: UserInfo) {
    this.identity.set(data);
  }

  /** Synchronous profile for guards, commands and templates. */
  public get userInfo(): UserInfo {
    return this.identity();
  }

  private async createDefaults(): Promise<void> {
    const defaults: UserPreferences = {
      collections: [{ name: 'All logbooks', description: 'All logbooks', filter: '' }],
    };
    this.preferences.set(defaults);
    try {
      const { id } = await this.dataService.postUserPreferences(defaults);
      if (this.preferences() === defaults) this.preferences.set({ ...defaults, id });
    } catch (error) {
      if (this.preferences() === defaults)
        console.error('Could not save default preferences', error);
    }
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach((sub) => {
      sub.unsubscribe();
    });
  }
}

import { Injectable, inject, OnDestroy } from '@angular/core';
import { AuthSessionService } from './auth-services/auth-session.service';
import { BehaviorSubject, Subscription, firstValueFrom } from 'rxjs';
import { CollectionConfig, UserPreferences } from '@model/config';
import { UserInfo } from '@model/user-info';
import { UserPreferencesDataService } from '@shared/remote-data.service';

@Injectable({
  providedIn: 'root',
})
export class UserPreferencesService implements OnDestroy {
  collectionConfigs: CollectionConfig[] = [];

  private collectionConfigSource = new BehaviorSubject(this.collectionConfigs);
  public currentCollectionsConfig = this.collectionConfigSource.asObservable();

  private userInfoRequest?: Promise<void>;
  _userInfo: UserInfo = {};
  private userInfoSource = new BehaviorSubject(this._userInfo);
  public currentUserInfo = this.userInfoSource.asObservable();

  public userPreferences: UserPreferences;
  // public logbook: Logbooks = {};
  // public lastView: Views;

  subscriptions: Subscription[] = [];

  private session = 0;

  constructor(private dataService: UserPreferencesDataService) {
    const auth = inject(AuthSessionService);
    this.subscriptions.push(
      auth.changes.subscribe(() => {
        this.session++;
        this.userInfoRequest = undefined;
        this.userInfo = {};
        this.userPreferences = undefined;
        this.collectionConfigs = [];
        this.collectionConfigSource.next([]);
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
          if (data.length == 1) {
            console.log('UserPreferences:', data);
            this.userPreferences = data[0];
            this.collectionConfigs = data[0].collections;
          } else if (data.length > 1) {
            console.warn('Found duplicate user preferences; deleting older entries');
            this.userPreferences = data.pop();
            this.collectionConfigs = this.userPreferences.collections;
            for (const pref of data) {
              this.deleteUserPreference(pref.id);
            }
          } else {
            console.log('uploading default user preferences');
            this.getDefaultUserPreferences();
            this.postUserPreferences();
          }

          this.collectionConfigSource.next(this.collectionConfigs);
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
    this._userInfo = data;
    this.userInfoSource.next(this.userInfo);
  }

  public get userInfo(): UserInfo {
    return this._userInfo;
  }

  private async postUserPreferences() {
    const prefs = this.userPreferences;
    const data = await this.dataService.postUserPreferences(prefs);
    prefs.id = data.id;
  }

  private async deleteUserPreference(id: string) {
    await this.dataService.deleteUserPreferences(id);
  }

  getDefaultUserPreferences(): void {
    this.userPreferences = {
      collections: [
        {
          name: 'All logbooks',
          description: 'All logbooks',
          filter: '',
        },
      ],
    };
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach((sub) => {
      sub.unsubscribe();
    });
  }
}

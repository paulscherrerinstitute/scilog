import { TestBed } from '@angular/core/testing';

import { UserPreferencesService } from './user-preferences.service';
import { UserPreferencesDataService } from '@shared/remote-data.service';
import { AuthSessionService } from './auth-services/auth-session.service';
import { deferred } from '../../testing/deferred';
import { of, Subject, from, throwError } from 'rxjs';

describe('UserPreferencesService', () => {
  let service: UserPreferencesService;
  let dataServiceSpy: any;

  dataServiceSpy = {
    getUserPreferences$: vi.fn().mockName('UserPreferencesDataService.getUserPreferences$'),
    getUserInfo$: vi.fn().mockName('UserPreferencesDataService.getUserInfo$'),
    postUserPreferences: vi.fn().mockName('UserPreferencesDataService.postUserPreferences'),
  };
  dataServiceSpy.getUserPreferences$.mockReturnValue(of([]));
  dataServiceSpy.getUserInfo$.mockReturnValue(of({ username: 'alice' }));
  dataServiceSpy.postUserPreferences.mockResolvedValue({ id: '1' });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        UserPreferencesService,
        { provide: UserPreferencesDataService, useValue: dataServiceSpy },
      ],
    });
    dataServiceSpy.getUserInfo$.mockClear();
  });

  it('clears the account and ignores late collection reads after logout', () => {
    const previous = new Subject();
    dataServiceSpy.getUserPreferences$.mockReturnValueOnce(previous);
    service = TestBed.inject(UserPreferencesService);
    service.userInfo = { username: 'previous' };
    previous.next([{ collections: [{ name: 'previous' }] }]);
    expect(service.collectionConfigs()).toEqual([{ name: 'previous' }]);
    TestBed.inject(AuthSessionService).end();
    previous.next([{ collections: [{ name: 'stale' }] }]);
    expect(service.collectionConfigs()).toEqual([]);
    expect(service.userInfo).toEqual({});
  });

  it('ignores profile completion from a previous session', async () => {
    const previous = deferred<{ username: string }>();
    dataServiceSpy.getUserInfo$.mockReturnValueOnce(from(previous.promise));
    service = TestBed.inject(UserPreferencesService);
    const first = service.ensureUserInfo();
    TestBed.inject(AuthSessionService)['changed'].next();
    await service.ensureUserInfo();
    previous.resolve({ username: 'old' });
    await expect(first).rejects.toThrow('Session changed');
    expect(service.userInfo.username).toBe('alice');
  });

  it('shares a pending profile lookup and recovers from a failed startup request', async () => {
    dataServiceSpy.getUserInfo$.mockReturnValueOnce(throwError(() => new Error('offline')));
    service = TestBed.inject(UserPreferencesService);
    const pending = service.ensureUserInfo();
    expect(service.ensureUserInfo()).toBe(pending);
    await expect(pending).rejects.toThrow('offline');
    expect(dataServiceSpy.getUserInfo$).toHaveBeenCalledTimes(1);
    await service.ensureUserInfo();
    expect(service.userInfo.username).toBe('alice');
    await service.ensureUserInfo();
    expect(dataServiceSpy.getUserInfo$).toHaveBeenCalledTimes(2);
  });
});

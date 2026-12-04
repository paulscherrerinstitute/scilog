import { TestBed } from '@angular/core/testing';

import { UserPreferencesService } from './user-preferences.service';
import { UserPreferencesDataService } from '@shared/remote-data.service';
import { of } from 'rxjs';

describe('UserPreferencesService', () => {
  let service: UserPreferencesService;
  let dataServiceSpy: any;

  dataServiceSpy = jasmine.createSpyObj('UserPreferencesDataService', [
    'getUserPreferences',
    'getUserInfo',
    'postUserPreferences',
  ]);
  dataServiceSpy.getUserPreferences.and.returnValue(of({}));
  dataServiceSpy.postUserPreferences.and.returnValue(Promise.resolve({ id: '1' }));

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        UserPreferencesService,
        { provide: UserPreferencesDataService, useValue: dataServiceSpy },
      ],
    });
    service = TestBed.inject(UserPreferencesService);
  });

  it('publishes the default collection for a new account', () => {
    service.getDefaultUserPreferences();
    expect(service.currentCollectionsConfig()).toEqual(service.userPreferences.collections);
    expect(service.currentCollectionsConfig()[0].name).toBe('All logbooks');
  });

  it('publishes updated user identity', () => {
    service.userInfo = { username: 'scientist' };
    expect(service.currentUserInfo()).toEqual({ username: 'scientist' });
    expect(service.userInfo).toBe(service.currentUserInfo());
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});

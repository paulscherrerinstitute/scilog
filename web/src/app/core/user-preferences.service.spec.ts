import { TestBed } from '@angular/core/testing';

import { UserPreferencesService } from './user-preferences.service';
import { UserPreferencesDataService } from '@shared/remote-data.service';
import { of } from 'rxjs';

describe('UserPreferencesService', () => {
  let service: UserPreferencesService;
  let dataServiceSpy: any;

  dataServiceSpy = {
    getUserPreferences$: vi.fn().mockName('UserPreferencesDataService.getUserPreferences$'),
    getUserInfo: vi.fn().mockName('UserPreferencesDataService.getUserInfo'),
    postUserPreferences: vi.fn().mockName('UserPreferencesDataService.postUserPreferences'),
  };
  dataServiceSpy.getUserPreferences$.mockReturnValue(of({}));
  dataServiceSpy.postUserPreferences.mockResolvedValue({ id: '1' });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        UserPreferencesService,
        { provide: UserPreferencesDataService, useValue: dataServiceSpy },
      ],
    });
    service = TestBed.inject(UserPreferencesService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});

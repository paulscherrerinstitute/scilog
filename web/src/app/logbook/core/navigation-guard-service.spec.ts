import { TestBed } from '@angular/core/testing';

import { NavigationGuardService } from './navigation-guard-service';
import { LogbookInfoService } from 'src/app/core/logbook-info.service';

describe('CanDeactivateGuard', () => {
  let service: NavigationGuardService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        NavigationGuardService,
        { provide: LogbookInfoService, useValue: { logbookInfo: { id: 'id' } } },
      ],
    });
    service = TestBed.inject(NavigationGuardService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should return true on back', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    expect(service.canDeactivate({ canDeactivate: () => false })).toBe(true);
  });

  it('should return false on back', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    expect(service.canDeactivate({ canDeactivate: () => false })).toBe(false);
  });
});

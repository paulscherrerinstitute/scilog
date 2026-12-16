import { TestBed } from '@angular/core/testing';

import { NavigationGuardService } from './navigation-guard-service';

describe('CanDeactivateGuard', () => {
  let service: NavigationGuardService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [NavigationGuardService],
    });
    service = TestBed.inject(NavigationGuardService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it.each([true, false])('asks before it leaves a page that would lose something: %s', (answer) => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(answer);
    expect(service.canDeactivate({ canDeactivate: () => false })).toBe(answer);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('asks nothing when the page loses nothing', () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    expect(service.canDeactivate({ canDeactivate: () => true })).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });
});

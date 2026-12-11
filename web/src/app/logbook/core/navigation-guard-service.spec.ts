import { TestBed } from '@angular/core/testing';

import {
  ActivatedRouteSnapshot,
  DefaultUrlSerializer,
  RouterStateSnapshot,
  convertToParamMap,
} from '@angular/router';

import { ComponentCanDeactivate, NavigationGuardService } from './navigation-guard-service';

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

  const at = (url: string) =>
    ({
      url,
      root: { queryParamMap: convertToParamMap(new DefaultUrlSerializer().parse(url).queryParams) },
    }) as unknown as RouterStateSnapshot;
  const leave = (page: ComponentCanDeactivate, from: string, to: string) =>
    service.canDeactivate(page, {} as ActivatedRouteSnapshot, at(from), at(to));

  it.each([true, false])('asks before it leaves a page that would lose something: %s', (answer) => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(answer);
    expect(leave({ canDeactivate: () => false }, '/logbooks/A/dashboard', '/overview')).toBe(
      answer,
    );
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('asks nothing when the page loses nothing', () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    expect(leave({ canDeactivate: () => true }, '/logbooks/A/dashboard', '/overview')).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it.each([
    ['/logbooks/A/dashboard-item?id=1', '2'],
    ['/logbooks/A/dashboard-item?id=1&entry=x#top', '2'],
    ['/logbooks/A/dashboard-item(settings:viewSettings)?id=1', '2'],
  ])('tells a page that stays which query comes next: %s', (from, next) => {
    const canDeactivate = vi.fn().mockReturnValue(true);
    leave({ canDeactivate }, from, `/logbooks/A/dashboard-item?id=${next}`);
    expect(canDeactivate.mock.calls[0][0].get('id')).toBe(next);
  });

  it.each(['/logbooks/B/dashboard-item?id=1', '/logbooks/A/dashboard', '/overview'])(
    'tells a page that goes nothing about the query: %s',
    (to) => {
      const canDeactivate = vi.fn().mockReturnValue(true);
      leave({ canDeactivate }, '/logbooks/A/dashboard-item?id=1', to);
      expect(canDeactivate).toHaveBeenCalledExactlyOnceWith(undefined);
    },
  );
});

import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, RouteReuseStrategy } from '@angular/router';
import { AppRoutingModule, routes } from './app-routing.module';

describe('AppRoutingModule', () => {
  it('gives every logbook a page of its own and keeps the page within one logbook', () => {
    TestBed.configureTestingModule({ imports: [AppRoutingModule] });
    const reuse = TestBed.inject(RouteReuseStrategy);
    const logbookPage = routes
      .flatMap(({ children }) => children ?? [])
      .find(({ path }) => path === 'logbooks/:logbookId');
    const at = (logbookId: string) =>
      ({ routeConfig: logbookPage, params: { logbookId } }) as unknown as ActivatedRouteSnapshot;
    expect(logbookPage).toBeDefined();
    expect(reuse.shouldReuseRoute(at('first'), at('first'))).toBe(true);
    expect(reuse.shouldReuseRoute(at('second'), at('first'))).toBe(false);
  });
});

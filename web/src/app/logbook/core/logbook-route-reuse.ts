import { Injectable } from '@angular/core';
import { ActivatedRouteSnapshot, BaseRouteReuseStrategy } from '@angular/router';

// The browser history can lead from one logbook straight to another: that one gets a page of its own.
@Injectable()
export class LogbookRouteReuse extends BaseRouteReuseStrategy {
  override shouldReuseRoute(future: ActivatedRouteSnapshot, curr: ActivatedRouteSnapshot): boolean {
    return (
      super.shouldReuseRoute(future, curr) && future.params.logbookId === curr.params.logbookId
    );
  }
}

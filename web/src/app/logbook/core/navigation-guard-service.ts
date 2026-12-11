import { Injectable } from '@angular/core';
import { ActivatedRouteSnapshot, ParamMap, RouterStateSnapshot } from '@angular/router';
import { Observable } from 'rxjs';

export interface ComponentCanDeactivate {
  canDeactivate: (onlyNewQuery?: ParamMap) => boolean | Observable<boolean>;
}

const pathOf = ({ url }: RouterStateSnapshot) => url.split(/[(?#]/)[0];

@Injectable()
export class NavigationGuardService {
  canDeactivate(
    component: ComponentCanDeactivate,
    _route: ActivatedRouteSnapshot,
    from: RouterStateSnapshot,
    to: RouterStateSnapshot,
  ): boolean | Observable<boolean> {
    return (
      component.canDeactivate(pathOf(from) === pathOf(to) ? to.root.queryParamMap : undefined) ||
      confirm('Leave this page? What you have not sent or saved yet will be lost.')
    );
  }
}

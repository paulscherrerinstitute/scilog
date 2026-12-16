import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

export interface ComponentCanDeactivate {
  canDeactivate: () => boolean | Observable<boolean>;
}

@Injectable()
export class NavigationGuardService {
  canDeactivate(component: ComponentCanDeactivate): boolean | Observable<boolean> {
    return (
      component.canDeactivate() ||
      confirm('Leave this page? What you have not sent or saved yet will be lost.')
    );
  }
}

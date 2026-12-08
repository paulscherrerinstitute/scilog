import { Directive, output } from '@angular/core';
import { ResizedEvent } from '../app/core/directives/resized.directive';

/** Component tests emit resize events explicitly; the real directive has its own tests. */
@Directive({ selector: '[appResized]' })
export class ResizedStubDirective {
  appResized = output<ResizedEvent>();
}

import { Directive, effect, inject, input, untracked } from '@angular/core';
import { Menu, MenuItem, MenuTrigger } from '@angular/aria/menu';
import { CdkConnectedOverlay, ConnectedPosition } from '@angular/cdk/overlay';

/** The panel hangs below its button, or stands above it where there is no room below. */
const PLACES = {
  start: [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 4 },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -4 },
  ],
  end: [
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 4 },
    { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -4 },
  ],
} satisfies Record<string, ConnectedPosition[]>;

/**
 * Where an Angular Aria menu is shown: the template appears next to its button while the menu is
 * open. Angular Aria brings the keyboard, the focus and the roles, but no panel of its own.
 *
 * ```html
 * <button ngMenuTrigger #more="ngMenuTrigger" [menu]="menu()">More</button>
 * <ng-template [appMenuPanel]="more">
 *   <div ngMenu #menu="ngMenu" class="sl-menu" (itemSelected)="run($event)">
 *     <div ngMenuItem class="sl-menu__item" value="edit">Edit</div>
 *   </div>
 * </ng-template>
 * ```
 */
@Directive({
  selector: 'ng-template[appMenuPanel]',
  hostDirectives: [CdkConnectedOverlay],
})
export class MenuPanelDirective {
  /** The button that opens the menu. */
  readonly trigger = input.required<MenuTrigger<string>>({ alias: 'appMenuPanel' });
  /** The edge of the button the panel lines up with. */
  readonly appMenuPanelEdge = input<keyof typeof PLACES>('end');

  private readonly overlay = inject(CdkConnectedOverlay, { self: true });

  constructor() {
    effect(() => {
      this.overlay.origin = this.trigger().element;
      this.overlay.positions = PLACES[this.appMenuPanelEdge()];
      const open = this.trigger().expanded();
      untracked(() => (open ? this.overlay.attachOverlay() : this.overlay.detachOverlay()));
    });
  }
}

/** What a component imports to show a menu, see MenuPanelDirective. */
export const MENU = [Menu, MenuItem, MenuTrigger, MenuPanelDirective] as const;

import { afterNextRender, Directive, inject, Injector } from '@angular/core';
import { Grid } from '@angular/aria/grid';

const MOVES = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];

/**
 * Keeps up with the keyboard in a grid whose cells are active without having the focus
 * (`focusMode="activedescendant"`): the active cell is scrolled into view, and an arrow key pressed
 * on a button in a cell goes on from that cell.
 */
@Directive({
  selector: '[ngGrid][appGridKeys]',
  host: { '(keydown)': 'onKey($event)' },
})
export class GridKeysDirective {
  private readonly grid = inject(Grid);
  private readonly injector = inject(Injector);

  protected onKey(event: KeyboardEvent) {
    if (!MOVES.includes(event.key)) return;
    if (event.target !== this.grid.element) this.grid.element.focus({ preventScroll: true });
    afterNextRender(
      { read: () => this.grid.scrollActiveCellIntoView() },
      { injector: this.injector },
    );
  }
}

import {
  afterNextRender,
  Component,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  viewChildren,
} from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { FeedTagFilter } from '../feed-tag-filter';

@Component({
  selector: 'app-feed-tag-filter-bar',
  templateUrl: './feed-tag-filter-bar.component.html',
  styleUrl: './feed-tag-filter-bar.component.scss',
  imports: [MatIcon],
})
export class FeedTagFilterBarComponent {
  readonly count = input(0);
  /** The bar went away while it held the focus. */
  readonly closed = output<void>();

  protected readonly filter = inject(FeedTagFilter);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly injector = inject(Injector);
  private readonly removeButtons = viewChildren<ElementRef<HTMLElement>>('removeButton');

  /** Put the focus on the tag at this place, or on the last one. */
  focusTag(index = Infinity): void {
    const buttons = this.removeButtons();
    buttons[Math.min(index, buttons.length - 1)]?.nativeElement.focus();
  }

  protected remove(tag: string, index: number): void {
    const focused = this.holdsFocus();
    this.filter.remove(tag);
    if (!focused) return;
    if (!this.filter.active()) this.closed.emit();
    // The pressed button goes with its tag: the next one takes its place.
    else afterNextRender(() => this.focusTag(index), { injector: this.injector });
  }

  protected clear(): void {
    const focused = this.holdsFocus();
    this.filter.clear();
    if (focused) this.closed.emit();
  }

  private holdsFocus(): boolean {
    return this.host.nativeElement.contains(document.activeElement);
  }
}

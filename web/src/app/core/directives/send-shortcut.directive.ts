import { DestroyRef, Directive, ElementRef, inject, output } from '@angular/core';

export const onMac = () => /Macintosh|iPad|iPhone/.test(navigator.userAgent);

export const sendKeys = () => (onMac() ? 'meta.enter' : 'control.enter');

export const sendKeysLabel = () => (onMac() ? 'Cmd + Enter' : 'Ctrl + Enter');

// macOS sends no keyup for a key while Cmd is held.
@Directive({ selector: '[appSendShortcut]' })
export class SendShortcutDirective {
  readonly appSendShortcut = output<void>();

  constructor() {
    const element: HTMLElement = inject(ElementRef).nativeElement;
    let afterChipEdit: KeyboardEvent = null;
    const isSend = (event: KeyboardEvent) =>
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.altKey &&
      !event.isComposing &&
      (event.ctrlKey || (event.metaKey && onMac()));
    const send = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) this.appSendShortcut.emit();
    };
    const onCapture = (event: KeyboardEvent) => {
      if (!isSend(event)) return;
      // A Material chip being renamed keeps the new name only when Enter reaches it.
      if ((event.target as Element).closest?.('.mat-mdc-chip-editing')) afterChipEdit = event;
      else send(event);
    };
    const onBubble = (event: KeyboardEvent) => {
      if (event !== afterChipEdit) return;
      afterChipEdit = null;
      send(event);
    };
    element.addEventListener('keydown', onCapture, { capture: true });
    element.addEventListener('keydown', onBubble);
    inject(DestroyRef).onDestroy(() => {
      element.removeEventListener('keydown', onCapture, { capture: true });
      element.removeEventListener('keydown', onBubble);
    });
  }
}

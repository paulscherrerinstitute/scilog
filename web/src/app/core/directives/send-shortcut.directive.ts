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
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.isComposing) return;
      if (!event.ctrlKey && !(event.metaKey && onMac())) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) this.appSendShortcut.emit();
    };
    element.addEventListener('keydown', onKeydown, { capture: true });
    inject(DestroyRef).onDestroy(() =>
      element.removeEventListener('keydown', onKeydown, { capture: true }),
    );
  }
}

import { DestroyRef, Directive, ElementRef, inject, output } from '@angular/core';

/** True on a Mac, and on an iPad with a keyboard. */
export const onMac = () => /Macintosh|iPad|iPhone/.test(navigator.userAgent);

/** The shortcut that sends what is written, as `Hotkeys` writes it. */
export const sendKeys = () => (onMac() ? 'meta.enter' : 'control.enter');

/** The same shortcut, as it is written on the screen. */
export const sendKeysLabel = () => (onMac() ? 'Cmd + Enter' : 'Ctrl + Enter');

/**
 * Emits when the shortcut to send is pressed inside the element: Cmd+Enter on a Mac, Ctrl+Enter
 * elsewhere. On a Mac, Ctrl+Enter still works too.
 *
 * The key is taken on its way down to the editor, which would otherwise start a new line. Waiting
 * for its release does not work: a Mac does not report that a key was released while Cmd is held.
 */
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

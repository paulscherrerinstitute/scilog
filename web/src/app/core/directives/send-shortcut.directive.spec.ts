import type { Mock } from 'vitest';
import { Component } from '@angular/core';
import { MatChipsModule } from '@angular/material/chips';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SendShortcutDirective, sendKeys, sendKeysLabel } from './send-shortcut.directive';

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/158.0.0.0';
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:150.0) Gecko/20100101 Firefox/150.0';

@Component({
  template: `<div (appSendShortcut)="sent = sent + 1"><textarea></textarea></div>`,
  imports: [SendShortcutDirective],
})
class HostComponent {
  sent = 0;
}

@Component({
  template: `<div (appSendShortcut)="sentWith.push(name)">
    <mat-chip-grid #grid>
      <mat-chip-row [editable]="true" (edited)="name = $event.value">{{ name }}</mat-chip-row>
      <input [matChipInputFor]="grid" />
    </mat-chip-grid>
  </div>`,
  imports: [MatChipsModule, SendShortcutDirective],
})
class TagHostComponent {
  name = 'old';
  sentWith: string[] = [];
}

describe('SendShortcutDirective', () => {
  let fixture: ComponentFixture<HostComponent>;
  let editor: HTMLTextAreaElement;
  let heard: Mock<(event: KeyboardEvent) => void>;

  const on = (userAgent: string) =>
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
  const press = (options: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...options });
    editor.dispatchEvent(event);
    return event;
  };
  const sent = () => fixture.componentInstance.sent;

  beforeEach(() => {
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    editor = fixture.nativeElement.querySelector('textarea');
    heard = vi.fn();
    editor.addEventListener('keydown', heard);
  });

  it('sends with Cmd+Enter on a Mac, and the editor starts no new line', () => {
    on(MAC);
    const event = press({ key: 'Enter', metaKey: true });
    expect(sent()).toBe(1);
    expect(event.defaultPrevented).toBe(true);
    expect(heard).not.toHaveBeenCalled();
    expect([sendKeys(), sendKeysLabel()]).toEqual(['meta.enter', 'Cmd + Enter']);
  });

  it('still sends with Ctrl+Enter on a Mac', () => {
    on(MAC);
    press({ key: 'Enter', ctrlKey: true });
    expect(sent()).toBe(1);
  });

  for (const [name, userAgent] of [
    ['Windows', WINDOWS],
    ['Linux', LINUX],
  ]) {
    it(`sends with Ctrl+Enter on ${name}, not with the Windows key`, () => {
      on(userAgent);
      press({ key: 'Enter', metaKey: true });
      expect(sent()).toBe(0);
      const event = press({ key: 'Enter', ctrlKey: true });
      expect(sent()).toBe(1);
      expect(event.defaultPrevented).toBe(true);
      expect([sendKeys(), sendKeysLabel()]).toEqual(['control.enter', 'Ctrl + Enter']);
    });
  }

  it('leaves every other key to the editor', () => {
    on(MAC);
    press({ key: 'Enter' });
    press({ key: 'Enter', shiftKey: true });
    press({ key: 'Enter', altKey: true, shiftKey: true });
    press({ key: 'b', metaKey: true });
    expect(sent()).toBe(0);
    expect(heard).toHaveBeenCalledTimes(4);
  });

  it('sends once while the keys are held down', () => {
    on(WINDOWS);
    press({ key: 'Enter', ctrlKey: true });
    press({ key: 'Enter', ctrlKey: true, repeat: true });
    expect(sent()).toBe(1);
  });
});

describe('SendShortcutDirective with a tag being renamed', () => {
  it('sends the new name of the tag', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(WINDOWS);
    const fixture = TestBed.createComponent(TagHostComponent);
    fixture.detectChanges();
    fixture.nativeElement
      .querySelector('.mat-mdc-chip-action')
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    fixture.detectChanges();
    await fixture.whenStable();
    const name: HTMLElement = fixture.nativeElement.querySelector('[contenteditable]');
    name.textContent = 'new';
    name.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        keyCode: 13,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      } as KeyboardEventInit),
    );
    expect(fixture.componentInstance.sentWith).toEqual(['new']);
  });
});

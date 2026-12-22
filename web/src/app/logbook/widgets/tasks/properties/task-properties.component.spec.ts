import { TestBed } from '@angular/core/testing';
import { Dialog } from '@angular/cdk/dialog';
import { TaskPropertiesComponent } from './task-properties.component';

describe('Task properties due date', () => {
  async function setup(task = {}) {
    await TestBed.configureTestingModule({
      imports: [TaskPropertiesComponent],
    }).compileComponents();
    const fixture = TestBed.createComponent(TaskPropertiesComponent);
    fixture.componentRef.setInput('task', { tags: [], ...task });
    fixture.componentRef.setInput('tags', []);
    fixture.componentRef.setInput('sections', []);
    fixture.detectChanges();
    document.body.appendChild(fixture.nativeElement);
    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    const button: HTMLButtonElement = fixture.nativeElement.querySelector(
      'button[aria-label="Due date"]',
    );
    const open = async () => {
      button.focus();
      button.click();
      fixture.detectChanges();
      await fixture.whenStable();
      return document.querySelector<HTMLElement>('[role="dialog"][aria-label="Due date"]')!;
    };
    return { fixture, button, changed, open };
  }

  afterEach(() => {
    TestBed.inject(Dialog).closeAll();
    document.querySelectorAll('app-task-properties').forEach((e) => e.remove());
  });

  it('opens a calendar anchored to the button instead of a centred dialog', async () => {
    const { open } = await setup();
    const dialog = await open();
    expect(dialog).toBeTruthy();
    expect(dialog.querySelector('mat-calendar')).toBeTruthy();
    expect(dialog.closest('.cdk-overlay-connected-position-bounding-box')).toBeTruthy();
    expect(dialog.closest('.cdk-global-overlay-wrapper')).toBeNull();
  });

  it('closes on Escape without a change and returns focus to the button', async () => {
    const { fixture, button, changed, open } = await setup();
    const dialog = await open();
    expect(dialog.contains(document.activeElement)).toBe(true);
    // CDK overlays read the legacy keyCode.
    const escape = { key: 'Escape', keyCode: 27, bubbles: true } as KeyboardEventInit;
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', escape));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(dialog.isConnected).toBe(false);
    expect(document.activeElement).toBe(button);
    expect(changed).not.toHaveBeenCalled();
    expect(fixture.componentInstance.pickerOpen()).toBe(false);
  });

  it('applies the chosen day and can clear an existing date', async () => {
    const { fixture, changed, open } = await setup({
      dueAt: '2026-12-24T12:00:00.000Z',
      dueHasTime: false,
    });
    let dialog = await open();
    const click = (name: string) =>
      [...dialog.querySelectorAll('button')].find((b) => b.textContent!.trim() === name)!.click();
    click('Tomorrow');
    click('Apply');
    await fixture.whenStable();
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    expect(new Date(changed.mock.calls[0][0].dueAt).toDateString()).toBe(tomorrow.toDateString());
    expect(changed.mock.calls[0][0].dueHasTime).toBe(false);
    dialog = await open();
    click('Clear');
    await fixture.whenStable();
    expect(changed).toHaveBeenLastCalledWith({ dueAt: null, dueHasTime: false });
  });
});

import { TestBed } from '@angular/core/testing';
import { TaskComposerComponent } from './task-composer.component';
import { Tasks } from '@model/tasks';

describe('Task composer', () => {
  async function setup() {
    await TestBed.configureTestingModule({ imports: [TaskComposerComponent] }).compileComponents();
    const fixture = TestBed.createComponent(TaskComposerComponent);
    const component = fixture.componentInstance;
    fixture.componentRef.setInput('parentId', 'book');
    fixture.componentRef.setInput('tags', ['beamline']);
    fixture.componentRef.setInput('sections', [
      { id: 'measurements', kind: 'section', content: 'Measurements' } as Tasks,
    ]);
    fixture.componentRef.setInput('saveTask', vi.fn().mockResolvedValue(undefined));
    fixture.detectChanges();
    await fixture.whenStable();
    return { component, fixture };
  }
  it.each(['Set pressure at 5 bar', 'Buy milk', 'Look at 3 proposals', 'Replace the sun sensor'])(
    'saves "%s" intact on Enter without adding a due date',
    async (content) => {
      const { component, fixture } = await setup();
      const input: HTMLTextAreaElement = fixture.nativeElement.querySelector('textarea');
      input.value = content;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      fixture.detectChanges();
      expect(component.highlighted()).toEqual([]);
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await fixture.whenStable();
      expect(component.saveTask()).toHaveBeenCalledExactlyOnceWith({
        content,
        tags: [],
        parentId: 'book',
      });
    },
  );

  it('keeps dismissed words through surrounding edits and recognizes new fields', async () => {
    const { component } = await setup();
    component.change('Review tomorrow @beam');
    component.makeLiteral('date');
    component.makeLiteral('tags');
    component.change('Please review tomorrow @beam');
    component.change('Please review tomorrow @beam on Friday @other');
    expect(component.draft().content).toBe('Please review tomorrow @beam');
    expect(component.draft().tags).toEqual(['other']);
    expect(component.draft().dueAt).toBeTruthy();
  });
  it('dismisses suggestions first and preserves line breaks when accepting one', async () => {
    const { component } = await setup();
    const cancel = vi.spyOn(component.cancelled, 'emit');
    component.change('Scan\n@bea');
    component.key(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(component.suggestions()).toEqual([]);
    expect(cancel).not.toHaveBeenCalled();
    component.change('Scan\n@beam');
    component.key(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(component.text()).toBe('Scan\n@beamline ');
    expect(component.draft()).toEqual({ content: 'Scan', tags: ['beamline'] });
    component.change('Scan\n/Mea');
    component.accept('Measurements');
    expect(component.text()).toBe('Scan\n/Measurements ');
    expect(component.draft().parentId).toBe('measurements');
  });
  it('keeps only the highlight at the caret, then falls back to the last in text order', async () => {
    const { component, fixture } = await setup();
    const cancel = vi.spyOn(component.cancelled, 'emit');
    const input: HTMLTextAreaElement = fixture.nativeElement.querySelector('textarea');
    const text = 'Scan @one tomorrow @two /Measurements ';
    component.change(text);
    fixture.detectChanges();
    await fixture.whenStable();
    const escape = () =>
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const highlights = () =>
      Array.from(
        fixture.nativeElement.querySelectorAll('[data-field]'),
        (node: HTMLElement) => node.textContent,
      );
    expect(highlights()).toEqual(['@one', 'tomorrow', '@two', '/Measurements']);
    input.setSelectionRange(7, 7);
    escape();
    fixture.detectChanges();
    expect(component.draft().tags).toEqual(['two']);
    expect(component.draft().content).toBe('Scan @one');
    input.setSelectionRange(0, 0);
    escape();
    fixture.detectChanges();
    expect(highlights()).toEqual(['tomorrow', '@two']);
    expect(component.draft().parentId).toBeUndefined();
    expect(component.text()).toBe(text);
    expect(cancel).not.toHaveBeenCalled();
  });
  it('keeps a literal tag between the two parts of a date', async () => {
    const { component, fixture } = await setup();
    const input: HTMLTextAreaElement = fixture.nativeElement.querySelector('textarea');
    component.change('Review tomorrow @beam 14:00');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(
      component.highlighted().map((span) => component.text().slice(span.start, span.end)),
    ).toEqual(['tomorrow', '@beam', '14:00']);
    input.setSelectionRange(18, 18);
    component.key(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(component.draft().content).toBe('Review @beam');
    expect(component.draft().tags).toEqual([]);
    expect(component.draft().dueAt).toBeTruthy();
    component.key(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(component.draft()).toEqual({ content: component.text(), tags: [] });
  });
  it('accepts a tag suggestion before Enter can submit a task', async () => {
    const { component } = await setup();
    component.change('Align @beam');
    const key = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    component.key(key);
    expect(key.defaultPrevented).toBe(true);
    expect(component.text()).toBe('Align @beamline ');
    expect(component.saveTask()).not.toHaveBeenCalled();
    await component.submit();
    expect(component.saveTask()).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Align', tags: ['beamline'], parentId: 'book' }),
    );
    expect(component.text()).toBe('');
  });
  it('chooses a section without losing the task title or contextual default', async () => {
    const { component } = await setup();
    component.change('Scan /Mea');
    component.accept('Measurements');
    await component.submit();
    expect(component.saveTask()).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Scan', parentId: 'measurements' }),
    );
    expect(component.parentId()).toBe('book');
  });
  it('keeps a failed draft and prevents duplicate submissions', async () => {
    const { component, fixture } = await setup();
    let fail: (error: Error) => void;
    fixture.componentRef.setInput(
      'saveTask',
      vi.fn().mockReturnValue(new Promise((_, reject) => (fail = reject))),
    );
    component.change('Keep draft tomorrow');
    const pending = component.submit();
    await component.submit();
    expect(component.saveTask()).toHaveBeenCalledTimes(1);
    fail(new Error('offline'));
    await pending;
    expect(component.text()).toBe('Keep draft tomorrow');
    expect(component.error()).toContain('draft is kept');
  });
  it('does not steal focus when only section suggestions refresh', async () => {
    const { component, fixture } = await setup();
    const other = document.createElement('button');
    document.body.append(other);
    other.focus();
    fixture.componentRef.setInput('sections', [...component.sections()]);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.activeElement).toBe(other);
    other.remove();
  });
  it('allows Shift+Enter even with suggestions and submits multiline text on Enter', async () => {
    const { component, fixture } = await setup();
    component.change('Align @beam');
    const newline = new KeyboardEvent('keydown', {
      key: 'Enter',
      shiftKey: true,
      cancelable: true,
    });
    component.key(newline);
    expect(newline.defaultPrevented).toBe(false);
    expect(component.text()).toBe('Align @beam');
    expect(component.saveTask()).not.toHaveBeenCalled();
    component.change('Align detector\nRecord reference');
    const enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    component.key(enter);
    await fixture.whenStable();
    expect(enter.defaultPrevented).toBe(true);
    expect(component.saveTask()).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Align detector\nRecord reference' }),
    );
  });
});

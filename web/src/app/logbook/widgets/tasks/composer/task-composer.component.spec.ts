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
    component.change('Review tomorrow #beam');
    component.makeLiteral('date');
    component.makeLiteral('tags');
    component.change('Please review tomorrow #beam');
    component.change('Please review tomorrow #beam on Friday #other');
    component.confirmDate();
    expect(component.draft().content).toBe('Please review tomorrow #beam');
    expect(component.draft().tags).toEqual(['other']);
    expect(component.draft().dueAt).toBeTruthy();
  });

  it('dismisses suggestions first and preserves line breaks when accepting one', async () => {
    const { component } = await setup();
    const cancel = vi.spyOn(component.cancelled, 'emit');
    component.change('Scan\n#bea');
    component.key(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(component.suggestions()).toEqual([]);
    expect(cancel).not.toHaveBeenCalled();
    component.change('Scan\n#beam');
    component.key(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(component.text()).toBe('Scan\n#beamline ');
    expect(component.draft()).toEqual({ content: 'Scan', tags: ['beamline'] });
    component.change('Scan\n/Mea');
    component.accept('Measurements');
    expect(component.text()).toBe('Scan\n/Measurements ');
    expect(component.draft().parentId).toBe('measurements');
  });

  it('offers tags after # and a letter, but not after # and a number or after @', async () => {
    const { component } = await setup();
    component.change('Scan #');
    expect(component.suggestions()).toEqual(['beamline']);
    component.change('Scan #b');
    expect(component.suggestions()).toEqual(['beamline', 'b']);
    for (const text of ['Measure sample #3', 'Review PR #1108', 'Scan @b']) {
      component.change(text);
      expect(component.suggestions()).toEqual([]);
    }
    component.key(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(component.saveTask()).toHaveBeenCalledWith({
      content: 'Scan @b',
      tags: [],
      parentId: 'book',
    });
  });

  it('offers and saves a quoted tag by its name, without the quotes', async () => {
    const { component } = await setup();
    component.change('Review #"2026"');
    expect(component.suggestions()).toEqual(['2026']);
    component.key(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(component.text()).toBe('Review #"2026" ');
    component.key(new KeyboardEvent('keydown', { key: 'Enter' }));
    await vi.waitFor(() => expect(component.saveTask()).toHaveBeenCalled());
    expect(component.saveTask()).toHaveBeenCalledWith({
      content: 'Review',
      tags: ['2026'],
      parentId: 'book',
    });
    component.change('Scan #"beam');
    expect(component.suggestions()).toEqual(['beamline', 'beam']);
    component.change('Scan /"Meas');
    expect(component.suggestions()).toEqual(['Measurements']);
  });

  it('keeps only the highlight at the caret, then falls back to the last in text order', async () => {
    const { component, fixture } = await setup();
    const cancel = vi.spyOn(component.cancelled, 'emit');
    const input: HTMLTextAreaElement = fixture.nativeElement.querySelector('textarea');
    const text = 'Scan #one tomorrow #two /Measurements ';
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
    expect(highlights()).toEqual(['#one', 'tomorrow', '#two', '/Measurements']);
    escape();
    fixture.detectChanges();
    expect(highlights()).toEqual(['#one', '#two', '/Measurements']);
    input.setSelectionRange(7, 7);
    escape();
    fixture.detectChanges();
    expect(component.draft().tags).toEqual(['two']);
    expect(component.draft().content).toBe('Scan #one tomorrow');
    input.setSelectionRange(0, 0);
    escape();
    fixture.detectChanges();
    expect(highlights()).toEqual(['#two']);
    expect(component.draft().parentId).toBeUndefined();
    expect(component.text()).toBe(text);
    expect(cancel).not.toHaveBeenCalled();
  });

  it('keeps a literal tag between the two parts of a date', async () => {
    const { component, fixture } = await setup();
    component.change('Review tomorrow #beam 14:00');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(
      component.highlighted().map((span) => component.text().slice(span.start, span.end)),
    ).toEqual(['tomorrow', '#beam', '14:00']);
    component.keepTagLiteral('beam');
    component.confirmDate();
    expect(component.draft().content).toBe('Review #beam');
    expect(component.draft().tags).toEqual([]);
    expect(component.draft().dueAt).toBeTruthy();
    component.makeLiteral('date');
    expect(component.text()).toBe('Review tomorrow #beam 14:00');
    expect(component.draft()).toEqual({ content: component.text(), tags: [] });
  });

  it('keeps suggesting while typing and saves the full text on Enter', async () => {
    const { component } = await setup();
    component.change('Scan tomorrow');
    expect(component.dateSuggestion()).toBeDefined();
    component.change('Scan tomorrow at 14:00 in the lab');
    expect(component.dateSuggestion()?.dueHasTime).toBe(true);
    component.key(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(component.saveTask()).toHaveBeenCalledWith({
      content: 'Scan tomorrow at 14:00 in the lab',
      tags: [],
      parentId: 'book',
    });
  });

  it('restores the date words without losing edits and resets after saving', async () => {
    const { component } = await setup();
    component.change('Scan tomorrow');
    component.confirmDate();
    expect(component.text()).toBe('Scan');
    component.change('Scan again');
    component.makeLiteral('date');
    expect(component.text()).toBe('Scan again tomorrow');
    expect(component.dateSuggestion()).toBeUndefined();
    component.change('Run on Monday');
    component.confirmDate();
    await component.submit();
    expect(component.draft()).toEqual({ content: '', tags: [] });
  });

  it('keeps all spellings of a removed tag literal and preserves other tags', async () => {
    const { component } = await setup();
    component.change('Calibrate #"beam" #beam #other');
    component.keepTagLiteral('beam');
    expect(component.draft()).toEqual({ content: 'Calibrate #"beam" #beam', tags: ['other'] });
  });

  it('does not reactivate a dismissed tag when removing a confirmed date', async () => {
    const { component } = await setup();
    component.change('Scan tomorrow #beam');
    component.confirmDate();
    component.keepTagLiteral('beam');
    component.makeLiteral('date');
    expect(component.draft()).toEqual({ content: 'Scan #beam tomorrow', tags: [] });
    expect(component.dateSuggestion()).toBeUndefined();
  });

  it('keeps the confirmed date after a failed save and clears it on retry', async () => {
    const { component, fixture } = await setup();
    const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    fixture.componentRef.setInput('saveTask', save);
    component.change('Review tomorrow');
    component.confirmDate();
    const dueAt = component.draft().dueAt;
    await component.submit();
    expect(component.draft().dueAt).toBe(dueAt);
    await component.submit();
    expect(save).toHaveBeenLastCalledWith({
      content: 'Review',
      tags: [],
      dueAt,
      dueHasTime: false,
      parentId: 'book',
    });
    expect(component.draft()).toEqual({ content: '', tags: [] });
  });

  it('combines manual properties with shortcuts, then clears them on save', async () => {
    const { component } = await setup();
    const dueAt = new Date(2026, 11, 23, 14, 35).toISOString();
    component.changeProperties({ dueAt, dueHasTime: true });
    component.changeProperties({ tags: ['beam', 'dark frames'] });
    component.changeProperties({ parentId: 'measurements' });
    component.closeIfEmpty();
    expect(component.entryState().hasDraft()).toBe(true);
    component.change('Review tomorrow #beam #other');
    expect(component.dateSuggestion()).toBeUndefined();
    await component.submit();
    expect(component.saveTask()).toHaveBeenCalledExactlyOnceWith({
      content: 'Review tomorrow',
      tags: ['beam', 'other', 'dark frames'],
      parentId: 'measurements',
      dueAt,
      dueHasTime: true,
    });
    expect(component.entryState().hasDraft()).toBe(false);
    expect(component.draft()).toEqual({ content: '', tags: [] });
  });

  it('replaces typed metadata with manual choices without touching dismissed words', async () => {
    const { component } = await setup();
    component.change('Review #literal #beam /Measurements');
    component.keepTagLiteral('literal');
    component.changeProperties({ tags: ['other'] });
    component.changeProperties({ parentId: 'book' });
    expect(component.text()).toBe('Review #literal');
    expect(component.draft()).toEqual({ content: 'Review #literal', tags: ['other'] });
  });

  it('accepts a tag suggestion before Enter can submit a task', async () => {
    const { component } = await setup();
    component.change('Align #beam');
    const key = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    component.key(key);
    expect(key.defaultPrevented).toBe(true);
    expect(component.text()).toBe('Align #beamline ');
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
    const submit: HTMLButtonElement = fixture.nativeElement.querySelector('button[type="submit"]');
    component.change('Keep draft tomorrow');
    const pending = component.submit();
    fixture.detectChanges();
    expect(submit.textContent).toContain('Adding…');
    expect(submit.disabled).toBe(true);

    await component.submit();
    expect(component.saveTask()).toHaveBeenCalledTimes(1);
    fail(new Error('offline'));
    await pending;
    fixture.detectChanges();
    expect(submit.textContent).toContain('Add task');
    expect(submit.disabled).toBe(false);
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
    component.change('Align #beam');
    const newline = new KeyboardEvent('keydown', {
      key: 'Enter',
      shiftKey: true,
      cancelable: true,
    });
    component.key(newline);
    expect(newline.defaultPrevented).toBe(false);
    expect(component.text()).toBe('Align #beam');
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

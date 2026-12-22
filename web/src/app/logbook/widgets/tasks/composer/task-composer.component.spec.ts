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
    component.accept(component.options()[0]);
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

  it('lists an exact match first and always offers to create the typed tag', async () => {
    const { component, fixture } = await setup();
    const many = ['beam1', 'beam2', 'beam3', 'beam4', 'beam5', 'beam6'];
    fixture.componentRef.setInput('tags', [...many, 'beam']);
    component.change('Scan #beam');
    expect(component.suggestions()).toEqual(['beam', ...many.slice(0, 5)]);
    fixture.componentRef.setInput('tags', many);
    expect(component.suggestions()).toEqual([...many.slice(0, 5), 'beam']);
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

  describe('arrow keys', () => {
    async function typed(text: string, caret = text.length, sections?: Partial<Tasks>[]) {
      const { component, fixture } = await setup();
      if (sections) fixture.componentRef.setInput('sections', sections);
      const input: HTMLTextAreaElement = fixture.nativeElement.querySelector('textarea');
      input.value = text;
      input.setSelectionRange(caret, caret);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      fixture.detectChanges();
      await fixture.whenStable();
      input.setSelectionRange(caret, caret);
      const press = (key: string, options: KeyboardEventInit = {}) => {
        const event = new KeyboardEvent('keydown', { key, cancelable: true, ...options });
        input.dispatchEvent(event);
        fixture.detectChanges();
        return event.defaultPrevented;
      };
      const highlighted = () => input.getAttribute('aria-activedescendant');
      return { component, fixture, input, press, highlighted };
    }

    it('move from the text into the date suggestion and back around', async () => {
      const { component, fixture, press, highlighted } = await typed('Review tomorrow');
      const date = `task-entry-date-${component.uid}`;
      expect(highlighted()).toBeNull();
      expect(press('ArrowDown')).toBe(true);
      expect(highlighted()).toBe(date);
      expect(fixture.nativeElement.querySelector('#' + date).getAttribute('aria-selected')).toBe(
        'true',
      );
      press('ArrowDown');
      expect(highlighted()).toBeNull();
      press('ArrowDown');
      expect(highlighted()).toBe(date);
      press('ArrowUp');
      expect(highlighted()).toBeNull();
      press('ArrowDown');
      expect(press('Enter')).toBe(true);
      expect(component.saveTask()).not.toHaveBeenCalled();
      expect(component.draft()).toMatchObject({ content: 'Review', dueHasTime: false });
      expect(component.draft().dueAt).toBeTruthy();
    });

    it('cycle through tags, the text and the date, and Tab accepts the date', async () => {
      const { component, press, highlighted } = await typed('Review tomorrow #bea');
      const option = (i: number) => `task-entry-option-${component.uid}-${i}`;
      expect(component.suggestions()).toEqual(['beamline', 'bea']);
      expect(highlighted()).toBe(option(0));
      press('ArrowDown');
      expect(highlighted()).toBe(option(1));
      press('ArrowDown');
      expect(highlighted()).toBe(`task-entry-date-${component.uid}`);
      press('ArrowDown');
      expect(highlighted()).toBeNull();
      press('ArrowUp');
      expect(highlighted()).toBe(`task-entry-date-${component.uid}`);
      expect(press('Tab')).toBe(true);
      expect(component.draft().dueAt).toBeTruthy();
      expect(component.text()).toBe('Review #bea');
    });

    it('Escape dismisses a highlighted date and the tag list, so Enter keeps the date words', async () => {
      const { component, fixture, press, highlighted } = await typed('Review tomorrow #beam');
      expect(component.suggestions()).toEqual(['beamline', 'beam']);
      press('ArrowDown');
      press('ArrowDown');
      expect(highlighted()).toBe(`task-entry-date-${component.uid}`);
      expect(press('Escape')).toBe(true);
      expect(component.suggestions()).toEqual([]);
      expect(component.dateSuggestion()).toBeUndefined();
      expect(highlighted()).toBeNull();
      press('Enter');
      await fixture.whenStable();
      expect(component.saveTask()).toHaveBeenCalledExactlyOnceWith({
        content: 'Review tomorrow',
        tags: ['beam'],
        parentId: 'book',
      });
    });

    it('reach every section when two share a name, and save under the chosen one', async () => {
      const sections = ['Scan', 'Scan', 'Third'].map((content, i) => ({
        id: 'section-' + i,
        kind: 'section' as const,
        content,
      }));
      const { component, fixture, press, highlighted } = await typed('Review /', 8, sections);
      const option = (i: number) => `task-entry-option-${component.uid}-${i}`;
      expect(component.suggestions()).toEqual(['Scan', 'Scan', 'Third']);
      expect(highlighted()).toBe(option(0));
      press('ArrowDown');
      expect(highlighted()).toBe(option(1));
      press('ArrowDown');
      expect(highlighted()).toBe(option(2));
      press('ArrowUp');
      expect(press('Enter')).toBe(true);
      expect(component.text()).toBe('Review ');
      expect(component.draft().parentId).toBe('section-1');
      press('Enter');
      await fixture.whenStable();
      expect(component.saveTask()).toHaveBeenCalledExactlyOnceWith({
        content: 'Review',
        tags: [],
        parentId: 'section-1',
      });
    });

    it('Enter on the text saves it as typed while suggestions are shown', async () => {
      const { component, press } = await typed('Review tomorrow #bea');
      press('ArrowUp');
      press('Enter');
      await vi.waitFor(() => expect(component.saveTask()).toHaveBeenCalled());
      expect(component.saveTask()).toHaveBeenCalledWith({
        content: 'Review tomorrow',
        tags: ['bea'],
        parentId: 'book',
      });
    });

    it('Esc dismisses the highlighted date suggestion and keeps the words', async () => {
      const { component, press, highlighted } = await typed('Review tomorrow');
      press('ArrowDown');
      expect(highlighted()).not.toBeNull();
      expect(press('Escape')).toBe(true);
      expect(component.dateSuggestion()).toBeUndefined();
      expect(highlighted()).toBeNull();
      expect(component.text()).toBe('Review tomorrow');
    });

    it('stay with the text between lines and with Shift held', async () => {
      const text = 'Review tomorrow\nwith the team';
      const { press, highlighted, input } = await typed(text, 3);
      expect(press('ArrowDown')).toBe(false);
      input.setSelectionRange(text.length, text.length);
      expect(press('ArrowUp')).toBe(false);
      input.setSelectionRange(text.length, text.length);
      expect(press('ArrowDown', { shiftKey: true })).toBe(false);
      expect(highlighted()).toBeNull();
      expect(press('ArrowDown')).toBe(true);
      expect(highlighted()).not.toBeNull();
    });

    it('stay with the text inside a line, which may wrap over several rows', async () => {
      const text = 'Check the alignment of the detector before the next shift starts tomorrow';
      const { press, highlighted, input } = await typed(text, 30);
      expect(press('ArrowUp')).toBe(false);
      expect(press('ArrowDown')).toBe(false);
      input.setSelectionRange(text.length, text.length);
      expect(press('ArrowUp')).toBe(false);
      input.setSelectionRange(0, 0);
      expect(press('ArrowDown')).toBe(false);
      expect(highlighted()).toBeNull();
      expect(press('ArrowUp')).toBe(true);
      expect(highlighted()).not.toBeNull();
    });

    it('return to the text when the caret moves, so Enter saves it as typed', async () => {
      const { component, fixture, press, highlighted, input } = await typed('Review tomorrow');
      press('ArrowDown');
      expect(highlighted()).not.toBeNull();
      input.setSelectionRange(6, 6);
      input.dispatchEvent(new Event('selectionchange', { bubbles: true }));
      fixture.detectChanges();
      expect(highlighted()).toBeNull();
      press('Enter');
      await fixture.whenStable();
      expect(component.saveTask()).toHaveBeenCalledExactlyOnceWith({
        content: 'Review tomorrow',
        tags: [],
        parentId: 'book',
      });
    });

    it('replace a section typed elsewhere when choosing one of two with the same name', async () => {
      const sections = ['Prep', 'Scan', 'Scan'].map((content, i) => ({
        id: 'section-' + i,
        kind: 'section' as const,
        content,
      }));
      for (const [text, caret, title] of [
        ['Align /Prep /Sc', 15, 'Align '],
        ['Align /Sc /Prep now', 9, 'Align now'],
        ['/Prep Align /Sc /Prep now', 15, 'Align now'],
      ] as const) {
        TestBed.resetTestingModule();
        const { component, press, input } = await typed(text, caret, sections);
        press('ArrowDown');
        press('Enter');
        expect(component.text()).toBe(title);
        expect(input.selectionStart).toBe('Align '.length);
        expect(component.draft()).toMatchObject({
          content: title.trim(),
          parentId: 'section-2',
        });
      }
    });

    it('return to the text when the caret moves back to the last edit', async () => {
      const text = 'Review tomorrow';
      const { press, highlighted, input } = await typed(text);
      const moveTo = (caret: number) => {
        input.setSelectionRange(caret, caret);
        input.dispatchEvent(new Event('selectionchange', { bubbles: true }));
      };
      moveTo(0);
      press('ArrowUp');
      expect(highlighted()).not.toBeNull();
      moveTo(text.length);
      press('Shift');
      expect(highlighted()).toBeNull();
    });

    it('do not switch the date suggestion on and off while held', async () => {
      const { press, highlighted } = await typed('Review tomorrow');
      expect(press('ArrowDown', { repeat: true })).toBe(true);
      expect(highlighted()).toBeNull();
      press('ArrowDown');
      const date = highlighted();
      expect(date).not.toBeNull();
      press('ArrowDown', { repeat: true });
      expect(highlighted()).toBe(date);
    });

    it('do not keep a date highlighted after the calendar set and cleared a date', async () => {
      const { component, fixture, press, highlighted } = await typed('Review tomorrow');
      press('ArrowDown');
      expect(highlighted()).not.toBeNull();
      component.changeProperties({ dueAt: '2026-12-24T11:00:00.000Z', dueHasTime: false });
      expect(component.dateSuggestion()).toBeUndefined();
      component.changeProperties({ dueAt: null, dueHasTime: false });
      fixture.detectChanges();
      expect(component.dateSuggestion()).toBeTruthy();
      expect(highlighted()).toBeNull();
    });
  });

  it('chooses a section without losing the task title or contextual default', async () => {
    const { component } = await setup();
    component.change('Scan /Mea');
    component.accept(component.options()[0]);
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

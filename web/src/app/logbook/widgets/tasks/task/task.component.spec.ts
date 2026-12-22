import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { TaskActionsService } from '../task-actions.service';
import { TaskComponent } from './task.component';
import { TagSuggestions } from '@shared/tag-suggestions';
import { TasksService } from '@shared/tasks.service';
import { IsAllowedService } from 'src/app/overview/is-allowed.service';
import { TaskDrafts } from '../task-drafts';
import { Tasks } from '@model/tasks';

describe('TaskComponent', () => {
  let component: TaskComponent;
  let fixture: ComponentFixture<TaskComponent>;
  let service: any;
  let allowed: any;
  const toggle = vi.fn();

  beforeEach(async () => {
    toggle.mockReset();
    service = {
      bookId: () => 'book',
      sections: () => [],
      hierarchy: () => ({ byId: new Map() }),
      tags: () => [],
      addTask: vi.fn(),
      updateTask: vi.fn(),
      canMove: () => false,
    };
    service.addTask.mockResolvedValue(undefined);
    service.updateTask.mockResolvedValue(undefined);
    allowed = {
      snippet: null,
      tooltips: {},
      canUpdate: vi.fn().mockReturnValue(true),
      canDelete: vi.fn().mockReturnValue(true),
    };
    await TestBed.configureTestingModule({
      imports: [TaskComponent],
      providers: [
        provideNoopAnimations(),
        TaskDrafts,
        { provide: TasksService, useValue: service },
        { provide: TagSuggestions, useValue: { names: () => [] } },
        {
          provide: TaskActionsService,
          useValue: {
            toggle,
          },
        },
      ],
    })
      .overrideComponent(TaskComponent, {
        set: { providers: [{ provide: IsAllowedService, useValue: allowed }] },
      })
      .compileComponents();
    fixture = TestBed.createComponent(TaskComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('task', {
      id: 'parent',
      content: 'Parent',
      isDone: false,
      isPrivate: true,
    } as Tasks);
    fixture.detectChanges();
  });

  it('creates a parsed child under its parent and expands only after success', async () => {
    const expanded = vi.spyOn(component.subtaskAdded, 'emit');
    let finish!: () => void;
    service.addTask.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const pending = component.createSubtask({ content: 'New child', tags: ['beamline'] });
    expect(expanded).not.toHaveBeenCalled();
    finish();
    await pending;
    expect(service.addTask).toHaveBeenCalledExactlyOnceWith({
      parentId: 'parent',
      content: 'New child',
      tags: ['beamline'],
      snippetType: 'task',
      isDone: false,
      isPrivate: true,
    });
    expect(expanded).toHaveBeenCalled();
  });

  it('does not create a child without update permission or for a completed parent', async () => {
    allowed.canUpdate.mockReturnValue(false);
    await expect(component.createSubtask({ content: 'Child', tags: [] })).rejects.toThrow();
    await component.toggleTaskIsDone();
    expect(toggle).not.toHaveBeenCalled();
    expect(service.addTask).not.toHaveBeenCalled();
    expect(service.updateTask).not.toHaveBeenCalled();
    allowed.canUpdate.mockReturnValue(true);
    fixture.componentRef.setInput('task', { ...component.task(), isDone: true });
    fixture.detectChanges();
    await expect(component.createSubtask({ content: 'Child', tags: [] })).rejects.toThrow();
  });

  it('requests confirmation rather than deleting directly', () => {
    const emit = vi.spyOn(component.deletionRequested, 'emit');
    component.deleteTask();
    expect(emit).toHaveBeenCalled();
    emit.mockClear();
    allowed.canDelete.mockReturnValue(false);
    component.deleteTask();
    expect(emit).not.toHaveBeenCalled();
  });

  it('delegates completion to the shared hierarchy action', async () => {
    await component.toggleTaskIsDone();
    expect(toggle).toHaveBeenCalledExactlyOnceWith(component.task());
    expect(service.updateTask).not.toHaveBeenCalled();
  });

  it('edits text in place without changing task identity, completion or children', async () => {
    fixture.componentRef.setInput('children', [
      { id: 'child', parentId: 'parent', content: 'Child', isDone: true } as Tasks,
    ]);
    component.startEdit();
    fixture.detectChanges();
    await fixture.whenStable();
    const input: HTMLTextAreaElement = fixture.nativeElement.querySelector(
      'textarea[name="content"]',
    );
    expect(document.activeElement).toBe(input);
    input.value = ' Renamed parent ';
    input.dispatchEvent(new Event('input'));
    input.closest('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    expect(service.updateTask).toHaveBeenCalledExactlyOnceWith(
      { content: 'Renamed parent' },
      'parent',
    );
    expect(component.editing()).toBe(false);
    expect(component.task().isDone).toBe(false);
    expect(component.children()[0].isDone).toBe(true);
  });

  it('preserves literal title words while previewing new metadata on edit', async () => {
    fixture.componentRef.setInput('task', {
      ...component.task(),
      content: 'Review tomorrow #beam',
    });
    fixture.detectChanges();
    component.startEdit();
    fixture.detectChanges();
    component.editor().change(component.editor().text() + ' Friday #new');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.metadata').textContent).toContain('new');
    fixture.nativeElement.querySelector('[aria-label="Dismiss date suggestion"]').click();
    fixture.detectChanges();
    component.editor().change(component.editor().text() + ' later');
    await component.saveEdit();
    expect(service.updateTask).toHaveBeenCalledWith(
      expect.objectContaining({
        content: 'Review tomorrow #beam Friday later',
        tags: ['new'],
      }),
      'parent',
    );
  });

  it('cancels with Escape without saving', () => {
    component.startEdit();
    fixture.detectChanges();
    component.editor().change('Discard me');
    fixture.nativeElement
      .querySelector('textarea[name="content"]')
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(component.editing()).toBe(false);
    expect(service.updateTask).not.toHaveBeenCalled();
    expect(component.task().content).toBe('Parent');
  });

  it('keeps a failed edit available for retry', async () => {
    component.startEdit();
    fixture.detectChanges();
    component.editor().change('Keep this draft');
    service.updateTask.mockRejectedValue(new Error('failed'));
    await component.saveEdit();
    expect(component.editing()).toBe(true);
    expect(component.editor().text()).toBe('Keep this draft');
    expect(component.editor().error()).toContain('retry');
    service.updateTask.mockResolvedValue(undefined);
    await component.saveEdit();
    expect(component.editing()).toBe(false);
  });

  it('rejects blank edits, unchanged text and edits without update permission', async () => {
    component.startEdit();
    fixture.detectChanges();
    component.editor().change('  ');
    await component.saveEdit();
    expect(service.updateTask).not.toHaveBeenCalled();
    fixture.detectChanges();
    component.editor().change('Parent');
    await component.saveEdit();
    expect(component.editing()).toBe(false);
    expect(service.updateTask).not.toHaveBeenCalled();
    allowed.canUpdate.mockReturnValue(false);
    component.startEdit();
    expect(component.editing()).toBe(false);
    allowed.canUpdate.mockReturnValue(true);
    component.startEdit();
    allowed.canUpdate.mockReturnValue(false);
    fixture.detectChanges();
    component.editor().change('Denied');
    await component.saveEdit();
    expect(service.updateTask).not.toHaveBeenCalled();
  });

  it('saves the last title edit without overwriting a concurrent label change', async () => {
    component.startEdit();
    fixture.detectChanges();
    component.editor().change('My draft');
    fixture.componentRef.setInput('task', {
      ...component.task(),
      content: 'Remote edit',
      tags: ['other'],
    });
    fixture.detectChanges();
    await component.saveEdit();
    expect(service.updateTask).toHaveBeenCalledExactlyOnceWith({ content: 'My draft' }, 'parent');
    expect(component.editing()).toBe(false);
  });

  it('does not overwrite a newer title when adding a label to text with extra spaces', async () => {
    fixture.componentRef.setInput('task', { ...component.task(), content: 'Keep  spacing' });
    fixture.detectChanges();
    component.startEdit();
    fixture.detectChanges();
    component.editor().change('Keep  spacing #beam');
    fixture.componentRef.setInput('task', { ...component.task(), content: 'New title' });
    fixture.detectChanges();
    await component.saveEdit();
    expect(service.updateTask).toHaveBeenCalledExactlyOnceWith({ tags: ['beam'] }, 'parent');
  });

  it('keeps parent completion separate from child progress', () => {
    fixture.componentRef.setInput('children', [{ id: 'child', isDone: true } as Tasks]);
    fixture.detectChanges();
    const checkbox: HTMLInputElement =
      fixture.nativeElement.querySelector('input[type="checkbox"]');
    expect(component.completedChildren()).toBe(1);
    expect(checkbox.checked).toBe(false);
    expect(checkbox.indeterminate).toBe(false);
    fixture.componentRef.setInput('children', [
      { id: 'child', isDone: true },
      { id: 'other', isDone: false },
    ]);
    fixture.detectChanges();
    expect(checkbox.checked).toBe(false);
    expect(checkbox.indeterminate).toBe(false);
    fixture.componentRef.setInput('task', { ...component.task(), isDone: true });
    fixture.componentRef.setInput('children', [{ id: 'child', isDone: false } as Tasks]);
    fixture.detectChanges();
    expect(checkbox.checked).toBe(true);
    expect(checkbox.indeterminate).toBe(false);
  });

  it('keeps an edit and its draft when only the children input refreshes', () => {
    component.startEdit();
    fixture.detectChanges();
    component.editor().change('Draft while another task changes');
    fixture.componentRef.setInput('children', [{ id: 'child', isDone: false } as Tasks]);
    fixture.detectChanges();
    expect(component.editing()).toBe(true);
    expect(component.editor().text()).toBe('Draft while another task changes');
    expect(fixture.nativeElement.querySelector('textarea[name="content"]')).not.toBeNull();
  });

  it('edits inline on double-click without opening details and respects permission', () => {
    const details = vi.spyOn(component.detailsRequested, 'emit');
    const text = fixture.nativeElement.querySelector('.task-text');
    text.dispatchEvent(new MouseEvent('click', { detail: 1 }));
    expect(component.editing()).toBe(false);
    text.dispatchEvent(new MouseEvent('click', { detail: 2 }));
    text.dispatchEvent(new MouseEvent('dblclick', { detail: 2 }));
    expect(component.editing()).toBe(true);
    expect(details).not.toHaveBeenCalled();
    component.cancelEdit();
    allowed.canUpdate.mockReturnValue(false);
    component.startEdit();
    expect(component.editing()).toBe(false);
  });

  it('formats only nonempty bullet lines below the title and preserves plain text', () => {
    const content =
      '- Title\r\nIntro\r\n- Check pressure\n* Take 10 s exposure\n\n-5 °C\n*bold*\n- \nA - B';
    fixture.componentRef.setInput('task', { ...component.task(), content });
    fixture.detectChanges();
    const text: HTMLElement = fixture.nativeElement.querySelector('.task-text');
    expect(text.querySelector('.task-title').textContent).toBe('- Title');
    expect(Array.from(text.querySelectorAll('.bullet'), (line) => line.textContent)).toEqual([
      'Check pressure',
      'Take 10 s exposure',
    ]);
    expect(
      Array.from(
        text.querySelectorAll('.task-description:not(.bullet)'),
        (line) => line.textContent,
      ),
    ).toEqual(['Intro', '', '-5 °C', '*bold*', '- ', 'A - B']);
  });

  it('renders bullet contents literally and keeps the original markers when editing', async () => {
    const content = 'Setup\n- <b>Pump</b>\n* Detector';
    fixture.componentRef.setInput('task', { ...component.task(), content });
    fixture.detectChanges();
    const text: HTMLElement = fixture.nativeElement.querySelector('.task-text');
    expect(text.querySelector('.bullet').textContent).toBe('<b>Pump</b>');
    expect(text.querySelector('b')).toBeNull();
    component.startEdit();
    fixture.detectChanges();
    expect(component.editor().text()).toBe(content);
    component.editor().change(content + ' ready');
    await component.saveEdit();
    expect(service.updateTask).toHaveBeenCalledWith(
      expect.objectContaining({ content: content + ' ready' }),
      'parent',
    );
  });

  it('keeps Shift+Enter and IME composition literal, then saves multiline text on Enter', async () => {
    component.startEdit();
    fixture.detectChanges();
    component.editor().change('Align detector\nRecord reference');
    const newline = new KeyboardEvent('keydown', {
      key: 'Enter',
      shiftKey: true,
      cancelable: true,
    });
    component.editor().key(newline);
    expect(newline.defaultPrevented).toBe(false);
    component.editor().key(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }));
    expect(service.updateTask).not.toHaveBeenCalled();
    const save = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    component.editor().key(save);
    expect(save.defaultPrevented).toBe(true);
    await fixture.whenStable();
    expect(service.updateTask).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Align detector\nRecord reference' }),
      'parent',
    );
  });

  it('only updates the changed property in details and reports write failures', async () => {
    service.updateTask.mockRejectedValueOnce(new Error('offline'));
    await component.updateProperties({ tags: ['manual'] });
    expect(service.updateTask).toHaveBeenCalledWith({ tags: ['manual'] }, 'parent');
    expect(component.error()).toContain('Could not update');
    expect(component.busy()).toBe(false);
    allowed.canUpdate.mockReturnValue(false);
    await component.updateProperties({ parentId: 'book' });
    expect(service.updateTask).toHaveBeenCalledTimes(1);
  });

  it('removes a saved due date without adding date syntax to the title', async () => {
    fixture.componentRef.setInput('task', {
      ...component.task(),
      content: 'Align',
      dueAt: '2026-12-20T13:00:00.000Z',
      dueHasTime: true,
    });
    fixture.detectChanges();
    component.startEdit();
    fixture.detectChanges();
    const editor = component.editor();
    expect(editor.text()).toBe('Align');
    expect(editor.dateSuggestion()).toBeUndefined();
    editor.makeLiteral('date');
    expect(editor.entryState().date()).toBeUndefined();
    await component.saveEdit();
    expect(service.updateTask).toHaveBeenCalledWith({ dueAt: null, dueHasTime: false }, 'parent');
  });

  it('preserves arbitrary persisted labels and dates when renaming a literal title', async () => {
    fixture.componentRef.setInput('task', {
      ...component.task(),
      content: 'Compare Monday and Friday',
      tags: ['sample.A', 'quote"name'],
      dueAt: '2026-12-20T13:00:45.123Z',
      dueHasTime: true,
    });
    fixture.detectChanges();
    component.startEdit();
    fixture.detectChanges();
    component.editor().change('Please ' + component.editor().text());
    await component.saveEdit();
    expect(service.updateTask).toHaveBeenCalledWith(
      {
        content: 'Please Compare Monday and Friday',
      },
      'parent',
    );
  });

  it('does not rewrite an untouched task when the title contains preserved whitespace', async () => {
    fixture.componentRef.setInput('task', {
      ...component.task(),
      content: 'Keep  spacing\n\nAnd notes',
      tags: ['sample.A'],
    });
    fixture.detectChanges();
    component.startEdit();
    fixture.detectChanges();
    await component.saveEdit();
    expect(service.updateTask).not.toHaveBeenCalled();
    expect(component.editing()).toBe(false);
  });
});

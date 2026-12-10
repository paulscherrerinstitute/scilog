import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { TaskActionsService } from './task-actions.service';
import { TaskComponent } from './task.component';
import { TasksService } from '@shared/tasks.service';
import { IsAllowedService } from 'src/app/overview/is-allowed.service';
import { Tasks } from '@model/tasks';

describe('TaskComponent', () => {
  let component: TaskComponent;
  let fixture: ComponentFixture<TaskComponent>;
  let service: any;
  let allowed: any;
  beforeEach(async () => {
    service = { addTask: vi.fn(), updateTask: vi.fn(), canMove: () => false };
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
        { provide: TasksService, useValue: service },
        {
          provide: TaskActionsService,
          useValue: {
            toggle: (task: Tasks) => service.updateTask({ isDone: !task.isDone }, task.id),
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
    await component.createSubtask({ content: 'New child', tags: ['beamline'], priority: 2 });
    expect(service.addTask).toHaveBeenCalledExactlyOnceWith({
      parentId: 'parent',
      content: 'New child',
      tags: ['beamline'],
      priority: 2,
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
    expect(service.addTask).not.toHaveBeenCalled();
    expect(service.updateTask).not.toHaveBeenCalled();
    allowed.canUpdate.mockReturnValue(true);
    component.task.isDone = true;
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
    expect(service.updateTask).toHaveBeenCalledExactlyOnceWith({ isDone: true }, 'parent');
  });
  it('edits text in place without changing task identity, completion or children', async () => {
    component.children = [
      { id: 'child', parentId: 'parent', content: 'Child', isDone: true } as Tasks,
    ];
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
      expect.objectContaining({ content: 'Renamed parent' }),
      'parent',
    );
    expect(component.editing).toBe(false);
    expect(component.task.isDone).toBe(false);
    expect(component.children[0].isDone).toBe(true);
  });

  it('cancels with Escape without saving', () => {
    component.startEdit();
    fixture.detectChanges();
    component.editedContent = 'Discard me';
    fixture.nativeElement
      .querySelector('textarea[name="content"]')
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(component.editing).toBe(false);
    expect(service.updateTask).not.toHaveBeenCalled();
    expect(component.task.content).toBe('Parent');
  });

  it('keeps a failed edit available for retry', async () => {
    component.startEdit();
    component.editedContent = 'Keep this draft';
    service.updateTask.mockRejectedValue(new Error('failed'));
    await component.saveEdit();
    expect(component.editing).toBe(true);
    expect(component.editedContent).toBe('Keep this draft');
    expect(component.error).toContain('retry');
    service.updateTask.mockResolvedValue(undefined);
    await component.saveEdit();
    expect(component.editing).toBe(false);
  });

  it('rejects blank edits, unchanged text and edits without update permission', async () => {
    component.startEdit();
    component.editedContent = '  ';
    await component.saveEdit();
    expect(service.updateTask).not.toHaveBeenCalled();
    component.editedContent = 'Parent';
    await component.saveEdit();
    expect(component.editing).toBe(false);
    expect(service.updateTask).not.toHaveBeenCalled();
    allowed.canUpdate.mockReturnValue(false);
    component.startEdit();
    expect(component.editing).toBe(false);
    component.editing = true;
    component.editedContent = 'Denied';
    await component.saveEdit();
    expect(service.updateTask).not.toHaveBeenCalled();
  });

  it('preserves the draft if another client changes the task while editing', async () => {
    component.startEdit();
    component.editedContent = 'My draft';
    fixture.componentRef.setInput('task', { ...component.task, content: 'Remote edit' });
    fixture.detectChanges();
    await component.saveEdit();
    expect(service.updateTask).not.toHaveBeenCalled();
    expect(component.editedContent).toBe('My draft');
    expect(component.error).toContain('changed elsewhere');
  });
  it('keeps parent completion separate from child progress', () => {
    component.children = [{ id: 'child', isDone: true } as Tasks];
    fixture.detectChanges();
    const checkbox: HTMLInputElement =
      fixture.nativeElement.querySelector('input[type="checkbox"]');
    expect(component.completedChildren).toBe(1);
    expect(checkbox.checked).toBe(false);
    expect(checkbox.indeterminate).toBe(false);
    fixture.componentRef.setInput('task', { ...component.task, isDone: true });
    component.children = [{ id: 'child', isDone: false } as Tasks];
    fixture.detectChanges();
    expect(checkbox.checked).toBe(true);
    expect(checkbox.indeterminate).toBe(false);
  });
  it('keeps an edit and its draft when only the children input refreshes', () => {
    component.startEdit();
    component.editedContent = 'Draft while another task changes';
    fixture.componentRef.setInput('children', [{ id: 'child', isDone: false } as Tasks]);
    fixture.detectChanges();
    expect(component.editing).toBe(true);
    expect(component.editedContent).toBe('Draft while another task changes');
    expect(fixture.nativeElement.querySelector('textarea[name="content"]')).not.toBeNull();
  });
  it('edits inline on double-click without opening details and respects permission', () => {
    const details = vi.spyOn(component.detailsRequested, 'emit');
    const text = fixture.nativeElement.querySelector('.task-text');
    text.dispatchEvent(new MouseEvent('click', { detail: 1 }));
    expect(component.editing).toBe(false);
    text.dispatchEvent(new MouseEvent('click', { detail: 2 }));
    text.dispatchEvent(new MouseEvent('dblclick', { detail: 2 }));
    expect(component.editing).toBe(true);
    expect(details).not.toHaveBeenCalled();
    component.cancelEdit();
    allowed.canUpdate.mockReturnValue(false);
    component.startEdit();
    expect(component.editing).toBe(false);
  });
  it('keeps Shift+Enter and IME composition literal, then saves multiline text on Enter', async () => {
    component.startEdit();
    component.editedContent = 'Align detector\nRecord reference';
    const newline = new KeyboardEvent('keydown', {
      key: 'Enter',
      shiftKey: true,
      cancelable: true,
    });
    component.editKey(newline);
    expect(newline.defaultPrevented).toBe(false);
    component.editKey(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }));
    expect(service.updateTask).not.toHaveBeenCalled();
    const save = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    component.editKey(save);
    expect(save.defaultPrevented).toBe(true);
    await fixture.whenStable();
    expect(service.updateTask).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Align detector\nRecord reference' }),
      'parent',
    );
  });
});

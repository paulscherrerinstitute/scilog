import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of, Subject } from 'rxjs';
import { TaskActionsService } from './task-actions.service';
import { TasksService } from '@shared/tasks.service';
import { Tasks } from '@model/tasks';

describe('Task hierarchy actions', () => {
  let actions: TaskActionsService;
  let tasks: any;
  let dialog: any;
  let snack: any;
  const task = { id: 'parent', content: 'Parent', isDone: false } as Tasks;

  beforeEach(() => {
    tasks = {
      descendants: vi.fn().mockReturnValue([{ id: 'child', isDone: false }]),
      setCompletion: vi.fn().mockResolvedValue([{ id: 'parent' }]),
    };
    dialog = { open: vi.fn().mockReturnValue({ afterClosed: () => of(false) }) };
    snack = { open: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        { provide: TasksService, useValue: tasks },
        { provide: MatDialog, useValue: dialog },
        { provide: MatSnackBar, useValue: snack },
      ],
    });
    actions = TestBed.inject(TaskActionsService);
  });

  it('leaves the whole tree unchanged when confirmation is cancelled', async () => {
    await actions.toggle(task);
    expect(dialog.open.mock.calls[0][1].data).toMatchObject({
      message: 'This will also complete 1 unfinished subtask.',
      confirmLabel: 'Complete all',
    });
    expect(tasks.setCompletion).not.toHaveBeenCalled();
    expect(snack.open).not.toHaveBeenCalled();
  });

  it('completes the confirmed tree without a success banner', async () => {
    dialog.open.mockReturnValue({ afterClosed: () => of(true) });
    await actions.toggle(task);
    expect(tasks.setCompletion).toHaveBeenCalledExactlyOnceWith('parent', true, true);
    expect(snack.open).not.toHaveBeenCalled();
  });

  it('explains a task conflict', async () => {
    tasks.setCompletion.mockRejectedValue({ status: 409 });
    await actions.toggle({ ...task, isDone: true });
    expect(snack.open).toHaveBeenCalledWith(
      expect.stringContaining('try again'),
      'Dismiss',
      expect.anything(),
    );
  });

  it('reopens without asking to complete descendants', async () => {
    await actions.toggle({ ...task, isDone: true });
    expect(dialog.open).not.toHaveBeenCalled();
    expect(tasks.setCompletion).toHaveBeenCalledExactlyOnceWith('parent', false, false);
    expect(snack.open).not.toHaveBeenCalled();
  });

  it('blocks duplicate toggles while confirmation is pending', async () => {
    const answer = new Subject<boolean>();
    dialog.open.mockReturnValue({ afterClosed: () => answer });
    const pending = actions.toggle(task);
    await actions.toggle(task);
    expect(dialog.open).toHaveBeenCalledTimes(1);
    answer.next(true);
    await pending;
    expect(tasks.setCompletion).toHaveBeenCalledTimes(1);
  });
});

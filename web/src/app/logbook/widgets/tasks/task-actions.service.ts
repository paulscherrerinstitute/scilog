import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { confirmWith } from '@shared/confirm/confirm-dialog.component';
import { Tasks } from '@model/tasks';
import { TasksService } from '@shared/tasks.service';

export function confirmTaskDeletion(dialog: MatDialog, task: Tasks, count: number) {
  const section = task.kind === 'section';
  const action = section ? 'Delete section' : 'Delete task';
  const child = section ? 'task' : 'subtask';
  let message = `Delete “${task.content}” and all its ${child}s?`;
  if (count) message += ` This includes ${count} ${child}${count === 1 ? '' : 's'}.`;
  return confirmWith(dialog, { title: `${action}?`, message, confirmLabel: action, danger: true });
}

@Injectable({ providedIn: 'root' })
export class TaskActionsService {
  private readonly tasks = inject(TasksService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);

  private readonly pending = new Set<string>();

  async toggle(task: Tasks): Promise<void> {
    if (this.pending.has(task.id)) return;
    this.pending.add(task.id);
    try {
      const count = task.isDone
        ? 0
        : this.tasks.descendants(task.id).filter((child) => !child.isDone).length;
      if (count) {
        const confirmed = await confirmWith(this.dialog, {
          title: 'Complete task and subtasks?',
          message: `This will also complete ${count} unfinished ${count === 1 ? 'subtask' : 'subtasks'}.`,
          confirmLabel: 'Complete all',
        });
        if (!confirmed) return;
      }
      await this.tasks.setCompletion(task.id, !task.isDone, !!count);
    } catch (error) {
      if (error?.status !== 409) throw error;
      this.snackBar.open('Tasks changed. Review the list and try again.', 'Dismiss', {
        duration: 7000,
      });
    } finally {
      this.pending.delete(task.id);
    }
  }
}

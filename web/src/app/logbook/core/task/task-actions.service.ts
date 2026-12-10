import { Injectable } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { Tasks } from '@model/tasks';
import { TasksService } from '../tasks.service';
import { TaskCompleteDialogComponent } from './task-complete-dialog.component';

@Injectable({ providedIn: 'root' })
export class TaskActionsService {
  private pending = new Set<string>();
  constructor(
    private tasks: TasksService,
    private dialog: MatDialog,
    private snackBar: MatSnackBar,
  ) {}

  async toggle(task: Tasks): Promise<void> {
    if (this.pending.has(task.id)) return;
    this.pending.add(task.id);
    try {
      const count = task.isDone
        ? 0
        : this.tasks.descendants(task.id).filter((child) => !child.isDone).length;
      if (
        count &&
        !(await firstValueFrom(
          this.dialog
            .open(TaskCompleteDialogComponent, {
              data: { count },
              width: '420px',
            })
            .afterClosed(),
        ))
      )
        return;
      const changes = await this.tasks.setCompletion(task.id, !task.isDone, !!count);
      if (!changes.length) return;
      const notice = this.snackBar.open(task.isDone ? 'Task reopened' : 'Task completed', 'Undo', {
        duration: 7000,
      });
      notice.onAction().subscribe(() => {
        void this.tasks.undoCompletion(changes).catch(() => {
          this.snackBar.open(
            'Tasks changed or could not be restored. Check Show completed.',
            'Dismiss',
            { duration: 7000 },
          );
        });
      });
    } finally {
      this.pending.delete(task.id);
    }
  }
}

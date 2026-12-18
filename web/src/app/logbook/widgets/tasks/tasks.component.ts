import { Component, inject, Injector, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { distinctUntilChanged, map } from 'rxjs';
import { TasksService } from '@shared/tasks.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TaskDrafts } from './task-drafts';
import { TaskComponent } from './task/task.component';

import { MatDialog } from '@angular/material/dialog';
import { Tasks } from '@model/tasks';
import { confirmTaskDeletion } from './task-actions.service';
import { TaskDetailsDialogComponent } from './details-dialog/task-details-dialog.component';

@Component({
  selector: 'app-tasks',
  templateUrl: './tasks.component.html',
  styleUrls: ['./tasks.component.scss'],
  providers: [TaskDrafts],
  imports: [MatButton, MatIcon, TaskComponent],
})
export class TasksComponent {
  private readonly injector = inject(Injector);
  protected readonly draft = signal({ content: '' });
  private pending?: { content: string };

  constructor(
    private readonly dialog: MatDialog,
    protected readonly tasksService: TasksService,
    private logbookInfo: LogbookInfoService,
  ) {
    this.logbookInfo.currentLogbookInfo
      .pipe(
        map((book) => book?.id),
        distinctUntilChanged(),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.pending = undefined;
        this.draft.set({ content: '' });
      });
  }

  openDetails(id: string) {
    this.dialog.open(TaskDetailsDialogComponent, { data: { id }, injector: this.injector, width: '620px' });
  }

  async deleteTask(task: Tasks) {
    const count = this.tasksService.descendants(task.id).length;
    if (await confirmTaskDeletion(this.dialog, task, count))
      await this.tasksService.deleteTask(task.id);
  }

  /** Keep pending and failed submissions protected until creation succeeds. */
  hasDraft(): boolean {
    return !!this.draft().content.trim();
  }

  /** Clear only the submitted draft after a successful create. */
  async addTasks(): Promise<void> {
    const book = this.logbookInfo.logbookInfo;
    const draft = this.draft();
    if (!book?.id || this.pending || !draft.content.trim()) return;
    this.pending = draft;
    try {
      await this.tasksService.addTask({
        ownerGroup: book.ownerGroup,
        accessGroups: book.accessGroups,
        isPrivate: book.isPrivate,
        parentId: book.id,
        snippetType: 'task',
        content: draft.content.trim(),
        isDone: false,
      });
      if (this.draft() === draft) this.draft.set({ content: '' });
    } catch {
      // Keep the draft for another submission.
    } finally {
      if (this.pending === draft) this.pending = undefined;
    }
  }
}

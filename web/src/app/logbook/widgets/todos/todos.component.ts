import { Component, signal, ChangeDetectionStrategy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { distinctUntilChanged, map } from 'rxjs';
import { TasksService } from '@shared/tasks.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TaskComponent } from '../../core/task/task.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-todos',
  templateUrl: './todos.component.html',
  styleUrls: ['./todos.component.scss'],
  imports: [MatButton, MatIcon, TaskComponent],
})
export class TodosComponent {
  protected readonly draft = signal({ content: '' });
  private pending?: { content: string };

  constructor(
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
        content: draft.content,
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

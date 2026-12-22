import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  signal,
  viewChild,
  DestroyRef,
  Injector,
  inject,
  afterNextRender,
} from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { Tasks } from '@model/tasks';
import { TagSuggestions } from '@shared/tag-suggestions';
import { TasksService } from '@shared/tasks.service';
import { TaskComponent } from '../task/task.component';
import { TaskComposerComponent } from '../composer/task-composer.component';
import { TaskDraft, subtaskFromDraft } from '../composer/task-entry';
import { IsAllowedService } from 'src/app/overview/is-allowed.service';
import { TaskDrafts, TaskEntryState } from '../task-drafts';
import { confirmTaskDeletion } from '../task-actions.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-task-details-dialog',
  providers: [IsAllowedService],
  imports: [MatDialogModule, MatButtonModule, MatIcon, TaskComponent, TaskComposerComponent],
  templateUrl: './task-details-dialog.component.html',
  styleUrl: './task-details-dialog.component.scss',
})
export class TaskDetailsDialogComponent {
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  protected readonly tasks = inject(TasksService);
  protected readonly tagSuggestions = inject(TagSuggestions);
  private readonly ref = inject(MatDialogRef<TaskDetailsDialogComponent>);
  private readonly dialog = inject(MatDialog);
  private readonly allowed = inject(IsAllowedService);

  private readonly id = signal(inject<{ id: string }>(MAT_DIALOG_DATA).id);

  private readonly subtaskEditor = viewChild(TaskComposerComponent);
  private readonly parentRow = viewChild(TaskComponent);

  private readonly drafts = inject(TaskDrafts);
  protected readonly subtaskDraft = computed(() => this.drafts.details.additions.get(this.id()));
  readonly showCompleted = signal(true);
  readonly error = signal('');

  readonly task = computed(() => this.tasks.hierarchy().byId.get(this.id()));
  readonly parent = computed(() => {
    const parent = this.tasks.hierarchy().byId.get(this.task()?.parentId);
    return parent?.kind === 'section' ? undefined : parent;
  });

  readonly children = computed(() => this.childTasks(this.id()));
  readonly completedCount = computed(() => this.children().filter((child) => child.isDone).length);

  readonly canAdd = computed(() => {
    const task = this.task();
    if (!task || task.isDone) return false;
    this.allowed.snippet = task;
    return this.allowed.canUpdate(false);
  });

  constructor() {
    effect(() => {
      if (!this.task()) this.ref.close();
    });
  }

  childTasks(id: string) {
    return this.tasks.hierarchy().children.get(id) ?? [];
  }

  open(id: string) {
    this.id.set(id);
    this.error.set('');
  }

  filterByTag(tag: string) {
    this.ref.close(tag);
  }

  readonly createSubtask = async (draft: TaskDraft) => {
    const task = this.task();
    if (!task || !this.canAdd()) throw new Error('Cannot add subtask');
    await this.tasks.addTask(subtaskFromDraft(task, draft));
  };

  beginAdd(id: string) {
    if (id !== this.id()) this.open(id);
    if (!this.canAdd()) return;
    this.drafts.details.additions.open(id, () => new TaskEntryState());
    afterNextRender(() => this.subtaskEditor()?.focus(), { injector: this.injector });
  }

  cancelAdd(restoreFocus = true) {
    this.drafts.details.additions.remove(this.id());
    if (restoreFocus) this.parentRow()?.focusTitle();
    this.error.set('');
  }

  async deleteTask(task: Tasks) {
    try {
      const count = this.tasks.descendants(task.id).length;
      const confirmed = await confirmTaskDeletion(this.dialog, task, count);
      if (!confirmed || this.destroyRef.destroyed || !this.tasks.hierarchy().byId.has(task.id))
        return;
      const ids = [task.id, ...this.tasks.descendants(task.id).map((item) => item.id)];
      await this.tasks.deleteTask(task.id);
      this.drafts.discard(ids);
    } catch {
      this.error.set('Could not delete task. Check your permissions and retry.');
    }
  }
}

import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
  computed,
  signal,
  OnChanges,
  SimpleChanges,
  viewChild,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
} from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { TaskPropertiesComponent, TaskProperties } from '../properties/task-properties.component';
import { TaskComposerComponent } from '../composer/task-composer.component';
import { TaskDrafts, TaskEntryState, TaskEditState } from '../task-drafts';
import { subtaskFromDraft, TaskDraft } from '../composer/task-entry';
import { Tasks, TaskMove } from '@model/tasks';
import { TasksService } from '@shared/tasks.service';
import { IsAllowedService } from 'src/app/overview/is-allowed.service';
import { MatCheckbox, MatCheckboxChange } from '@angular/material/checkbox';
import { MatTooltip, MAT_TOOLTIP_DEFAULT_OPTIONS } from '@angular/material/tooltip';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { TaskActionsService } from '../task-actions.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-task',
  templateUrl: './task.component.html',
  styleUrls: ['./task.component.scss'],
  providers: [
    IsAllowedService,
    {
      provide: MAT_TOOLTIP_DEFAULT_OPTIONS,
      useFactory: () => ({
        ...inject(MAT_TOOLTIP_DEFAULT_OPTIONS, { skipSelf: true }),
        disableTooltipInteractivity: true,
      }),
    },
  ],
  imports: [
    MatCheckbox,
    MatTooltip,
    MatIconButton,
    MatIcon,
    MatMenuModule,
    DatePipe,
    NgTemplateOutlet,
    TaskComposerComponent,
    TaskPropertiesComponent,
  ],
})
export class TaskComponent implements OnChanges {
  private readonly injector = inject(Injector);
  protected readonly tasksService = inject(TasksService);
  private readonly actions = inject(TaskActionsService);
  protected readonly isActionAllowed = inject(IsAllowedService);

  readonly taskSaved = input<(id: string, focusTitle: boolean) => void>();
  readonly task = input.required<Tasks>();
  readonly children = input<readonly Tasks[]>([]);
  readonly expanded = input(false);
  readonly showDisclosure = input(true);
  readonly externalComposer = input(false);
  readonly showDetails = input(true);
  readonly allowMoves = input(false);
  readonly contextOnly = input(false);

  readonly moveRequested = output<TaskMove>();
  readonly additionRequested = output<void>();
  readonly tagSelected = output<string>();
  readonly detailsRequested = output<string>();
  readonly expansionChanged = output<void>();
  readonly subtaskAdded = output<void>();
  readonly deletionRequested = output<void>();

  readonly titleButton = viewChild<ElementRef<HTMLButtonElement>>('titleButton');
  readonly editor = viewChild<TaskComposerComponent>('editor');
  readonly subtaskEditor = viewChild<TaskComposerComponent>('subtaskEditor');

  private readonly drafts = inject(TaskDrafts);
  private readonly editors = computed(() =>
    this.externalComposer() ? this.drafts.details : this.drafts.panel,
  );
  readonly editState = computed(() => this.editors().edits.get(this.task().id));
  protected readonly subtaskDraft = computed(() => this.editors().additions.get(this.task().id));
  private readonly updating = signal(false);
  private readonly toggling = signal(false);
  readonly busy = computed(
    () => this.updating() || this.toggling() || !!this.editState()?.saving(),
  );
  readonly error = signal('');

  readonly editing = computed(() => !!this.editState());
  readonly editParent = computed(() => {
    return this.tasksService.hierarchy().byId.get(this.task().parentId);
  });

  protected readonly taskText = computed(() => {
    const [title, ...lines] = this.task().content.split(/\r?\n/);
    const description = lines.map((line) => {
      const bullet = /^[-*] \s*\S/.test(line);
      return { bullet, text: bullet ? line.slice(2) : line };
    });
    return { title, description };
  });

  readonly completedChildren = computed(() => {
    return this.children().filter((child) => child.isDone).length;
  });

  ngOnChanges(changes: SimpleChanges) {
    if (changes['task'] && changes['task'].previousValue?.id !== this.task().id) {
      this.error.set('');
    }
    this.isActionAllowed.snippet = this.task();
    this.isAllowed();
  }

  focusTitle() {
    afterNextRender(() => this.titleButton()?.nativeElement.focus(), { injector: this.injector });
  }

  canMove(direction: TaskMove) {
    return !this.busy() && this.tasksService.canMove(this.task(), direction);
  }

  async toggleTaskIsDone(event?: MatCheckboxChange) {
    if (!this.isActionAllowed.canUpdate(false) || this.busy() || this.editing()) return;
    const previous = this.task().isDone;
    this.toggling.set(true);
    this.error.set('');
    try {
      await this.actions.toggle(this.task());
    } catch {
      this.error.set('Could not save task. Please retry.');
    } finally {
      this.toggling.set(false);
    }
    if (event) {
      event.source.checked =
        this.tasksService.hierarchy().byId.get(this.task().id)?.isDone ?? previous;
    }
  }

  async updateProperties(patch: TaskProperties) {
    if (this.busy() || !this.isActionAllowed.canUpdate(false)) return;
    const id = this.task().id;
    this.updating.set(true);
    this.error.set('');
    try {
      await this.tasksService.updateTask(patch, id);
    } catch {
      if (this.task().id === id) this.error.set('Could not update task. Please retry.');
    } finally {
      this.updating.set(false);
    }
  }

  startEdit() {
    if (this.busy() || !this.isActionAllowed.canUpdate(false)) return;
    this.editors().edits.open(
      this.task().id,
      () => new TaskEditState(this.task(), this.tasksService.sections()),
    );
    this.error.set('');
  }

  editDescription() {
    this.startEdit();
    afterNextRender(() => this.editor()?.editDescription(), { injector: this.injector });
  }

  cancelEdit(restoreFocus = true) {
    if (this.busy()) return;
    this.editors().edits.remove(this.task().id);
    if (restoreFocus) this.focusTitle();
    this.error.set('');
  }

  async saveEdit() {
    const editor = this.editor();
    const content = editor?.text().trim();
    if (!content || this.busy() || !this.editing() || !this.isActionAllowed.canUpdate(false))
      return;
    const draft = editor.draft();
    if (!draft.content) {
      this.error.set('Add a task name before saving.');
      return;
    }

    // Compare parsed drafts so normalization cannot overwrite an untouched field.
    const edits = this.editors().edits;
    const state = this.editState();
    const original = state.original;
    const patch: Partial<Tasks> = {};
    if (draft.content !== original.content) patch.content = draft.content;
    if (JSON.stringify(draft.tags) !== JSON.stringify(original.tags)) patch.tags = draft.tags;
    if (draft.parentId && draft.parentId !== original.parentId) patch.parentId = draft.parentId;
    if (draft.dueAt !== original.dueAt || draft.dueHasTime !== original.dueHasTime) {
      patch.dueAt = draft.dueAt ?? null;
      patch.dueHasTime = !!draft.dueHasTime;
    }

    if (!Object.keys(patch).length) {
      this.cancelEdit();
      return;
    }

    const id = this.task().id;
    state.saving.set(true);
    state.error.set('');
    try {
      await this.tasksService.updateTask(patch, id);
      if (edits.get(id) !== state) return;
      edits.remove(id);
      const focusTitle = editor.hasFocus;
      const notify = this.taskSaved();
      if (notify) notify(id, focusTitle);
      else if (focusTitle) this.focusTitle();
    } catch {
      state.error.set('Could not save task. Please retry.');
    } finally {
      state.saving.set(false);
    }
  }

  deleteTask() {
    if (this.isActionAllowed.canDelete(false) && !this.busy() && !this.editing())
      this.deletionRequested.emit();
  }

  openSubtaskInput() {
    if (this.busy() || this.editing() || !this.isActionAllowed.canUpdate(false)) return;
    if (this.task().isDone) return;
    if (this.externalComposer()) {
      this.additionRequested.emit();
      return;
    }
    this.editors().additions.open(this.task().id, () => new TaskEntryState());
    this.subtaskEditor()?.focus();
  }

  cancelSubtask(restoreFocus = true) {
    if (this.busy()) return;
    this.editors().additions.remove(this.task().id);
    if (restoreFocus) this.focusTitle();
  }

  readonly createSubtask = async (draft: TaskDraft) => {
    if (!this.isActionAllowed.canUpdate(false) || this.task().isDone)
      throw new Error('Cannot add subtask');
    const saved = await this.tasksService.addTask(subtaskFromDraft(this.task(), draft));
    this.subtaskAdded.emit();
    if (saved?.id) this.taskSaved()?.(saved.id, false);
  };

  isAllowed() {
    this.isActionAllowed.tooltips = {};
    this.isActionAllowed.canDelete(false);
    this.isActionAllowed.canUpdate(false);
  }
}

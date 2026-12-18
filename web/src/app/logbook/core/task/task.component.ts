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
import { DatePipe } from '@angular/common';
import { TaskComposerComponent, TaskEntryState } from './composer/task-composer.component';
import {
  literalTaskWords,
  parseTaskEntry,
  taskEntryText,
  subtaskFromDraft,
  TaskDraft,
} from './composer/task-entry';
import { Tasks, TaskMove } from '@model/tasks';
import { TasksService } from '@shared/tasks.service';
import { IsAllowedService } from 'src/app/overview/is-allowed.service';
import { MatCheckbox, MatCheckboxChange } from '@angular/material/checkbox';
import { MatTooltip, MAT_TOOLTIP_DEFAULT_OPTIONS } from '@angular/material/tooltip';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { TaskActionsService } from './task-actions.service';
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
    TaskComposerComponent,
  ],
})
export class TaskComponent implements OnChanges {
  private injector = inject(Injector);
  readonly titleButton = viewChild<ElementRef<HTMLButtonElement>>('titleButton');
  readonly taskSaved = input<(id: string, focusTitle: boolean) => void>();
  readonly task = input.required<Tasks>();
  focusTitle() {
    afterNextRender(() => this.titleButton()?.nativeElement.focus(), { injector: this.injector });
  }
  readonly children = input<readonly Tasks[]>([]);
  readonly expanded = input(false);
  readonly showDisclosure = input(true);
  readonly externalComposer = input(false);
  readonly showDetails = input(true);
  readonly allowMoves = input(false);
  readonly moveRequested = output<TaskMove>();
  canMove(direction: TaskMove) {
    return !this.busy() && this.tasksService.canMove(this.task(), direction);
  }
  readonly additionRequested = output<void>();
  readonly contextOnly = input(false);
  readonly tagSelected = output<string>();
  readonly detailsRequested = output<string>();
  readonly expansionChanged = output<void>();
  readonly subtaskAdded = output<void>();
  readonly deletionRequested = output<void>();
  readonly editor = viewChild<TaskComposerComponent>('editor');
  readonly editState = signal<TaskEntryState | undefined>(undefined);
  readonly editing = computed(() => !!this.editState());
  readonly editParent = computed(() => {
    return this.tasksService.hierarchy().byId.get(this.task().parentId);
  });
  private originalDraft: TaskDraft;
  readonly showSubtaskInput = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');

  protected readonly tasksService = inject(TasksService);
  private readonly actions = inject(TaskActionsService);
  protected readonly isActionAllowed = inject(IsAllowedService);

  ngOnChanges(changes: SimpleChanges) {
    if (changes['task'] && changes['task'].previousValue?.id !== this.task().id) {
      this.editState.set(undefined);
      this.showSubtaskInput.set(false);
      this.error.set('');
    }
    this.isActionAllowed.snippet = this.task();
    this.isAllowed();
  }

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

  async toggleTaskIsDone(event?: MatCheckboxChange) {
    if (!this.isActionAllowed.canUpdate(false) || this.busy() || this.editing()) return;
    const previous = this.task().isDone;
    await this.perform(() => this.actions.toggle(this.task()));
    if (event) {
      event.source.checked =
        this.tasksService.hierarchy().byId.get(this.task().id)?.isDone ?? previous;
    }
  }

  startEdit() {
    if (this.busy() || !this.isActionAllowed.canUpdate(false)) return;
    const text = taskEntryText(this.task());
    // Existing title words were deliberately saved as text, even if they look like metadata.
    const literal = literalTaskWords(this.task().content);
    const now = new Date();
    this.originalDraft = parseTaskEntry(text, this.tasksService.sections(), now, literal);
    this.editState.set(new TaskEntryState(text, literal, now));
    this.error.set('');
  }

  cancelEdit(restoreFocus = true) {
    if (this.busy()) return;
    this.editState.set(undefined);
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
    const original = this.originalDraft;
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
    await this.perform(async () => {
      await this.tasksService.updateTask(patch, id);
      this.editState.set(undefined);
      const focusTitle = editor.hasFocus;
      const notify = this.taskSaved();
      if (notify) notify(id, focusTitle);
      else if (focusTitle) this.focusTitle();
    });
  }

  deleteTask() {
    if (this.isActionAllowed.canDelete(false) && !this.busy() && !this.editing())
      this.deletionRequested.emit();
  }

  readonly subtaskEditor = viewChild<TaskComposerComponent>('subtaskEditor');
  openSubtaskInput() {
    if (this.busy() || this.editing() || !this.isActionAllowed.canUpdate(false)) return;
    if (this.task().isDone) return;
    if (this.externalComposer()) {
      this.additionRequested.emit();
      return;
    }
    this.showSubtaskInput.set(true);
    this.subtaskEditor()?.focus();
  }

  cancelSubtask(restoreFocus = true) {
    if (this.busy()) return;
    this.showSubtaskInput.set(false);
    if (restoreFocus) this.focusTitle();
  }

  createSubtask = async (draft: TaskDraft) => {
    if (!this.isActionAllowed.canUpdate(false) || this.task().isDone)
      throw new Error('Cannot add subtask');
    const saved = await this.tasksService.addTask(subtaskFromDraft(this.task(), draft));
    this.subtaskAdded.emit();
    if (saved?.id) this.taskSaved()?.(saved.id, false);
  };
  private async perform(action: () => Promise<void>) {
    this.busy.set(true);
    this.error.set('');
    try {
      await action();
    } catch {
      this.error.set('Could not save task. Please retry.');
    } finally {
      this.busy.set(false);
    }
  }

  isAllowed() {
    this.isActionAllowed.tooltips = {};
    this.isActionAllowed.canDelete(false);
    this.isActionAllowed.canUpdate(false);
  }
}

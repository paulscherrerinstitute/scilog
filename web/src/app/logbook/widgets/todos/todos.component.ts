import {
  ChangeDetectionStrategy,
  Component,
  SimpleChanges,
  OnChanges,
  OnInit,
  NgZone,
  ElementRef,
  afterNextRender,
  afterRenderEffect,
  Injector,
  DestroyRef,
  inject,
  signal,
  computed,
  input,
  viewChild,
  effect,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Tasks, TaskMove } from '@model/tasks';
import { TasksService } from '@shared/tasks.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { interval, map } from 'rxjs';
import { toSignal, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { CdkDragDrop, CdkDragMove, CdkDragStart, DragDropModule } from '@angular/cdk/drag-drop';
import { IsAllowedService } from 'src/app/overview/is-allowed.service';
import {
  TaskComposerComponent,
  TaskEntryState,
} from '../../core/task/composer/task-composer.component';
import { taskDropHint, TaskDropHint } from '../../core/task/task-drop';
import { indexTasks, taskDescendants } from '../../core/task/task-index';
import { TaskDraft } from '../../core/task/composer/task-entry';
import { TaskDetailsDialogComponent } from '../../core/task/details-dialog/task-details-dialog.component';
import { MatDialog } from '@angular/material/dialog';
import { TaskComponent } from '../../core/task/task.component';
import { confirmTaskDeletion } from '../../core/task/task-actions.service';
import { DisplayRow, taskDisplayGroups } from '../../core/task/task-display';
import { TaskViewState } from './task-view-state';
import { TaskToolbarComponent } from './task-toolbar/task-toolbar.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-todos',
  providers: [IsAllowedService, TaskViewState],
  templateUrl: './todos.component.html',
  styleUrls: ['./todos.component.scss'],
  imports: [
    NgTemplateOutlet,
    FormsModule,
    TaskComponent,
    TaskToolbarComponent,
    MatButton,
    MatIconButton,
    MatIcon,
    MatMenuModule,
    DragDropModule,
    TaskComposerComponent,
  ],
})
export class TodosComponent implements OnChanges, OnInit {
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly tasksService = inject(TasksService);
  private readonly logbookInfo = inject(LogbookInfoService);
  private readonly dialog = inject(MatDialog);
  private readonly allowed = inject(IsAllowedService);
  readonly widgetId = input('standalone');
  readonly widgetTitle = input('Tasks');
  readonly view = inject(TaskViewState);
  private readonly toolbar = viewChild.required(TaskToolbarComponent);
  private readonly container = viewChild.required<ElementRef<HTMLElement>>('taskContainer');
  private readonly sectionInput = viewChild<ElementRef<HTMLInputElement>>('sectionInput');

  private viewGeneration = 0;
  private readonly logbookId = signal<string | undefined>(undefined);
  readonly bookId = computed(() => this.logbookId() ?? this.logbookInfo.logbookInfo?.id);
  readonly composerParent = signal<string | null>(null);
  readonly entryState = signal<TaskEntryState | undefined>(undefined);
  readonly saving = computed(() => this.entryState()?.saving() ?? false);
  readonly sectionDraft = signal('');
  readonly showSectionInput = signal(false);
  readonly editingSection = signal<string | null>(null);
  readonly sectionText = signal('');
  readonly error = signal('');
  readonly busy = signal(false);
  readonly hiddenTaskId = signal<string | undefined>(undefined);
  private noticeTimer?: ReturnType<typeof setTimeout>;

  readonly draggedId = signal<string | null>(null);
  readonly draggingIds = signal(new Set<string>());
  readonly dropHint = signal<TaskDropHint | null>(null);
  // Keep the DOM and drop targets stable during a live refresh.
  private readonly dragSnapshot = signal<Tasks[] | null>(null);
  readonly tasks = computed(() => this.dragSnapshot() ?? this.tasksService.tasks());
  private readonly hierarchy = computed(() =>
    this.dragSnapshot() ? indexTasks(this.tasks()) : this.tasksService.hierarchy(),
  );
  readonly sectionCounts = computed(() => {
    const index = this.hierarchy();
    const counts = new Map<string, number>();
    for (const section of index.byId.values()) {
      if (section.kind !== 'section') continue;
      const open = taskDescendants(index, section.id).filter(
        (task) => !task.isDone && task.kind !== 'section',
      );
      counts.set(section.id, open.length);
    }
    return counts;
  });
  readonly numTasks = computed(
    () => this.tasks().filter((task) => task.kind !== 'section' && !task.isDone).length,
  );
  // Don't hold the Zone.js host open with a recurring timer. Signals schedule
  // the date-filter refresh in either change detection mode.
  private readonly now = inject(NgZone).runOutsideAngular(() =>
    toSignal(interval(60_000).pipe(map(() => new Date())), {
      initialValue: new Date(),
      injector: this.injector,
    }),
  );
  private readonly projection = computed(() =>
    taskDisplayGroups(
      this.tasks(),
      this.bookId(),
      this.view.display(),
      this.view.showCompleted(),
      this.view.expanded(),
      this.view.collapsedSections(),
      this.now(),
      this.view.filteredCollapsed(),
      this.hierarchy(),
    ),
  );
  readonly groups = computed(() => this.projection().groups);
  readonly rows = computed(() => this.projection().rows);
  readonly matchedCount = computed(() => this.projection().matchedCount);
  readonly globalComposer = computed(() => {
    const parent = this.composerParent();
    return (
      !!parent &&
      (parent === this.bookId() ||
        this.view.computedGroups() ||
        this.view.collapsedSections().has(parent) ||
        !this.groups().some((group) => group.id === parent))
    );
  });
  readonly composerContext = computed(
    () => this.hierarchy().byId.get(this.composerParent())?.content ?? 'No section',
  );

  constructor() {
    afterRenderEffect(() => this.sectionInput()?.nativeElement.focus());
    effect(() => {
      const id = this.hiddenTaskId();
      if (id && this.rows().some((row) => row.task.id === id)) this.clearNotice();
    });
    this.destroyRef.onDestroy(() => clearTimeout(this.noticeTimer));
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['widgetId'] && this.logbookId()) this.restoreWidget();
  }

  ngOnInit() {
    this.logbookInfo.currentLogbookInfo
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((book) => {
        if (book?.id === this.logbookId()) return;
        this.logbookId.set(book?.id);
        this.restoreWidget();
      });
  }

  private restoreWidget() {
    this.viewGeneration++;
    this.view.restore(this.logbookId(), this.widgetId());
    this.clearNotice();
    this.composerParent.set(null);
    this.entryState.set(undefined);
    this.showSectionInput.set(false);
    this.sectionDraft.set('');
    this.editingSection.set(null);
    this.sectionText.set('');
    this.error.set('');
    this.finishDrag();
  }

  hasDraft(): boolean {
    return !!(
      this.entryState()?.value().text.trim() ||
      this.sectionDraft().trim() ||
      this.editingSection()
    );
  }

  canEdit(task: Tasks): boolean {
    this.allowed.snippet = task;
    return this.allowed.canUpdate(false);
  }
  canMove(task: Tasks) {
    return this.view.manualOrder() && this.canEdit(task);
  }
  startDrag(event: CdkDragStart<Tasks>) {
    if (!this.view.manualOrder()) return;
    this.dragSnapshot.set(this.tasks());
    this.draggedId.set(event.source.data.id);
    this.draggingIds.set(
      new Set([
        this.draggedId(),
        ...this.tasksService.descendants(this.draggedId()).map((task) => task.id),
      ]),
    );
    this.dropHint.set(null);
  }
  dragMoved(event: CdkDragMove<Tasks>) {
    const point = {
      x: event.pointerPosition.x - window.scrollX,
      y: event.pointerPosition.y - window.scrollY,
    };
    const container = this.container().nativeElement;
    this.dropHint.set(
      taskDropHint(
        event.source.data,
        point,
        container.getBoundingClientRect(),
        [...container.querySelectorAll<HTMLElement>('[data-drop-parent]')].map((element) => ({
          parentId: element.dataset['dropParent'],
          bounds: element.getBoundingClientRect(),
        })),
        [...container.querySelectorAll<HTMLElement>('[data-row-id]')].map((element) => ({
          id: element.dataset['rowId'],
          bounds: element.getBoundingClientRect(),
          height: element.offsetHeight,
        })),
        this.hierarchy(),
        this.draggingIds(),
      ),
    );
  }

  endDrag() {
    // CDK emits ended before dropped. Give the drop handler time to capture
    // its projection before clearing cancelled or outside-container drags.
    queueMicrotask(() => {
      if (this.draggedId() && !this.busy()) this.finishDrag();
    });
  }

  finishDrag() {
    this.draggedId.set(null);
    this.draggingIds.set(new Set());
    this.dropHint.set(null);
    this.dragSnapshot.set(null);
  }

  // A user can leave and revisit the same logbook while a write or confirmation is pending.
  private async runMutation(message: string, action: (isCurrent: () => boolean) => Promise<void>) {
    if (this.busy()) return;
    const generation = this.viewGeneration;
    const isCurrent = () => !this.destroyRef.destroyed && generation === this.viewGeneration;
    this.busy.set(true);
    try {
      await action(isCurrent);
    } catch {
      if (isCurrent()) this.error.set(message);
    } finally {
      this.busy.set(false);
    }
  }

  async drop(event: CdkDragDrop<unknown>) {
    const hint = this.dropHint();
    if (this.view.manualOrder() && hint && event.isPointerOverContainer) {
      await this.runMutation(
        'Could not move task. Check your permissions and retry.',
        async (isCurrent) => {
          await this.tasksService.moveBefore(event.item.data, hint.parentId, hint.beforeId);
          if (!isCurrent()) return;
          this.view.revealParent(hint.parentId);
        },
      );
    }
    this.finishDrag();
  }

  async keyboardMove(event: KeyboardEvent, task: Tasks) {
    if (!this.view.manualOrder() || !event.altKey || this.busy() || this.saving()) return;
    const direction = (
      { ArrowUp: 'up', ArrowDown: 'down', ArrowRight: 'indent', ArrowLeft: 'outdent' } as const
    )[event.key];
    if (!direction) return;
    event.preventDefault();
    event.stopPropagation();
    await this.move(task, direction);
  }

  async move(task: Tasks, direction: TaskMove) {
    if (this.saving() || !this.canMove(task) || !this.tasksService.canMove(task, direction)) return;
    await this.runMutation('Could not move task. Please retry.', async (isCurrent) => {
      await this.tasksService.moveTask(task, direction);
      if (!isCurrent()) return;
      this.view.expandAncestors(task.id, this.tasksService.hierarchy());
      this.focusAfterRender(`[data-row-id="${CSS.escape(task.id)}"] > .drag-grip`);
    });
  }

  async saveSection() {
    const content = this.sectionDraft().trim();
    if (!content) return;
    await this.runMutation('Could not add section. Your draft is kept.', async (isCurrent) => {
      await this.tasksService.addTask({
        content,
        parentId: this.bookId(),
        kind: 'section',
        snippetType: 'task',
        isDone: false,
        isPrivate: this.logbookInfo.logbookInfo.isPrivate,
      });
      if (!isCurrent()) return;
      this.sectionDraft.set('');
      this.showSectionInput.set(false);
    });
  }

  editSection(section: Tasks) {
    if (!this.canEdit(section)) return;
    this.editingSection.set(section.id);
    this.sectionText.set(section.content);
  }

  async renameSection(section: Tasks) {
    const content = this.sectionText().trim();
    if (!content) return;
    await this.runMutation('Could not rename section.', async (isCurrent) => {
      await this.tasksService.updateTask({ content }, section.id);
      if (isCurrent() && this.editingSection() === section.id) this.editingSection.set(null);
    });
  }

  clearNotice() {
    clearTimeout(this.noticeTimer);
    this.hiddenTaskId.set(undefined);
  }
  // A move or filter change can destroy the editing row before the save returns.
  taskSaved = (id: string, focusTitle: boolean) => {
    if (!this.hierarchy().byId.has(id)) return;
    if (!this.rows().some((row) => row.task.id === id)) {
      this.clearNotice();
      this.hiddenTaskId.set(id);
      this.noticeTimer = setTimeout(() => this.clearNotice(), 8000);
    }
    if (focusTitle) this.focusAfterRender(`[data-task-id="${CSS.escape(id)}"] .task-text`);
  };
  private focusAfterRender(selector: string) {
    const generation = this.viewGeneration;
    afterNextRender(
      () => {
        if (generation !== this.viewGeneration) return;
        const target = this.container()?.nativeElement.querySelector<HTMLElement>(selector);
        if (target) target.focus();
        else this.toolbar().focusAdd();
      },
      { injector: this.injector },
    );
  }
  createDraft = async (draft: TaskDraft) => {
    const parent = this.hierarchy().byId.get(draft.parentId);
    const generation = this.viewGeneration;
    const saved = await this.tasksService.addTask({
      ...draft,
      snippetType: 'task',
      isDone: false,
      isPrivate: parent?.isPrivate ?? this.logbookInfo.logbookInfo.isPrivate,
    });
    if (generation !== this.viewGeneration) return;
    if (parent) this.view.revealParent(parent.id);
    if (saved?.id) this.taskSaved(saved.id, false);
  };
  showHiddenTask(id: string) {
    // Restore focus to a stable control when the temporary notice disappears.
    const input = this.container()?.nativeElement.querySelector<HTMLTextAreaElement>('textarea');
    if (input) input.focus({ preventScroll: true });
    else this.toolbar().focusAdd();
    this.clearNotice();
    this.openDetails(id);
  }

  openDetails(id: string) {
    const generation = this.viewGeneration;
    this.dialog
      .open(TaskDetailsDialogComponent, {
        data: { id },
        width: '620px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((tag: string | undefined) => {
        if (tag && generation === this.viewGeneration) {
          this.view.changeDisplay({ tags: [tag] });
        }
      });
  }

  beginAddTask(parentId = this.bookId()) {
    if (this.busy() || this.saving()) return;
    this.composerParent.set(parentId);
    if (!this.entryState()) this.entryState.set(new TaskEntryState());
    if (parentId === this.bookId()) this.container().nativeElement.scrollTop = 0;
    this.focusAfterRender('.group-footer textarea, .global-composer textarea');
  }

  cancelAddTask(restoreFocus = true) {
    if (this.busy() || this.saving()) return;
    const parent = this.composerParent();
    if (restoreFocus && parent) {
      if (this.globalComposer()) this.toolbar().focusAdd();
      else this.focusAfterRender(`[data-drop-parent="${CSS.escape(parent)}"] .add-task-trigger`);
    }
    this.composerParent.set(null);
    this.entryState.set(undefined);
    this.error.set('');
  }

  canDeleteSection(section: Tasks) {
    this.allowed.snippet = section;
    return this.allowed.canDelete(false);
  }
  deleteSection(section: Tasks) {
    const row = this.rows().find((item) => item.task.id === section.id);
    if (row) void this.deleteTask(row);
  }
  async deleteTask({ task, descendantCount }: DisplayRow) {
    await this.runMutation(
      'Could not delete task. Check your permissions and retry.',
      async (isCurrent) => {
        const confirmed = await confirmTaskDeletion(this.dialog, task, descendantCount);
        if (!confirmed || !isCurrent()) return;
        await this.tasksService.deleteTask(task.id);
        if (isCurrent()) this.view.forgetTask(task.id);
      },
    );
  }

  retry() {
    this.error.set('');
    if (this.logbookId()) void this.tasksService.getTasks(this.logbookId());
  }
}

import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnInit,
  OnDestroy,
  ViewChild,
  ElementRef,
  NgZone,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Tasks } from '@model/tasks';
import { TasksService } from '@shared/tasks.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ChangeStreamService } from '@shared/change-stream.service';
import { Subscription, combineLatest, firstValueFrom } from 'rxjs';
import { ViewsService } from '@shared/views.service';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { CdkDragDrop, CdkDragMove, CdkDragStart, DragDropModule } from '@angular/cdk/drag-drop';
import { IsAllowedService } from 'src/app/overview/is-allowed.service';
import { TaskComposerComponent, TaskEntryState } from '../../core/task/task-composer.component';
import { TaskDraft } from '../../core/task/task-entry';
import { TaskDetailsDialogComponent } from '../../core/task/task-details-dialog.component';
import { MatDialog } from '@angular/material/dialog';
import { TaskComponent } from '../../core/task/task.component';
import { TaskDeleteDialogComponent } from '../../core/task/task-delete-dialog.component';
import {
  TaskDisplay,
  TaskGroup,
  defaultTaskDisplay,
  restoreTaskDisplay,
  hasTaskCriteria,
  taskDisplayGroups,
} from '../../core/task/task-display';
import { TaskFilter, TaskRow } from '../../core/task/task-tree';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-todos',
  providers: [IsAllowedService],
  templateUrl: './todos.component.html',
  styleUrls: ['./todos.component.scss'],
  imports: [
    FormsModule,
    TaskComponent,
    MatButton,
    MatIconButton,
    MatIcon,
    MatMenuModule,
    DragDropModule,
    TaskComposerComponent,
  ],
})
export class TodosComponent implements OnInit, OnDestroy {
  @Input() configIndex: number;
  tasks: Tasks[] = [];
  rows: TaskRow[] = [];
  composerParent: string | null = null;
  entryState?: TaskEntryState;
  @ViewChild('displayButton', { read: ElementRef }) displayButton: ElementRef<HTMLButtonElement>;
  restoreDisplayFocus() {
    this.displayButton?.nativeElement.focus({ preventScroll: true });
  }
  get globalComposer() {
    return (
      this.computedGroups ||
      !!(this.composerParent && !this.groups.some((group) => group.id === this.composerParent))
    );
  }
  get composerContext() {
    return (
      this.sections.find((section) => section.id === this.composerParent)?.content ?? 'No section'
    );
  }
  groups: TaskGroup[] = [];
  display = defaultTaskDisplay();
  matchedCount = 0;
  private viewClock?: ReturnType<typeof setInterval>;
  collapsedSections = new Set<string>();
  sectionDraft = '';
  showSectionInput = false;
  editingSection: string | null = null;
  sectionText = '';
  draggedId: string | null = null;
  draggingIds = new Set<string>();
  dropHint: {
    parentId: string;
    beforeId?: string;
    targetId: string;
    mode: 'before' | 'after' | 'inside';
    text: string;
  } | null = null;
  @ViewChild('taskContainer') container: ElementRef<HTMLElement>;
  @ViewChild('sectionInput') set sectionInput(input: ElementRef<HTMLInputElement>) {
    input?.nativeElement.focus();
  }

  numTasks = 0;
  filter: TaskFilter = 'open';
  expanded = new Set<string>();
  filteredCollapsed = new Set<string>();
  error = '';
  busy = false;
  private subscriptions: Subscription[] = [];
  private notificationSubscription: Subscription;
  private logbookId: string;

  constructor(
    private tasksService: TasksService,
    private logbookInfo: LogbookInfoService,
    private notificationService: ChangeStreamService,
    private views: ViewsService,
    private dialog: MatDialog,
    private allowed: IsAllowedService,
    private zone: NgZone,
  ) {}

  ngOnInit() {
    this.zone.runOutsideAngular(() => {
      this.viewClock = setInterval(() => {
        if (!this.draggedId) this.zone.run(() => this.rebuild());
      }, 60000);
    });
    this.subscriptions.push(
      this.tasksService.currentTasks.subscribe((tasks) => {
        if (this.draggedId) return;
        this.tasks = tasks;
        this.numTasks = tasks.filter((task) => task.kind !== 'section' && !task.isDone).length;
        this.rebuild();
      }),
    );
    this.subscriptions.push(this.tasksService.errors.subscribe((error) => (this.error = error)));
    this.subscriptions.push(
      combineLatest([
        this.logbookInfo.currentLogbookInfo,
        this.views.currentWidgetConfigs,
      ]).subscribe(([book, configs]) => {
        const id = book?.id;
        this.notificationSubscription?.unsubscribe();
        if (id !== this.logbookId) {
          this.logbookId = id;
          this.restoreView();
          this.composerParent = null;
          this.entryState = undefined;
          this.showSectionInput = false;
          this.rebuild();
        }
        const config = configs?.[this.configIndex]?.config;
        if (!id || !config) return;
        // Clone config: the task filter must not modify the dashboard's saved configuration.
        const taskConfig = { ...config, filter: { ...config.filter, snippetType: ['task'] } };
        this.notificationSubscription = this.notificationService
          .getNotification(id, taskConfig)
          .subscribe((data) => {
            if (id === this.logbookId) this.tasksService.taskChange(data);
          });
      }),
    );
  }

  get sections() {
    return this.tasks.filter((task) => task.kind === 'section');
  }
  get tags() {
    return [...new Set(this.tasks.flatMap((task) => task.tags ?? []))].sort();
  }
  get bookId() {
    return this.logbookId ?? this.logbookInfo.logbookInfo?.id;
  }
  get activeTag() {
    return this.display.tags.length === 1 ? this.display.tags[0] : '';
  }
  get hasCriteria() {
    return hasTaskCriteria(this.display);
  }
  get manualOrder() {
    return this.display.groupBy === 'section' && this.display.sortBy === 'manual';
  }
  get computedGroups() {
    return this.display.groupBy !== 'section';
  }
  get customDisplay() {
    return (
      this.hasCriteria ||
      this.computedGroups ||
      this.display.sortBy !== 'manual' ||
      this.filter === 'all'
    );
  }
  private rebuild() {
    const result = taskDisplayGroups(
      this.tasks,
      this.bookId,
      this.display,
      this.filter,
      this.expanded,
      this.collapsedSections,
      new Date(),
      this.filteredCollapsed,
    );
    this.groups = result.groups;
    this.rows = result.rows;
    this.matchedCount = result.matchedCount;
  }
  changeDisplay() {
    this.display = restoreTaskDisplay(this.display);
    this.saveView();
    this.rebuild();
  }
  resetDisplay() {
    this.display = defaultTaskDisplay();
    this.filter = 'open';
    this.saveView();
    this.rebuild();
  }
  manualView() {
    this.display.groupBy = 'section';
    this.display.sortBy = 'manual';
    this.display.direction = 'asc';
    this.changeDisplay();
  }
  togglePriority(priority: number) {
    this.display.priorities = this.display.priorities.includes(priority)
      ? this.display.priorities.filter((item) => item !== priority)
      : [...this.display.priorities, priority];
    this.changeDisplay();
  }
  selectTag(tag: string) {
    this.display.tags = this.display.tags.includes(tag)
      ? this.display.tags.filter((item) => item !== tag)
      : [...this.display.tags, tag];
    this.changeDisplay();
  }
  toggleSection(id: string) {
    if (this.collapsedSections.has(id)) this.collapsedSections.delete(id);
    else this.collapsedSections.add(id);
    this.saveView();
    this.rebuild();
  }
  canEdit(task: Tasks): boolean {
    this.allowed.snippet = task;
    return this.allowed.canUpdate(false);
  }
  canMove(task: Tasks) {
    this.allowed.snippet = task;
    return this.manualOrder && this.allowed.canUpdate(false);
  }
  startDrag(event: CdkDragStart<Tasks>) {
    if (!this.manualOrder) return;
    this.draggedId = event.source.data.id;
    this.draggingIds = new Set([
      this.draggedId,
      ...this.tasksService.descendants(this.draggedId).map((task) => task.id),
    ]);
    this.dropHint = null;
  }
  dragMoved(event: CdkDragMove<Tasks>) {
    const point = {
      x: event.pointerPosition.x - window.scrollX,
      y: event.pointerPosition.y - window.scrollY,
    };
    const container = this.container.nativeElement;
    const bounds = container.getBoundingClientRect();
    if (
      point.x < bounds.left ||
      point.x > bounds.right ||
      point.y < bounds.top ||
      point.y > bounds.bottom
    ) {
      this.dropHint = null;
      return;
    }
    const source = event.source.data;
    const footers = [...container.querySelectorAll<HTMLElement>('[data-drop-parent]')];
    const footer = footers.find((element) => {
      const rect = element.getBoundingClientRect();
      return point.y >= rect.top && point.y <= rect.bottom;
    });
    if (footer && source.kind !== 'section') {
      const parentId = footer.dataset['dropParent'];
      if (this.draggingIds.has(parentId)) {
        this.dropHint = null;
        return;
      }
      const name = this.tasks.find((task) => task.id === parentId)?.content ?? 'No section';
      this.dropHint = { parentId, targetId: parentId, mode: 'inside', text: `Move to ${name}` };
      return;
    }
    const candidates = [...container.querySelectorAll<HTMLElement>('[data-row-id]')].filter(
      (element) =>
        !this.draggingIds.has(element.dataset['rowId']) &&
        element.offsetHeight > 0 &&
        (source.kind !== 'section' ||
          this.tasks.find((task) => task.id === element.dataset['rowId'])?.kind === 'section'),
    );
    const target = candidates.sort(
      (a, b) =>
        Math.abs(point.y - (a.getBoundingClientRect().top + a.offsetHeight / 2)) -
        Math.abs(point.y - (b.getBoundingClientRect().top + b.offsetHeight / 2)),
    )[0];
    if (!target) {
      this.dropHint = null;
      return;
    }
    const task = this.tasks.find((item) => item.id === target.dataset['rowId']);
    const rect = target.getBoundingClientRect();
    const after = point.y > rect.top + rect.height / 2;
    let parentId = task.parentId;
    let beforeId = after
      ? this.tasksService.siblings(task).filter((item) => !this.draggingIds.has(item.id))[
          this.tasksService
            .siblings(task)
            .filter((item) => !this.draggingIds.has(item.id))
            .findIndex((item) => item.id === task.id) + 1
        ]?.id
      : task.id;
    let mode: 'before' | 'after' | 'inside' = after ? 'after' : 'before';
    let text = `Move ${after ? 'after' : 'before'} ${task.content}`;
    if (source.kind !== 'section' && (task.kind === 'section' || point.x > rect.left + 44)) {
      if (task.isDone) {
        this.dropHint = null;
        return;
      }
      parentId = task.id;
      beforeId =
        task.kind === 'section'
          ? this.tasks.find((item) => item.parentId === task.id && !this.draggingIds.has(item.id))
              ?.id
          : undefined;
      mode = 'inside';
      text =
        task.kind === 'section' ? `Move to ${task.content}` : `Make subtask of ${task.content}`;
    }
    if (this.draggingIds.has(parentId)) {
      this.dropHint = null;
      return;
    }
    this.dropHint = { parentId, beforeId, targetId: task.id, mode, text };
  }
  endDrag() {
    // CDK emits ended before dropped. Give the drop handler time to capture
    // its projection before clearing cancelled or outside-container drags.
    queueMicrotask(() => {
      if (this.draggedId && !this.busy) this.finishDrag();
    });
  }
  sectionCount(id: string) {
    return this.tasksService
      .descendants(id)
      .filter((task) => task.kind !== 'section' && !task.isDone).length;
  }
  finishDrag() {
    this.draggedId = null;
    this.draggingIds.clear();
    this.dropHint = null;
    this.tasks = this.tasksService.tasks;
    this.numTasks = this.tasks.filter((task) => task.kind !== 'section' && !task.isDone).length;
    this.rebuild();
  }
  async drop(event: CdkDragDrop<unknown>) {
    const hint = this.dropHint;
    if (!this.manualOrder || !hint || this.busy || !event.isPointerOverContainer) {
      this.finishDrag();
      return;
    }
    this.busy = true;
    try {
      await this.tasksService.moveBefore(event.item.data, hint.parentId, hint.beforeId);
      this.expanded.add(hint.parentId);
      this.collapsedSections.delete(hint.parentId);
      this.saveView();
    } catch {
      this.error = 'Could not move task. Check your permissions and retry.';
    } finally {
      this.busy = false;
      this.finishDrag();
    }
  }
  async keyboardMove(event: KeyboardEvent, task: Tasks) {
    if (!this.manualOrder || !event.altKey || this.busy) return;
    const direction = (
      { ArrowUp: 'up', ArrowDown: 'down', ArrowRight: 'indent', ArrowLeft: 'outdent' } as const
    )[event.key];
    if (!direction) return;
    event.preventDefault();
    event.stopPropagation();
    this.busy = true;
    try {
      await this.tasksService.moveTask(task, direction);
      this.tasksService.tasks
        .filter((item) => item.kind === 'section')
        .forEach((item) => this.collapsedSections.delete(item.id));
      this.rebuild();
    } catch {
      this.error = 'Could not move task. Please retry.';
    } finally {
      this.busy = false;
    }
  }
  async saveSection() {
    const content = this.sectionDraft.trim();
    if (!content || this.busy) return;
    this.busy = true;
    try {
      await this.tasksService.addTask({
        content,
        parentId: this.bookId,
        kind: 'section',
        snippetType: 'task',
        isDone: false,
        isPrivate: this.logbookInfo.logbookInfo.isPrivate,
      });
      this.sectionDraft = '';
      this.showSectionInput = false;
    } catch {
      this.error = 'Could not add section. Your draft is kept.';
    } finally {
      this.busy = false;
    }
  }
  editSection(section: Tasks) {
    this.allowed.snippet = section;
    if (!this.allowed.canUpdate(false)) return;
    this.editingSection = section.id;
    this.sectionText = section.content;
  }
  async renameSection(section: Tasks) {
    const content = this.sectionText.trim();
    if (!content || this.busy) return;
    this.busy = true;
    try {
      await this.tasksService.updateTask({ content }, section.id);
      this.editingSection = null;
    } catch {
      this.error = 'Could not rename section.';
    } finally {
      this.busy = false;
    }
  }
  createDraft = async (draft: TaskDraft) => {
    const parent = this.tasks.find((task) => task.id === draft.parentId);
    await this.tasksService.addTask({
      ...draft,
      snippetType: 'task',
      isDone: false,
      isPrivate: parent?.isPrivate ?? this.logbookInfo.logbookInfo.isPrivate,
    });
    if (parent) {
      this.expanded.add(parent.id);
      this.collapsedSections.delete(parent.id);
      this.saveView();
      this.rebuild();
    }
  };
  setFilter(filter: TaskFilter) {
    this.filter = filter;
    this.filteredCollapsed.clear();
    this.saveView();
    this.rebuild();
  }

  toggleExpanded(id: string) {
    const index = this.rows.findIndex((row) => row.task.id === id);
    const visible = index >= 0 && this.rows[index + 1]?.depth > this.rows[index].depth;
    if (visible) {
      this.expanded.delete(id);
      this.filteredCollapsed.add(id);
    } else {
      this.expanded.add(id);
      this.filteredCollapsed.delete(id);
    }
    this.saveView();
    this.rebuild();
  }

  expand(id: string) {
    this.expanded.add(id);
    this.filteredCollapsed.delete(id);
    this.saveView();
    this.rebuild();
  }

  private get storageKey() {
    return `scilog.tasks.${this.logbookId}.${this.configIndex}`;
  }

  private saveView() {
    try {
      localStorage.setItem(
        this.storageKey,
        JSON.stringify({
          expanded: [...this.expanded],
          collapsedSections: [...this.collapsedSections],
          showCompleted: this.filter === 'all',
          display: this.display,
        }),
      );
    } catch {
      /* Storage may be disabled; the widget still works for this visit. */
    }
  }

  private restoreView() {
    this.expanded = new Set();
    this.collapsedSections = new Set();
    this.filteredCollapsed.clear();
    this.filter = 'open';
    this.display = defaultTaskDisplay();
    try {
      const saved = JSON.parse(localStorage.getItem(this.storageKey) ?? '{}');
      if (Array.isArray(saved.expanded))
        this.expanded = new Set(saved.expanded.filter((id: unknown) => typeof id === 'string'));
      if (Array.isArray(saved.collapsedSections))
        this.collapsedSections = new Set(
          saved.collapsedSections.filter((id: unknown) => typeof id === 'string'),
        );
      if (saved.showCompleted === true) this.filter = 'all';
      this.display = restoreTaskDisplay(saved.display);
    } catch {
      /* Ignore invalid or unavailable local preferences. */
    }
  }

  openDetails(id: string) {
    this.dialog.open(TaskDetailsDialogComponent, {
      data: { id },
      width: '620px',
      maxWidth: '95vw',
    });
  }

  beginAddTask(parentId = this.bookId) {
    this.composerParent = parentId;
  }

  cancelAddTask() {
    if (this.busy) return;
    this.composerParent = null;
    this.entryState = undefined;
    this.error = '';
  }

  canDeleteSection(section: Tasks) {
    this.allowed.snippet = section;
    return this.allowed.canDelete(false);
  }
  deleteSection(section: Tasks) {
    const row = this.rows.find((item) => item.task.id === section.id);
    if (row) void this.deleteTask(row);
  }
  async deleteTask(row: TaskRow) {
    if (this.busy) return;
    this.busy = true;
    try {
      const confirmed = await firstValueFrom(
        this.dialog
          .open(TaskDeleteDialogComponent, {
            data: {
              content: row.task.content,
              count: row.descendantCount,
              ...(row.task.kind === 'section' ? { section: true } : {}),
            },
            width: '420px',
          })
          .afterClosed(),
      );
      if (confirmed) {
        await this.tasksService.deleteTask(row.task.id);
        this.expanded.delete(row.task.id);
      }
    } catch {
      this.error = 'Could not delete task. Check your permissions and retry.';
    } finally {
      this.busy = false;
    }
  }

  retry() {
    if (this.logbookId) void this.tasksService.getTasks(this.logbookId);
  }

  ngOnDestroy() {
    if (this.viewClock) clearInterval(this.viewClock);
    this.subscriptions.forEach((sub) => sub.unsubscribe());
    this.notificationSubscription?.unsubscribe();
  }
}

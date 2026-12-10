import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Subscription } from 'rxjs';
import { Tasks, TaskCompletionChange, TaskMove } from '@model/tasks';
import { ChangeStreamNotification } from './changestreamnotification.model';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { TaskDataService } from '@shared/remote-data.service';

@Injectable({ providedIn: 'root' })
export class TasksService implements OnDestroy {
  tasks: Tasks[] = [];
  private readonly tasksSource = new BehaviorSubject<Tasks[]>([]);
  readonly currentTasks = this.tasksSource.asObservable();
  private readonly errorSource = new BehaviorSubject<string>('');
  readonly errors = this.errorSource.asObservable();
  private subscription: Subscription;
  private logbookId: string;
  private loadSequence = 0;

  constructor(
    private dataService: TaskDataService,
    private logbookInfo: LogbookInfoService,
  ) {
    this.subscription = this.logbookInfo.currentLogbookInfo.subscribe((book) => {
      if (book?.id === this.logbookId) return;
      this.logbookId = book?.id;
      this.publish([]);
      if (this.logbookId) void this.getTasks(this.logbookId);
      else ++this.loadSequence;
    });
  }

  private publish(tasks: Tasks[]) {
    this.tasks = [...tasks].sort(
      (a, b) => (a.defaultOrder ?? 0) - (b.defaultOrder ?? 0) || a.id.localeCompare(b.id),
    );
    this.tasksSource.next(this.tasks);
  }

  async getTasks(id: string) {
    const sequence = ++this.loadSequence;
    try {
      const tasks = await this.dataService.getTasksData(id);
      if (sequence !== this.loadSequence || id !== this.logbookId) return;
      this.errorSource.next('');
      this.publish(tasks);
    } catch {
      if (sequence === this.loadSequence)
        this.errorSource.next('Could not load tasks. Please retry.');
    }
  }

  async addTask(task: Tasks) {
    await this.dataService.addTask(task);
    if (this.logbookId) await this.getTasks(this.logbookId);
  }

  async deleteTask(id: string) {
    await this.dataService.deleteTask(id);
    if (this.logbookId) await this.getTasks(this.logbookId);
  }

  async updateTask(payload: Object, id: string) {
    await this.dataService.patchTask(payload, id);
    if (this.logbookId) await this.getTasks(this.logbookId);
  }

  async setCompletion(id: string, isDone: boolean, confirmed = false) {
    const changes = await this.dataService.setCompletion(id, isDone, confirmed);
    if (this.logbookId) await this.getTasks(this.logbookId);
    return changes;
  }

  async undoCompletion(changes: TaskCompletionChange[]) {
    await this.dataService.undoCompletion(changes);
    if (this.logbookId) await this.getTasks(this.logbookId);
  }

  descendants(id: string): Tasks[] {
    const found: Tasks[] = [];
    const seen = new Set([id]);
    let parents = new Set([id]);
    while (parents.size) {
      const next = this.tasks.filter((task) => parents.has(task.parentId) && !seen.has(task.id));
      next.forEach((task) => seen.add(task.id));
      found.push(...next);
      parents = new Set(next.map((task) => task.id));
    }
    return found;
  }

  siblings(task: Tasks): Tasks[] {
    return this.tasks
      .filter(
        (item) =>
          item.parentId === task.parentId &&
          (item.kind === 'section') === (task.kind === 'section'),
      )
      .sort((a, b) => (a.defaultOrder ?? 0) - (b.defaultOrder ?? 0) || a.id.localeCompare(b.id));
  }

  canMove(task: Tasks, direction: TaskMove): boolean {
    const siblings = this.siblings(task);
    const index = siblings.findIndex((item) => item.id === task.id);
    if (direction === 'outdent') return this.tasks.some((item) => item.id === task.parentId);
    if (task.kind === 'section' && direction === 'indent') return false;
    if (direction === 'down') return index >= 0 && index < siblings.length - 1;
    return index > 0 && (direction !== 'indent' || !siblings[index - 1].isDone);
  }

  async moveTask(task: Tasks, direction: TaskMove) {
    if (!this.canMove(task, direction)) return;
    const siblings = this.siblings(task);
    const index = siblings.findIndex((item) => item.id === task.id);
    if (direction === 'indent') {
      const parent = siblings[index - 1];
      await this.moveBefore(task, parent.id);
    } else if (direction === 'outdent') {
      const parent = this.tasks.find((item) => item.id === task.parentId);
      const parents = this.siblings(parent);
      await this.moveBefore(task, parent.parentId, parents[parents.indexOf(parent) + 1]?.id);
    } else {
      const before = direction === 'up' ? siblings[index - 1] : siblings[index + 2];
      await this.moveBefore(task, task.parentId, before?.id);
    }
  }

  async moveBefore(task: Tasks, parentId: string, beforeId?: string) {
    if (task.id === beforeId) return;
    const siblings = this.tasks
      .filter((item) => item.parentId === parentId && item.id !== task.id)
      .sort((a, b) => (a.defaultOrder ?? 0) - (b.defaultOrder ?? 0) || a.id.localeCompare(b.id));
    const index = beforeId ? siblings.findIndex((item) => item.id === beforeId) : siblings.length;
    if (index < 0) return;
    const previous = siblings[index - 1]?.defaultOrder;
    const next = siblings[index]?.defaultOrder;
    const order =
      previous == null
        ? (next ?? Date.now() * 1000) - 1000
        : next == null
          ? previous + 1000
          : previous + (next - previous) / 2;
    // Renormalise equal or exhausted ranks before choosing a new position.
    if (next != null && previous != null && (order <= previous || order >= next)) {
      for (const [i, sibling] of siblings.entries())
        await this.dataService.patchTask({ defaultOrder: (i + 1) * 1000 }, sibling.id);
      await this.dataService.patchTask({ parentId, defaultOrder: index * 1000 + 500 }, task.id);
      if (this.logbookId) await this.getTasks(this.logbookId);
    } else {
      await this.updateTask({ parentId, defaultOrder: order }, task.id);
    }
  }

  get numTasks() {
    return this.tasks.filter((task) => task.kind !== 'section' && !task.isDone).length;
  }

  taskChange(data: ChangeStreamNotification) {
    if (!data.id || !this.logbookId) return;
    // Logbook-scoped notifications include descendants. Reload the tree so
    // out-of-order inserts, reparenting and permission changes stay consistent.
    if (data.content?.snippetType === 'task' || this.tasks.some((task) => task.id === data.id)) {
      void this.getTasks(this.logbookId);
    }
  }

  ngOnDestroy() {
    ++this.loadSequence;
    this.subscription.unsubscribe();
    this.tasksSource.complete();
    this.errorSource.complete();
  }
}

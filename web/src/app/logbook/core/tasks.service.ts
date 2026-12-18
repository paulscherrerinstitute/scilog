import { Injectable, inject, computed, linkedSignal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { Tasks, TaskMove } from '@model/tasks';
import { withLiveUpdates } from './live-resource';
import { Subject, catchError, distinctUntilChanged, finalize, map, of, scan } from 'rxjs';
import { compareTaskOrder, indexTasks, taskDescendants } from './task-index';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { TaskDataService } from '@shared/remote-data.service';

interface TaskSnapshot {
  rows: Tasks[];
  error?: unknown;
}

@Injectable({ providedIn: 'root' })
export class TasksService {
  private readonly dataService = inject(TaskDataService);

  // Keep separate visits to the same book distinct, even within a single render.
  private readonly visit = toSignal(
    inject(LogbookInfoService).currentLogbookInfo.pipe(
      map((book) => book?.id),
      distinctUntilChanged(),
      map((id) => (id ? { id } : undefined)),
    ),
  );

  private readonly refresh = new Subject<string>();
  private readonly waiters: (() => void)[] = [];

  private readonly snapshots = withLiveUpdates<Partial<TaskSnapshot>>({
    filter: { snippetType: ['task'] },
    refresh: this.refresh,
    keepHttpOnSocketError: true,
    defaultValue: { rows: [] },
    load: (id) => {
      // Only settle writes that finished before this traversal started.
      const waiting = this.waiters.splice(0);
      return this.dataService.getTaskTree$(id).pipe(
        map((rows) => ({ rows: [...rows].sort(compareTaskOrder) })),
        catchError((error) => of({ error })),
        finalize(() => waiting.forEach((done) => done())),
      );
    },
  });

  private readonly remote = rxResource({
    params: this.visit,
    stream: ({ params }) =>
      this.snapshots({ params: params.id }).pipe(
        catchError((error) => of({ error })),
        // Retain the last good snapshot only within this visit.
        scan(
          (previous: TaskSnapshot, next: Partial<TaskSnapshot>): TaskSnapshot => ({
            rows: next.rows ?? previous.rows,
            error: next.error,
          }),
          { rows: [] },
        ),
        finalize(() => this.waiters.splice(0).forEach((done) => done())),
      ),
  });

  readonly error = computed(() => this.remote.error() ?? this.remote.value()?.error);
  readonly loading = this.remote.isLoading;
  readonly bookId = computed(() => this.visit()?.id);
  readonly tasks = computed(() => this.remote.value()?.rows ?? []);
  readonly loadError = linkedSignal<string>(() =>
    this.remote.value()?.error ? 'Could not load tasks. Please retry.' : '',
  );
  readonly hierarchy = computed(() => indexTasks(this.tasks()));
  readonly sections = computed(() => this.tasks().filter((task) => task.kind === 'section'));
  readonly tags = computed(() => [...new Set(this.tasks().flatMap((task) => task.tags ?? []))]);
  readonly sortedTags = computed(() => [...this.tags()].sort());

  readonly numTasks = computed(
    () => this.tasks().filter((task) => task.kind !== 'section' && !task.isDone).length,
  );

  getTasks(id: string): Promise<void> {
    if (!id || id !== this.visit()?.id) return Promise.resolve();
    if (!this.refresh.observed) {
      this.remote.reload();
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.waiters.push(resolve);
      this.refresh.next(id);
    });
  }

  async addTask(task: Tasks) {
    const visit = this.visit();
    const saved: Tasks = await this.dataService.addTask(task);
    if (visit && visit === this.visit()) await this.getTasks(visit.id);
    return saved;
  }

  async deleteTask(id: string) {
    const visit = this.visit();
    await this.dataService.deleteTask(id);
    if (visit && visit === this.visit()) await this.getTasks(visit.id);
  }

  private async change(write: (visit: { id: string }) => Promise<void>) {
    const visit = this.visit();
    if (!visit) return;
    try {
      await write(visit);
    } finally {
      if (visit === this.visit()) await this.getTasks(visit.id);
    }
  }

  updateTask(patch: Partial<Tasks>, id: string) {
    return this.change(() => this.dataService.patchTask(patch, id));
  }

  setCompletion(id: string, isDone: boolean, confirmed = false) {
    return this.change(() => this.dataService.setCompletion(id, isDone, confirmed));
  }

  descendants(id: string): Tasks[] {
    return taskDescendants(this.hierarchy(), id);
  }

  siblings(task: Tasks): Tasks[] {
    return (this.hierarchy().children.get(task.parentId) ?? []).filter(
      (item) => (item.kind === 'section') === (task.kind === 'section'),
    );
  }

  canMove(task: Tasks, direction: TaskMove): boolean {
    if (direction === 'outdent') return this.hierarchy().byId.has(task.parentId);
    const siblings = this.siblings(task);
    const index = siblings.findIndex((item) => item.id === task.id);
    if (task.kind === 'section' && direction === 'indent') return false;
    if (direction === 'down') return index >= 0 && index < siblings.length - 1;
    return index > 0 && (direction !== 'indent' || !siblings[index - 1].isDone);
  }

  async moveTask(task: Tasks, direction: TaskMove, visible: ReadonlySet<string>) {
    if (!this.canMove(task, direction)) return;
    const siblings = this.siblings(task);
    const index = siblings.findIndex((item) => item.id === task.id);
    if (direction === 'indent') {
      const parent = siblings[index - 1];
      await this.moveBefore(task, parent.id);
    } else if (direction === 'outdent') {
      const parent = this.hierarchy().byId.get(task.parentId);
      const parents = this.siblings(parent);
      await this.moveBefore(task, parent.parentId, parents[parents.indexOf(parent) + 1]?.id);
    } else {
      // Step over hidden siblings, then insert directly beside the visible target.
      const step = direction === 'up' ? -1 : 1;
      let target = index + step;
      while (siblings[target] && !visible.has(siblings[target].id)) target += step;
      if (!siblings[target]) return;
      const before = direction === 'up' ? siblings[target] : siblings[target + 1];
      await this.moveBefore(task, task.parentId, before?.id);
    }
  }

  async moveBefore(task: Tasks, parentId: string, beforeId?: string) {
    if (task.id === beforeId) return;
    const siblings = (this.hierarchy().children.get(parentId) ?? []).filter(
      (item) => item.id !== task.id,
    );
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
      await this.change(async (visit) => {
        for (const [i, sibling] of siblings.entries()) {
          if (visit !== this.visit()) return;
          await this.dataService.patchTask({ defaultOrder: (i + 1) * 1000 }, sibling.id);
        }
        if (visit === this.visit())
          await this.dataService.patchTask({ parentId, defaultOrder: index * 1000 + 500 }, task.id);
      });
    } else {
      await this.updateTask({ parentId, defaultOrder: order }, task.id);
    }
  }
}

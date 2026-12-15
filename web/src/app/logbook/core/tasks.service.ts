import { computed, inject, Injectable, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, map, Observable, of, scan, Subject, tap } from 'rxjs';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { TaskDataService } from '@shared/remote-data.service';
import { AuthSessionService } from '../../core/auth-services/auth-session.service';
import { Persisted, withPersistence } from '../../core/latest-state';
import { withLiveUpdates } from './live-resource';
import { Tasks } from '@model/tasks';

type Completion = Persisted<Tasks, boolean> & { book: string };

@Injectable({ providedIn: 'root' })
export class TasksService {
  private readonly data = inject(TaskDataService);
  private readonly book = inject(LogbookInfoService);
  private readonly edits = signal(new Map<string, Completion>());
  private session = 0;
  private readonly deletions = signal(new Map<string, 'pending' | 'failed' | { book: string }>());
  private readonly refresh = new Subject<string>();
  private readonly snapshots = withLiveUpdates<{ rows?: Tasks[]; error?: unknown }>({
    load: (id) =>
      this.load(id).pipe(
        map((rows) => ({ rows })),
        catchError((error) => of({ error })),
      ),
    filter: { snippetType: ['task'] },
    refresh: this.refresh,
    defaultValue: { rows: [] },
  });
  private readonly remote = rxResource({
    params: () => this.book.logbookInfo?.id || undefined,
    // Keep the last successful read only within this logbook subscription.
    stream: (request) =>
      this.snapshots(request).pipe(
        scan((previous, next) => (next.rows ? next : { ...next, rows: previous.rows })),
      ),
  });

  readonly error = computed(() => this.remote.error() ?? this.remote.value()?.error);
  readonly loading = this.remote.isLoading;
  private readonly rows = computed(() =>
    this.remote.hasValue() ? (this.remote.value().rows ?? []) : [],
  );
  private readonly byId = computed(() => new Map(this.rows().map((task) => [task.id, task])));
  readonly tasks = computed(() =>
    this.rows().map((task) => this.currentEdit(task.id)?.value() ?? task),
  );
  readonly numTasks = computed(() => this.tasks().filter((task) => !task.isDone).length);

  constructor() {
    inject(AuthSessionService)
      .changes.pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.session++;
        this.edits.set(new Map());
        this.deletions.set(new Map());
      });
  }

  private currentEdit(id: string): Completion | undefined {
    const edit = this.edits().get(id);
    return edit?.book === this.book.logbookInfo?.id ? edit : undefined;
  }

  // A completion promise identifies one drain of the queue. Never retire edits made
  // during this read. Disappearance from the complete snapshot cancels pending retries.
  private load(book: string): Observable<Tasks[]> {
    const settled = new Map(
      [...this.edits()]
        .filter(([, edit]) => edit.book === book && !edit.writer.dirty())
        .map(([id, edit]) => [id, edit.writer.whenIdle()]),
    );
    const confirmed = [...this.deletions()].filter(
      ([, state]) => typeof state === 'object' && state.book === book,
    );
    return this.data.getTasks$(book).pipe(
      tap((rows) => {
        if (confirmed.length) {
          const deletions = new Map(this.deletions());
          for (const [id, state] of confirmed) {
            if (deletions.get(id) === state) deletions.delete(id);
          }
          this.deletions.set(deletions);
        }
        if (!this.edits().size) return;
        const present = new Set(rows.map((row) => row.id));
        const next = new Map(this.edits());
        for (const [id, edit] of next) {
          if (edit.book !== book) continue;
          if (!present.has(id) || settled.get(id) === edit.writer.whenIdle()) next.delete(id);
        }
        if (next.size !== this.edits().size) this.edits.set(next);
      }),
    );
  }

  private forget(id: string): void {
    const next = new Map(this.edits());
    next.delete(id);
    this.edits.set(next);
  }

  /** Persist the checked value independently for each task. */
  updateTask({ isDone }: Pick<Tasks, 'isDone'>, id: string): void {
    const book = this.book.logbookInfo?.id;
    if (!book || !this.byId().has(id) || this.deleting(id)) return;
    let edit = this.currentEdit(id);
    if (!edit) {
      const completion = withPersistence<Tasks, boolean>(() => this.byId().get(id), {
        apply: (task, checked) => ({ ...task, isDone: checked }),
        save: async (checked) => {
          if (this.edits().get(id) !== edit) return;
          await this.data.patchTask({ isDone: checked }, id);
        },
      });
      edit = { book, ...completion };
      this.edits.update((all) => new Map(all).set(id, edit));
    }
    const running = edit.writer.saving();
    edit.writer.save(isDone);
    if (!running)
      void edit.writer.whenIdle().then(() => {
        if (this.edits().get(id) !== edit || edit.writer.dirty()) return;
        if (this.book.logbookInfo?.id === book) this.refresh.next(book);
        else this.forget(id);
      });
  }

  /** Return the last unresolved completion error for this task. */
  writeError(id: string): unknown {
    return this.currentEdit(id)?.writer.error() ?? null;
  }

  /** Report pending completion writes for a task in the active book. */
  saving(id: string): boolean {
    return this.currentEdit(id)?.writer.saving() ?? false;
  }

  /** Retry the most recent failed completion in this logbook. */
  retryTask(id: string): void {
    const edit = this.currentEdit(id);
    if (edit?.writer.error() != null) this.updateTask({ isDone: edit.writer.snapshot() }, id);
  }

  /** Reconnect the active task list after a read error. */
  retry(): void {
    this.remote.reload();
  }

  /** Create one task and refresh its logbook even while live updates are offline. */
  async addTask(task: Tasks): Promise<void> {
    const session = this.session;
    await this.data.addTask(task);
    if (session === this.session) this.refresh.next(task.parentId);
  }

  /** Block conflicting writes in every widget showing this task. */
  deleting(id: string): boolean {
    const state = this.deletions().get(id);
    return state === 'pending' || typeof state === 'object';
  }

  /** A failed deletion can be retried with the same delete button. */
  deleteFailed(id: string): boolean {
    return this.deletions().get(id) === 'failed';
  }

  /** Keep the task visible until its deletion is confirmed. */
  async deleteTask(id: string): Promise<void> {
    const book = this.book.logbookInfo?.id;
    if (!book || !this.byId().has(id) || this.saving(id) || this.deleting(id)) return;
    const session = this.session;
    this.deletions.update((all) => new Map(all).set(id, 'pending'));
    try {
      await this.data.deleteTask(id);
    } catch {
      if (session === this.session) this.deletions.update((all) => new Map(all).set(id, 'failed'));
      return;
    }
    if (session !== this.session) return;
    // Keep the visible row disabled until a read started after DELETE settles.
    this.deletions.update((all) => new Map(all).set(id, { book }));
    if (this.edits().has(id)) this.forget(id);
    this.refresh.next(book);
  }
}

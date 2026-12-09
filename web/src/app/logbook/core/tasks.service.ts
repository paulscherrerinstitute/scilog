import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Subscription } from 'rxjs';
import { shareReplay } from 'rxjs/operators';
import { Logbooks } from '@model/logbooks';
import { Tasks } from '@model/tasks';
import { ChangeStreamNotification } from './changestreamnotification.model';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { TaskDataService } from '@shared/remote-data.service';

@Injectable({
  providedIn: 'root',
})
export class TasksService implements OnDestroy {
  tasks: Tasks[] = [];
  private allTasks = new Map<string, Tasks>();
  private taskRevisions = new Map<string, number>();
  private activeLogbookId: string = null;
  private taskLoadVersion = 0;
  private loadingTasks = false;
  private pendingTaskChanges: ChangeStreamNotification[] = [];
  private tasksSource = new BehaviorSubject(this.tasks);
  public currentTasks = this.tasksSource.asObservable();
  subscriptions: Subscription[] = [];

  constructor(
    private dataService: TaskDataService,
    private logbookInfo: LogbookInfoService,
  ) {
    this.currentTasks.pipe(shareReplay());
    // get tasks from server

    this.subscriptions.push(
      this.logbookInfo.currentLogbookInfo.subscribe((data: Logbooks) => {
        if (data?.id) {
          this.getTasks(data.id).catch((error) => console.error('Failed to load tasks', error));
        } else {
          ++this.taskLoadVersion;
          this.activeLogbookId = null;
          this.loadingTasks = false;
          this.pendingTaskChanges = [];
          this.allTasks.clear();
          this.taskRevisions.clear();
          this.tasks = [];
          this.tasksSource.next(this.tasks);
        }
      }),
    );
  }

  async getTasks(id: string): Promise<void> {
    const version = ++this.taskLoadVersion;
    const previousLogbookId = this.activeLogbookId;
    this.activeLogbookId = id;
    this.loadingTasks = true;
    if (previousLogbookId !== id) {
      if (previousLogbookId !== null) this.pendingTaskChanges = [];
      this.allTasks.clear();
      this.taskRevisions.clear();
      this.tasks = [];
      this.tasksSource.next(this.tasks);
    }

    const loaded = new Map<string, Tasks>();
    const visited = new Set<string>([id]);
    let parentIds = [id];

    try {
      while (parentIds.length > 0) {
        const children = await this.dataService.getTasksData(parentIds);
        if (version !== this.taskLoadVersion) return;

        const nextParents: string[] = [];

        for (const task of children) {
          if (!task.id || visited.has(task.id)) continue;

          visited.add(task.id);
          loaded.set(task.id, task);
          nextParents.push(task.id);
        }

        parentIds = nextParents;
      }

      this.allTasks = loaded;
    } finally {
      if (version === this.taskLoadVersion) {
        this.loadingTasks = false;
        const pending = this.pendingTaskChanges.splice(0);
        for (const change of pending) this.taskChange(change);
        this.tasks = [...this.allTasks.values()].filter(
          (task) => task.parentId === id && !task.deleted,
        );
        this.tasksSource.next(this.tasks);
      }
    }
  }
  async addTask(task: Tasks): Promise<void> {
    const version = this.taskLoadVersion;
    const created = await this.dataService.addTask(task);

    // A live insert/update may already describe a newer state than this response.
    if (created?.id && version === this.taskLoadVersion && !this.taskRevisions.has(created.id)) {
      this.taskChange({
        id: created.id,
        operationType: 'insert',
        content: created,
      });
    }
  }

  async deleteTask(id: string): Promise<void> {
    const children = await this.dataService.getTasksData(id);

    if (children.length > 0) {
      throw new Error('Delete the subtasks before deleting this task.');
    }

    await this.dataService.deleteTask(id);
    this.taskChange({ id, operationType: 'delete' });
  }

  async updateTask(payload: Object, id: string): Promise<void> {
    const task = this.allTasks.get(id);
    const revision = this.taskRevisions.get(id);
    const version = this.taskLoadVersion;
    await this.dataService.patchTask(payload, id);

    // HTTP acknowledgement must not overwrite a later WebSocket change or reload.
    if (
      version === this.taskLoadVersion &&
      this.allTasks.get(id) === task &&
      this.taskRevisions.get(id) === revision
    ) {
      this.taskChange({
        id,
        operationType: 'update',
        content: payload as ChangeStreamNotification,
      });
    }
  }

  get numTasks() {
    return this.tasks.filter((task) => {
      return !task.isDone;
    }).length;
  }

  taskChange(data: ChangeStreamNotification): void {
    if (!data?.id) return;
    this.taskRevisions.set(data.id, (this.taskRevisions.get(data.id) ?? 0) + 1);
    if (!this.activeLogbookId || this.loadingTasks) {
      this.pendingTaskChanges.push(data);
      return;
    }

    if (data.operationType === 'delete' || data.content?.deleted) {
      this.allTasks.delete(data.id);
    } else if (data.operationType === 'insert' && data.content?.snippetType === 'task') {
      this.allTasks.set(data.id, { ...data.content, id: data.id } as Tasks);
    } else if (data.operationType === 'update') {
      const task = this.allTasks.get(data.id);
      if (task) {
        Object.assign(task, data.content);
      }
    }

    const logbookId = this.activeLogbookId;
    this.tasks = [...this.allTasks.values()].filter(
      (task) => task.parentId === logbookId && !task.deleted,
    );
    this.tasksSource.next(this.tasks);
  }

  getTasksByParent(parentId: string): Promise<Tasks[]> {
    return Promise.resolve(
      [...this.allTasks.values()].filter((task) => task.parentId === parentId && !task.deleted),
    );
  }

  ngOnDestroy(): void {
    //Called once, before the instance is destroyed.
    //Add 'implements OnDestroy' to the class.
    this.subscriptions.forEach((sub) => {
      sub.unsubscribe();
    });
  }
}

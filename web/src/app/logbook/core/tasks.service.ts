import { DestroyRef, inject, Injectable, computed, effect, signal } from '@angular/core';
import { Tasks } from '@model/tasks';
import { ChangeStreamNotification } from './changestreamnotification.model';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { TaskDataService } from '@shared/remote-data.service';

@Injectable({
  providedIn: 'root',
})
export class TasksService {
  private readonly tasks = signal<Tasks[]>([]);
  private readonly loadFailed = signal(false);
  readonly loadError = this.loadFailed.asReadonly();
  readonly currentTasks = this.tasks.asReadonly();
  readonly numTasks = computed(() => this.tasks().filter((task) => !task.isDone).length);
  private readonly destroyRef = inject(DestroyRef);
  private currentLogbookId: string;
  private loadSequence = 0;
  private loadingLogbookId: string;
  private pendingEvents: ChangeStreamNotification[] | null = null;

  constructor(
    private dataService: TaskDataService,
    private logbookInfo: LogbookInfoService,
  ) {
    effect(() => {
      const id = this.logbookInfo.currentLogbookInfo()?.id;
      if (id === this.currentLogbookId) return;
      this.currentLogbookId = id;
      this.tasks.set([]);
      void this.getTasks(id);
    });
  }

  async getTasks(id: string, refresh = false) {
    if (id !== this.currentLogbookId || (!refresh && id && id === this.loadingLogbookId)) return;
    this.loadFailed.set(false);
    this.loadingLogbookId = id;
    const sequence = ++this.loadSequence;
    this.pendingEvents = id ? [] : null;
    if (!id) return;
    try {
      const tasks = await this.dataService.getTasksData(id);
      if (
        this.destroyRef.destroyed ||
        sequence !== this.loadSequence ||
        id !== this.logbookInfo.currentLogbookInfo()?.id
      )
        return;
      this.tasks.set(tasks);
    } catch (error) {
      if (
        !this.destroyRef.destroyed &&
        sequence === this.loadSequence &&
        id === this.logbookInfo.currentLogbookInfo()?.id
      ) {
        this.loadFailed.set(true);
        console.error('Could not load logbook tasks', error);
      }
    } finally {
      if (
        !this.destroyRef.destroyed &&
        sequence === this.loadSequence &&
        id === this.logbookInfo.currentLogbookInfo()?.id
      ) {
        this.loadingLogbookId = undefined;
        const events = this.pendingEvents ?? [];
        this.pendingEvents = null;
        for (const event of events) this.taskChange(event, id);
      }
    }
  }

  async addTask(task: Tasks) {
    console.log(task);
    await this.dataService.addTask(task);
  }

  async deleteTask(id: string) {
    await this.dataService.deleteTask(id);
  }

  async updateTask(payload: Object, id: string) {
    await this.dataService.patchTask(payload, id);
  }

  taskChange(data: ChangeStreamNotification, logbookId: string) {
    if (
      !data.id ||
      logbookId !== this.logbookInfo.currentLogbookInfo()?.id ||
      logbookId !== this.currentLogbookId
    )
      return;
    if (this.pendingEvents) {
      this.pendingEvents.push(data);
      return;
    }
    const tasks = this.tasks();
    const current = tasks.find((task) => task.id === data.id);
    if (data.operationType === 'insert' && data.content?.snippetType === 'task') {
      if (data.content.parentId !== this.currentLogbookId || current) return;
      this.tasks.set([...tasks, data.content]);
    } else if (
      current &&
      data.operationType === 'update' &&
      data.content &&
      !data.content.deleted
    ) {
      this.tasks.set(tasks.map((task) => (task === current ? { ...task, ...data.content } : task)));
    } else if (current && (data.operationType === 'delete' || data.content?.deleted)) {
      this.tasks.set(tasks.filter((task) => task !== current));
    }
  }
}

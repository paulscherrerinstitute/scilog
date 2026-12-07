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
  private tasksSource = new BehaviorSubject(this.tasks);
  public currentTasks = this.tasksSource.asObservable();
  subscriptions: Subscription[] = [];
  private changeCount = 0;
  private listedAt = 0;
  private toldAt = new Map<string, number>();
  private patching = new Map<string, { open: number; best?: { at: number; payload: Object } }>();

  constructor(
    private dataService: TaskDataService,
    private logbookInfo: LogbookInfoService,
  ) {
    this.currentTasks.pipe(shareReplay());
    // get tasks from server

    this.subscriptions.push(
      this.logbookInfo.currentLogbookInfo.subscribe((data: Logbooks) => {
        if (data != null) {
          this.getTasks(data.id);
        }
      }),
    );
  }

  async getTasks(id: string) {
    this.tasks = await this.dataService.getTasksData(id);
    this.listedAt = ++this.changeCount;
    this.tasksSource.next(this.tasks);
  }

  async addTask(task: Tasks) {
    console.log(task);
    await this.dataService.addTask(task);
  }

  async deleteTask(id: string) {
    await this.dataService.deleteTask(id);
    const index = this.tasks?.findIndex((task) => task.id === id) ?? -1;
    if (index >= 0) {
      this.tasks.splice(index, 1);
      this.tasksSource.next(this.tasks);
    }
  }

  async updateTask(payload: Object, id: string) {
    const at = ++this.changeCount;
    const patch = this.patching.get(id) ?? { open: 0 };
    this.patching.set(id, patch);
    patch.open++;
    try {
      await this.dataService.patchTask(payload, id);
      if (!patch.best || patch.best.at < at) patch.best = { at, payload };
    } finally {
      if (--patch.open === 0) {
        this.patching.delete(id);
        this.applyPatch(id, patch.best);
      }
    }
  }

  private applyPatch(id: string, best?: { at: number; payload: Object }) {
    if (!best || best.at < this.listedAt || best.at < (this.toldAt.get(id) ?? 0)) return;
    const task = this.tasks?.find((item) => item.id === id);
    if (!task) return;
    Object.assign(task, best.payload);
    this.tasksSource.next(this.tasks);
  }

  private told(id: string) {
    this.toldAt.set(id, ++this.changeCount);
  }

  get numTasks() {
    return this.tasks.filter((task) => {
      return !task.isDone;
    }).length;
  }

  taskChange(data: ChangeStreamNotification) {
    // console.log(data)
    if (!data.id) {
      return;
    }
    this.told(data.id);
    switch (data.operationType) {
      case 'replace': {
        const index = this.tasks.findIndex((task) => task.id === data.id);
        const replacement = data.content;
        const isTask = replacement.snippetType === 'task' && !replacement.deleted;
        if (index >= 0) {
          if (isTask) this.tasks[index] = replacement;
          else this.tasks.splice(index, 1);
        } else if (isTask) {
          this.tasks.push(replacement);
        }
        this.tasksSource.next(this.tasks);
        break;
      }
      case 'insert':
        if (data.content.snippetType == 'task') {
          this.tasks.push(data.content);
          this.tasksSource.next(this.tasks);
        }
        break;
      case 'update':
        let updateIndex: number = -1;
        for (let taskIndex = 0; taskIndex < this.tasks.length; taskIndex++) {
          if (data.id == this.tasks[taskIndex].id) {
            updateIndex = taskIndex;
            break;
          }
        }
        if (updateIndex >= 0) {
          if (data.content.deleted) {
            this.tasks.splice(updateIndex, 1);
          } else {
            let updateEntry = this.tasks[updateIndex];
            for (const key in data.content) {
              updateEntry[key] = data.content[key];
            }
            this.tasks[updateIndex] = updateEntry;
          }
          console.log(data);
          console.log(updateIndex);
          this.tasksSource.next(this.tasks);
        }
        break;
      default:
        break;
    }
  }

  ngOnDestroy(): void {
    //Called once, before the instance is destroyed.
    //Add 'implements OnDestroy' to the class.
    this.subscriptions.forEach((sub) => {
      sub.unsubscribe();
    });
  }
}

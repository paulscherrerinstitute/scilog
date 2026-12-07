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
    this.tasksSource.next(this.tasks);
  }

  async addTask(task: Tasks) {
    console.log(task);
    await this.dataService.addTask(task);
  }

  async deleteTask(id: string) {
    await this.dataService.deleteTask(id);
    // The server has taken it, so the list shows it now. The change notification reaches the members
    // of the logbook's groups only; `taskChange` skips it when the task is no longer in the list.
    const index = this.tasks?.findIndex((task) => task.id === id) ?? -1;
    if (index >= 0) {
      this.tasks.splice(index, 1);
      this.tasksSource.next(this.tasks);
    }
  }

  async updateTask(payload: Object, id: string) {
    await this.dataService.patchTask(payload, id);
    // Shown without waiting for the notification, as for a deletion. `taskChange` sets the same
    // fields again when it arrives, so of two quick changes the first can show again for a moment.
    const task = this.tasks?.find((item) => item.id === id);
    if (task) {
      Object.assign(task, payload);
      this.tasksSource.next(this.tasks);
    }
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
    switch (data.operationType) {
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

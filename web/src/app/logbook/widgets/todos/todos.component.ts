import { Component, Input, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { Tasks } from '@model/tasks';
import { TasksService } from '@shared/tasks.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ChangeStreamService } from '@shared/change-stream.service';
import { catchError, EMPTY, Subscription } from 'rxjs';
import { ViewsService } from '@shared/views.service';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { FormsModule } from '@angular/forms';
import { TaskComponent } from '../../core/task/task.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-todos',
  templateUrl: './todos.component.html',
  styleUrls: ['./todos.component.scss'],
  imports: [MatButton, MatIcon, FormsModule, TaskComponent],
})
export class TodosComponent implements OnInit, OnDestroy {
  @Input()
  configIndex: number;

  tasks: Tasks[] = [];
  newTask = '';
  numTasks: number = 0;
  subscriptions: Subscription[] = [];

  notificationSubscription: any = null;

  constructor(
    private tasksService: TasksService,
    private logbookInfo: LogbookInfoService,
    private notificationService: ChangeStreamService,
    private views: ViewsService,
  ) {}

  ngOnInit(): void {
    // get TODOs from server
    this.subscriptions.push(
      this.tasksService.currentTasks.subscribe((tasks) => {
        this.tasks = tasks;
        this.numTasks = this.tasksService.numTasks;
      }),
    );

    this.subscriptions.push(
      this.views.currentWidgetConfigs.subscribe((config) => {
        if (!config?.[this.configIndex]?.config) {
          this.notificationSubscription?.unsubscribe();
          this.notificationSubscription = null;
          return;
        }
        if (this.notificationSubscription == null) {
          let configTasks = config[this.configIndex].config;
          configTasks.filter.snippetType = ['task'];

          this.notificationSubscription = this.notificationService
            .getNotification(this.logbookInfo.logbookInfo.id, configTasks)
            .pipe(
              catchError((error) => {
                console.error('Task notification stream failed', error);
                return EMPTY;
              }),
            )
            .subscribe((data) => {
              this.tasksService.taskChange(data);
            });
        }
      }),
    );
  }

  addTasks() {
    let newTask: Tasks = {
      ownerGroup: this.logbookInfo.logbookInfo.ownerGroup,
      accessGroups: this.logbookInfo.logbookInfo.accessGroups,
      isPrivate: this.logbookInfo.logbookInfo.isPrivate,
      parentId: this.logbookInfo.logbookInfo.id,
      snippetType: 'task',
      content: this.newTask,
      isDone: false,
    };
    this.tasksService.addTask(newTask);
    this.newTask = '';
  }

  ngOnDestroy(): void {
    //Called once, before the instance is destroyed.
    //Add 'implements OnDestroy' to the class.
    this.subscriptions.forEach((sub) => {
      sub.unsubscribe();
    });
    if (this.notificationSubscription != null) {
      this.notificationSubscription.unsubscribe();
    }
  }
}

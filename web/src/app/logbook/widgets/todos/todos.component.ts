import { Component, Input, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { Tasks } from '@model/tasks';
import { TasksService } from '@shared/tasks.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ChangeStreamService } from '@shared/change-stream.service';
import { combineLatest, EMPTY, Subscription } from 'rxjs';
import { switchMap } from 'rxjs/operators';
import { ViewsService } from '@shared/views.service';
import { MatFormField } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { FormsModule } from '@angular/forms';
import { TaskComponent } from '../../core/task/task.component';
import { MatCardModule } from '@angular/material/card';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-todos',
  templateUrl: './todos.component.html',
  styleUrls: ['./todos.component.scss'],
  imports: [MatFormField, MatInput, FormsModule, TaskComponent, MatCardModule],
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

    this.notificationSubscription = combineLatest([
      this.views.currentWidgetConfigs,
      this.logbookInfo.currentLogbookInfo,
    ])
      .pipe(
        switchMap(([configs, logbook]) => {
          const widgetConfig = configs?.[this.configIndex]?.config;
          if (!logbook?.id || !widgetConfig) return EMPTY;

          const configTasks = {
            ...widgetConfig,
            filter: {
              ...widgetConfig.filter,
              snippetType: ['task'],
            },
          };

          return this.notificationService.getNotification(logbook.id, configTasks);
        }),
      )
      .subscribe((data) => {
        this.tasksService.taskChange(data);
      });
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
    this.subscriptions.forEach((sub) => {
      sub.unsubscribe();
    });
    if (this.notificationSubscription != null) {
      this.notificationSubscription.unsubscribe();
    }
  }
}

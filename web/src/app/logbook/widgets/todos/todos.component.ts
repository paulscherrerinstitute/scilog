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
import { LogbookItemDataService } from '@shared/remote-data.service';
import { IsAllowedService } from 'src/app/overview/is-allowed.service';
import { SnackbarService } from '@shared/snackbar.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-todos',
  templateUrl: './todos.component.html',
  styleUrls: ['./todos.component.scss'],
  imports: [MatFormField, MatInput, FormsModule, TaskComponent, MatCardModule],
  providers: [IsAllowedService],
})
export class TodosComponent implements OnInit, OnDestroy {
  @Input()
  configIndex: number;

  tasks: Tasks[] = [];
  newTask = '';
  numTasks: number = 0;
  subscriptions: Subscription[] = [];
  isPostingTasks = false;
  private widgetReadonly = true;
  notificationSubscription: any = null;

  constructor(
    private tasksService: TasksService,
    private logbookInfo: LogbookInfoService,
    private notificationService: ChangeStreamService,
    private logbookItemDataService: LogbookItemDataService,
    private views: ViewsService,
    private isActionAllowed: IsAllowedService,
    private snackbar: SnackbarService,
  ) {}

  async buildTaskTree(task: Tasks, level: number = 0): Promise<string> {
    const indent = '&nbsp;'.repeat(level * 4);
    const statusIcon = task.isDone ? '✅' : '⬜';
    const content = (task.content ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    let html = `${indent}${statusIcon} ${content}<br>`;
    const children = await this.tasksService.getTasksByParent(task.id);
    for (const child of children) {
      html += await this.buildTaskTree(child, level + 1);
    }
    return html;
  }

  get canPostTasks(): boolean {
    const logbook = this.logbookInfo.logbookInfo;
    if (!logbook?.id || this.widgetReadonly) return false;

    this.isActionAllowed.snippet = logbook;
    return this.isActionAllowed.canUpdate(false);
  }

  async exportTasksToLogbook(): Promise<void> {
    if (this.isPostingTasks || !this.canPostTasks || !this.tasks?.length) return;
    const logbook = this.logbookInfo.logbookInfo;
    this.isPostingTasks = true;

    try {
      let bulletHTML = '';
      for (const task of this.tasks) {
        bulletHTML += await this.buildTaskTree(task);
        bulletHTML += '<br>';
      }

      const notification = {
        ownerGroup: logbook.ownerGroup,
        accessGroups: logbook.accessGroups,
        isPrivate: logbook.isPrivate,
        snippetType: 'paragraph',
        parentId: logbook.id,
        linkType: 'paragraph',
        tags: [],
        id_session: localStorage.getItem('id_session'),
        textcontent: `
          <p><strong>Tasks</strong></p>
          <p>${bulletHTML}</p>
        `,
      };

      await this.logbookItemDataService.uploadParagraph(notification);
      this.snackbar.showSnackbarMessage('Tasks posted to logbook.', 'resolved');
    } catch {
      this.snackbar.showSnackbarMessage(
        'Could not post tasks to logbook. Please try again.',
        'warning',
      );
    } finally {
      this.isPostingTasks = false;
    }
  }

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
          this.widgetReadonly = !widgetConfig || !!widgetConfig.general?.readonly;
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

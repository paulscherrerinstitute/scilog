import { catchError, EMPTY } from 'rxjs';
import { Component, computed, effect, input, ChangeDetectionStrategy } from '@angular/core';
import { Tasks } from '@model/tasks';
import { TasksService } from '@shared/tasks.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ChangeStreamService } from '@shared/change-stream.service';
import { ViewsService } from '@shared/views.service';
import { MatFormField } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { FormsModule } from '@angular/forms';
import { TaskComponent } from '../../core/task/task.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-todos',
  templateUrl: './todos.component.html',
  styleUrls: ['./todos.component.scss'],
  imports: [MatFormField, MatInput, FormsModule, TaskComponent],
})
export class TodosComponent {
  readonly configIndex = input<number>();

  readonly tasks = this.tasksService.currentTasks;
  readonly numTasks = this.tasksService.numTasks;
  newTask = '';

  constructor(
    private tasksService: TasksService,
    private logbookInfo: LogbookInfoService,
    private notificationService: ChangeStreamService,
    private views: ViewsService,
  ) {
    const config = computed(() => this.views.widgets()?.[this.configIndex()]?.config);
    const logbookId = computed(() => this.logbookInfo.currentLogbookInfo()?.id);
    effect((onCleanup) => {
      const id = logbookId();
      const widgetConfig = config();
      if (!id || !widgetConfig) return;
      const subscription = this.notificationService
        .getNotification(
          id,
          {
            ...widgetConfig,
            filter: { ...widgetConfig.filter, snippetType: ['task'] },
          },
          { onReady: () => void this.tasksService.getTasks(id, true) },
        )
        .pipe(
          catchError((error) => {
            console.error('Task notification stream failed', error);
            return EMPTY;
          }),
        )
        .subscribe((event) => {
          this.tasksService.taskChange(event, id);
        });
      onCleanup(() => subscription.unsubscribe());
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
    console.log('adding new task');
    this.tasksService.addTask(newTask);
    this.newTask = '';
  }
}

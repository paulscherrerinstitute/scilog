import { Component, Input, OnChanges, ChangeDetectionStrategy } from '@angular/core';
import { Tasks } from '@model/tasks';
import { TasksService } from '@shared/tasks.service';
import { IsAllowedService } from 'src/app/overview/is-allowed.service';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-task',
  templateUrl: './task.component.html',
  styleUrls: ['./task.component.scss'],
  providers: [IsAllowedService],
  imports: [MatCheckbox, MatTooltip, MatIconButton, MatIcon],
})
export class TaskComponent implements OnChanges {
  @Input()
  task: Tasks;

  constructor(
    protected readonly tasksService: TasksService,
    protected isActionAllowed: IsAllowedService,
  ) {}

  ngOnChanges(): void {
    this.isActionAllowed.tooltips = {};
    this.isActionAllowed.snippet = this.task;
    this.isAllowed();
  }

  toggleTaskIsDone(isDone: boolean): void {
    this.tasksService.updateTask({ isDone }, this.task.id);
  }

  /** Request deletion of this row. */
  deleteTask(): void {
    void this.tasksService.deleteTask(this.task.id);
  }

  isAllowed(): void {
    this.isActionAllowed.canDelete(false);
    this.isActionAllowed.canUpdate(false);
  }
}

import { Component, Input, OnInit, ChangeDetectionStrategy } from '@angular/core';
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
export class TaskComponent implements OnInit {
  @Input()
  task: Tasks;

  constructor(
    private tasksService: TasksService,
    protected isActionAllowed: IsAllowedService,
  ) {}

  ngOnInit(): void {
    this.isActionAllowed.snippet = this.task;
    this.isAllowed();
  }

  toggleTaskIsDone() {
    let payload = {
      isDone: !this.task.isDone,
    };
    this.tasksService.updateTask(payload, this.task.id);
  }

  deleteTask() {
    this.tasksService.deleteTask(this.task.id);
  }

  isAllowed() {
    this.isActionAllowed.canDelete(false);
    this.isActionAllowed.canUpdate(false);
  }
}

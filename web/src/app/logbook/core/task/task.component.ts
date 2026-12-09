import {
  Component,
  EventEmitter,
  Input,
  OnInit,
  OnDestroy,
  Output,
  ChangeDetectionStrategy,
} from '@angular/core';
import { Tasks } from '@model/tasks';
import { TasksService } from '@shared/tasks.service';
import { IsAllowedService } from 'src/app/overview/is-allowed.service';
import { MatCard, MatCardContent } from '@angular/material/card';
import { MatCheckbox, MatCheckboxChange } from '@angular/material/checkbox';
import { MatTooltip } from '@angular/material/tooltip';
import { NgStyle } from '@angular/common';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { FormsModule } from '@angular/forms';
import { MatFormField } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { Subscription } from 'rxjs';
import { SnackbarService } from '@shared/snackbar.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-task',
  templateUrl: './task.component.html',
  styleUrls: ['./task.component.scss'],
  providers: [IsAllowedService],
  imports: [
    MatCard,
    MatCardContent,
    MatCheckbox,
    MatTooltip,
    NgStyle,
    MatIconButton,
    MatIcon,
    FormsModule,
    MatFormField,
    MatInput,
  ],
})
export class TaskComponent implements OnInit, OnDestroy {
  @Input()
  task: Tasks;

  // Expand / collapse
  isExpanded = false;
  hasLoadedSubtasks = false;
  subtasks: Tasks[] = [];

  // Add subtask
  showSubtaskInput = false;
  newSubtask = '';
  isAddingSubtask = false;
  isUpdatingTask = false;
  private taskSubscription: Subscription;
  @Output() taskDeleted = new EventEmitter<void>();

  constructor(
    private tasksService: TasksService,
    protected isActionAllowed: IsAllowedService,
    private snackbar: SnackbarService,
  ) {}

  ngOnInit(): void {
    this.isActionAllowed.snippet = this.task;
    this.isAllowed();
    this.taskSubscription = this.tasksService.currentTasks.subscribe(() => {
      this.loadSubtasks();
    });
  }

  async toggleTaskIsDone(event?: MatCheckboxChange): Promise<void> {
    if (this.isUpdatingTask) return;
    const isDone = event?.checked ?? !this.task.isDone;
    this.isUpdatingTask = true;
    try {
      await this.tasksService.updateTask({ isDone }, this.task.id);
    } catch {
      this.snackbar.showSnackbarMessage('Could not update the task. Please try again.', 'warning');
    } finally {
      this.isUpdatingTask = false;
      if (event) event.source.checked = this.task.isDone;
    }
  }

  async deleteTask(): Promise<void> {
    try {
      await this.tasksService.deleteTask(this.task.id);
      this.taskDeleted.emit();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Could not delete the task. Please try again.';

      this.snackbar.showSnackbarMessage(message, 'warning');
    }
  }

  toggleExpand() {
    this.isExpanded = !this.isExpanded;

    if (this.isExpanded && !this.hasLoadedSubtasks) {
      this.loadSubtasks();
    }
  }

  async loadSubtasks() {
    this.subtasks = await this.tasksService.getTasksByParent(this.task.id);
    this.hasLoadedSubtasks = true;
  }

  toggleSubtaskInput() {
    if (!this.isActionAllowed.canUpdate(false)) return;
    this.showSubtaskInput = !this.showSubtaskInput;
  }

  async addSubtask() {
    if (this.isAddingSubtask || !this.isActionAllowed.canUpdate(false) || !this.newSubtask.trim())
      return;

    const payload: Tasks = {
      ownerGroup: this.task.ownerGroup,
      accessGroups: this.task.accessGroups,
      isPrivate: this.task.isPrivate,
      snippetType: 'task',
      content: this.newSubtask.trim(),
      parentId: this.task.id,
      isDone: false,
    };

    this.isAddingSubtask = true;
    try {
      await this.tasksService.addTask(payload);
      this.newSubtask = '';
      this.showSubtaskInput = false;
      await this.loadSubtasks();
      this.isExpanded = true;
    } catch {
      this.snackbar.showSnackbarMessage('Could not add the subtask. Please try again.', 'warning');
    } finally {
      this.isAddingSubtask = false;
    }
  }

  get taskHasChildren(): boolean {
    return this.subtasks.length > 0;
  }

  isAllowed() {
    this.isActionAllowed.canDelete(false);
    this.isActionAllowed.canUpdate(false);
  }
  ngOnDestroy(): void {
    this.taskSubscription?.unsubscribe();
  }
}

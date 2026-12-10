import { ChangeDetectionStrategy, Component, Inject, OnDestroy, ViewChild } from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { firstValueFrom, Subscription } from 'rxjs';
import { Tasks } from '@model/tasks';
import { TasksService } from '../tasks.service';
import { TaskComponent } from './task.component';
import { TaskComposerComponent } from './task-composer.component';
import { TaskDraft } from './task-entry';
import { IsAllowedService } from 'src/app/overview/is-allowed.service';
import { TaskDeleteDialogComponent } from './task-delete-dialog.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-task-details-dialog',
  providers: [IsAllowedService],
  imports: [MatDialogModule, MatButtonModule, MatIcon, TaskComponent, TaskComposerComponent],
  template: ` <div class="heading">
      <h2 mat-dialog-title>Task details</h2>
      <button mat-icon-button mat-dialog-close aria-label="Close task details">
        <mat-icon>close</mat-icon>
      </button>
    </div>
    <mat-dialog-content>
      @if (parent) {
        <button class="parent-link" mat-button (click)="open(parent.id)">
          <mat-icon>chevron_left</mat-icon>{{ parent.content }}
        </button>
      }
      @if (task) {
        <app-task
          [task]="task"
          [showDisclosure]="false"
          [externalComposer]="true"
          (additionRequested)="beginAdd(task.id)"
          [children]="children"
          [descendantCount]="descendantCount"
          (detailsRequested)="editRoot()"
          (deletionRequested)="deleteTask(task)"
        />
        <div class="subtasks-heading">
          <h3>
            Subtasks <span>{{ completedCount }}/{{ children.length }}</span>
          </h3>
          <button mat-button (click)="showCompleted = !showCompleted">
            {{ showCompleted ? 'Hide completed' : 'Show completed' }}
          </button>
        </div>
        <div class="subtasks">
          @for (child of children; track child.id) {
            @if (showCompleted || !child.isDone) {
              <app-task
                [task]="child"
                [showDisclosure]="false"
                [externalComposer]="true"
                (additionRequested)="beginAdd(child.id)"
                [children]="childTasks(child.id)"
                [descendantCount]="countDescendants(child.id)"
                (detailsRequested)="open($event)"
                (deletionRequested)="deleteTask(child)"
              />
            }
          }
          @if (!children.length) {
            <p class="empty">Break this task into smaller steps.</p>
          }
          @if (adding) {
            <app-task-composer
              [parentId]="task.id"
              [context]="task.content"
              [isSubtask]="true"
              [label]="'New subtask for ' + task.content"
              [sections]="sections"
              [tags]="tags"
              [saveTask]="createSubtask"
              (cancelled)="cancelAdd()"
            />
          } @else {
            <button
              mat-button
              class="add-subtask"
              (click)="beginAdd(task.id)"
              [disabled]="task.isDone || !canAdd"
            >
              <mat-icon>add</mat-icon>Add subtask
            </button>
          }
          @if (task.isDone) {
            <p class="empty">Reopen this task to add subtasks.</p>
          }
        </div>
      }
      @if (error) {
        <p role="alert">{{ error }}</p>
      }
    </mat-dialog-content>`,
  styles: [
    `
      :host {
        display: block;
        color: var(--sl-text, var(--default-text-color, #333));
      }
      .heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-right: 16px;
      }
      h2 {
        margin: 0;
      }
      mat-dialog-content {
        min-height: 230px;
      }
      .parent-link {
        font-size: 12px;
        opacity: 0.7;
        max-width: 100%;
      }
      .subtasks-heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin: 22px 0 6px 32px;
      }
      h3 {
        font-size: 14px;
        font-weight: 600;
        margin: 0;
      }
      h3 span {
        font-size: 12px;
        font-weight: 400;
        opacity: 0.6;
        margin-left: 8px;
      }
      .subtasks {
        margin-left: 20px;
      }
      .empty {
        font-size: 13px;
        opacity: 0.6;
        margin-left: 12px;
      }
      .composer {
        display: flex;
        align-items: center;
        gap: 4px;
        margin: 8px 0 8px 12px;
      }
      .composer input {
        flex: 1;
        min-width: 0;
        border: 1px solid var(--sl-primary, var(--header-color, #006b75));
        border-radius: 4px;
        padding: 8px;
        color: inherit;
        background: transparent;
        font: inherit;
      }
      .composer button {
        flex-shrink: 0;
      }
      .add-subtask {
        color: var(--sl-primary, var(--header-color, #006b75));
      }
    `,
  ],
})
export class TaskDetailsDialogComponent implements OnDestroy {
  task: Tasks;
  parent: Tasks;
  children: Tasks[] = [];
  descendantCount = 0;
  showCompleted = false;
  adding = false;
  busy = false;
  canAdd = false;
  error = '';
  private id: string;
  private subscription: Subscription;

  constructor(
    @Inject(MAT_DIALOG_DATA) data: { id: string },
    private tasks: TasksService,
    private ref: MatDialogRef<TaskDetailsDialogComponent>,
    private dialog: MatDialog,
    private allowed: IsAllowedService,
  ) {
    this.id = data.id;
    this.subscription = tasks.currentTasks.subscribe(() => this.refresh());
  }
  private refresh() {
    this.task = this.tasks.tasks.find((task) => task.id === this.id);
    if (!this.task) {
      this.ref.close();
      return;
    }
    this.allowed.snippet = this.task;
    this.canAdd = this.allowed.canUpdate(false);
    this.parent = this.tasks.tasks.find(
      (task) => task.id === this.task.parentId && task.kind !== 'section',
    );
    this.children = this.childTasks(this.task.id);
    this.descendantCount = this.countDescendants(this.task.id);
  }
  get completedCount() {
    return this.children.filter((task) => task.isDone).length;
  }
  childTasks(id: string) {
    return this.tasks.tasks.filter((task) => task.parentId === id);
  }
  countDescendants(id: string) {
    return this.tasks.descendants(id).length;
  }
  open(id: string) {
    this.id = id;
    this.adding = false;
    this.error = '';
    this.refresh();
  }
  // The root row keeps the same inline editor as rows in the dashboard.
  editRoot() {
    this.rootRow?.startEdit();
  }
  @ViewChild(TaskComponent) rootRow: TaskComponent;
  get sections() {
    return this.tasks.tasks.filter((task) => task.kind === 'section');
  }
  get tags() {
    return [...new Set(this.tasks.tasks.flatMap((task) => task.tags ?? []))];
  }
  createSubtask = async (draft: TaskDraft) => {
    if (!this.canAdd || this.task.isDone) throw new Error('Cannot add subtask');
    await this.tasks.addTask({
      ...draft,
      parentId: draft.parentId ?? this.task.id,
      snippetType: 'task',
      isDone: false,
      isPrivate: this.task.isPrivate,
    });
  };
  beginAdd(id: string) {
    if (this.busy) return;
    if (id !== this.id) this.open(id);
    if (!this.task.isDone && this.canAdd) this.adding = true;
  }
  cancelAdd() {
    if (!this.busy) {
      this.adding = false;
      this.error = '';
    }
  }
  async deleteTask(task: Tasks) {
    const confirmed = await firstValueFrom(
      this.dialog
        .open(TaskDeleteDialogComponent, {
          data: { content: task.content, count: this.countDescendants(task.id) },
          width: '420px',
        })
        .afterClosed(),
    );
    if (!confirmed) return;
    try {
      await this.tasks.deleteTask(task.id);
    } catch {
      this.error = 'Could not delete task. Check your permissions and retry.';
    }
  }
  ngOnDestroy() {
    this.subscription.unsubscribe();
  }
}

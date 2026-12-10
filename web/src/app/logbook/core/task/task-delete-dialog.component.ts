import { ChangeDetectionStrategy, Component, Inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-task-delete-dialog',
  imports: [MatDialogModule, MatButtonModule],
  template: ` <h2 mat-dialog-title>{{ data.section ? 'Delete section?' : 'Delete task?' }}</h2>
    <mat-dialog-content>
      <p>Delete “{{ data.content }}” and all its {{ data.section ? 'tasks' : 'subtasks' }}?</p>
      @if (data.count) {
        <p>
          This includes {{ data.count }}
          {{
            data.section
              ? data.count === 1
                ? 'task'
                : 'tasks'
              : data.count === 1
                ? 'subtask'
                : 'subtasks'
          }}.
        </p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button [mat-dialog-close]="false" cdkFocusInitial>Cancel</button>
      <button mat-button color="warn" [mat-dialog-close]="true">
        {{ data.section ? 'Delete section' : 'Delete task' }}
      </button>
    </mat-dialog-actions>`,
})
export class TaskDeleteDialogComponent {
  constructor(
    @Inject(MAT_DIALOG_DATA) public data: { content: string; count: number; section?: boolean },
  ) {}
}

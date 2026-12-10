import { ChangeDetectionStrategy, Component, Inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-task-complete-dialog',
  imports: [MatDialogModule, MatButtonModule],
  template: `<h2 mat-dialog-title>Complete task and subtasks?</h2>
    <mat-dialog-content
      ><p>
        This will also complete {{ data.count }} unfinished
        {{ data.count === 1 ? 'subtask' : 'subtasks' }}.
      </p></mat-dialog-content
    >
    <mat-dialog-actions align="end">
      <button mat-button [mat-dialog-close]="false" cdkFocusInitial>Cancel</button>
      <button mat-button [mat-dialog-close]="true">Complete all</button>
    </mat-dialog-actions>`,
})
export class TaskCompleteDialogComponent {
  constructor(@Inject(MAT_DIALOG_DATA) public data: { count: number }) {}
}

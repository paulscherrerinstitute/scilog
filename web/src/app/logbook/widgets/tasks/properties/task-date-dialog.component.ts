import { ChangeDetectionStrategy, Component, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MatCalendar } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatTimepickerModule } from '@angular/material/timepicker';
import type { TaskDate } from '../composer/task-date';

@Component({
  selector: 'app-task-date-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [provideNativeDateAdapter(), { provide: MAT_DATE_LOCALE, useValue: 'en-GB' }],
  imports: [
    FormsModule,
    MatDialogModule,
    MatButtonModule,
    MatCalendar,
    MatFormFieldModule,
    MatInputModule,
    MatTimepickerModule,
    MatIcon,
  ],
  template: `
    <h2 mat-dialog-title>Due date</h2>
    <mat-dialog-content>
      <div class="shortcuts">
        <button mat-button (click)="choose(0)">Today</button>
        <button mat-button (click)="choose(1)">Tomorrow</button>
        <button mat-button (click)="choose(7)">Next week</button>
      </div>
      <mat-calendar [startAt]="day()" [selected]="day()" (selectedChange)="day.set($event)" />
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Time (optional)</mat-label>
        <input
          matInput
          [matTimepicker]="picker"
          [(ngModel)]="time"
          #clock="ngModel"
          placeholder="HH:mm"
        />
        @if (time() || clock.invalid) {
          <button mat-icon-button matSuffix aria-label="Remove time" (click)="clock.reset(null)">
            <mat-icon>close</mat-icon>
          </button>
        }
        <mat-timepicker-toggle matSuffix [for]="picker">
          <mat-icon matTimepickerToggleIcon>schedule</mat-icon>
        </mat-timepicker-toggle>
        <mat-timepicker #picker interval="15m" />
        <mat-hint>Try “tomorrow at 14:00” in the task title.</mat-hint>
        <mat-error>Enter a time such as 14:30.</mat-error>
      </mat-form-field>
    </mat-dialog-content>
    <mat-dialog-actions>
      @if (initial) {
        <button class="clear" mat-button [mat-dialog-close]="null">Clear</button>
      }
      <button mat-button [mat-dialog-close]="undefined">Cancel</button>
      <button mat-flat-button [disabled]="clock.invalid || !day()" (click)="apply()">Apply</button>
    </mat-dialog-actions>
  `,
  styles: `
    .shortcuts {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
    }
    .shortcuts button {
      padding-inline: 8px;
      min-width: 0;
    }
    mat-form-field {
      width: 100%;
    }
    mat-calendar {
      margin-bottom: 8px;
    }
    .clear {
      margin-right: auto;
    }
  `,
})
export class TaskDateDialogComponent {
  private readonly ref = inject(MatDialogRef<TaskDateDialogComponent, TaskDate | null>);
  private readonly calendar = viewChild(MatCalendar<Date>);
  readonly initial = inject<TaskDate | undefined>(MAT_DIALOG_DATA);
  readonly day = signal(this.initial ? new Date(this.initial.dueAt) : new Date());
  readonly time = signal<Date | null>(
    this.initial?.dueHasTime ? new Date(this.initial.dueAt) : null,
  );

  choose(days: number) {
    const day = new Date();
    day.setDate(day.getDate() + days);
    this.day.set(day);
    this.calendar().activeDate = day;
    this.calendar().currentView = 'month';
  }

  apply() {
    const due = new Date(this.day());
    const time = this.time();
    // Date-only tasks use local noon, like dates entered through the composer.
    due.setHours(time?.getHours() ?? 12, time?.getMinutes() ?? 0, 0, 0);
    this.ref.close({ dueAt: due.toISOString(), dueHasTime: !!time });
  }
}

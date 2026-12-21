import { ChangeDetectionStrategy, Component, inject, signal, viewChild } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MatCalendar } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatTimepickerModule } from '@angular/material/timepicker';
import type { TaskDate } from '../composer/task-date';

/** A small calendar that opens next to the due date button. */
@Component({
  selector: 'app-task-date-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [provideNativeDateAdapter(), { provide: MAT_DATE_LOCALE, useValue: 'en-GB' }],
  imports: [
    FormsModule,
    MatButtonModule,
    MatCalendar,
    MatFormFieldModule,
    MatInputModule,
    MatTimepickerModule,
    MatIcon,
  ],
  template: `
    <div class="shortcuts">
      <button mat-button (click)="choose(0)">Today</button>
      <button mat-button (click)="choose(1)">Tomorrow</button>
      <button mat-button (click)="choose(7)">Next week</button>
    </div>
    <div class="body">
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
        <!-- One suffix keeps both buttons on one line in the narrow field. -->
        <span matSuffix class="time-buttons">
          @if (time() || clock.invalid) {
            <button mat-icon-button aria-label="Remove time" (click)="clock.reset(null)">
              <mat-icon>close</mat-icon>
            </button>
          }
          <mat-timepicker-toggle [for]="picker">
            <mat-icon matTimepickerToggleIcon>schedule</mat-icon>
          </mat-timepicker-toggle>
        </span>
        <mat-timepicker #picker interval="15m" />
        <mat-error>Enter a time such as 14:30.</mat-error>
      </mat-form-field>
    </div>
    <div class="actions">
      @if (initial) {
        <button class="clear" mat-button (click)="ref.close(null)">Clear</button>
      }
      <button mat-button (click)="ref.close()">Cancel</button>
      <button mat-flat-button [disabled]="clock.invalid || !day()" (click)="apply()">Apply</button>
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      width: 256px;
      max-width: calc(100vw - 16px);
      /* On a short window the calendar scrolls and the actions stay in view. */
      max-height: calc(100dvh - 16px);
      box-sizing: border-box;
      padding: 6px 8px 8px;
      border: 1px solid var(--sl-border, #dde4e7);
      border-radius: var(--sl-r-lg, 14px);
      background: var(--sl-overlay, #fff);
      color: var(--sl-text, inherit);
      box-shadow: var(--sl-shadow-2, 0 8px 24px #0003);
      --mat-datepicker-calendar-header-text-size: 13px;
      --mat-datepicker-calendar-body-label-text-size: 12px;
      --mat-datepicker-calendar-text-size: 12px;
      --mat-datepicker-calendar-period-button-text-size: 13px;
      --mat-form-field-container-height: 40px;
      --mat-form-field-container-vertical-padding: 8px;
      --mat-form-field-container-text-size: 13px;
      --mat-button-text-container-height: 32px;
      --mat-button-filled-container-height: 32px;
    }
    .shortcuts,
    .actions {
      display: flex;
      gap: 4px;
    }
    .shortcuts {
      justify-content: space-between;
    }
    .shortcuts button {
      flex: 1;
      min-width: 0;
      padding-inline: 4px;
      font-size: 12px;
    }
    .body {
      flex: 1 1 auto;
      min-height: 0;
      overflow: hidden auto;
      margin-inline: -8px;
      padding: 0 8px 4px;
    }
    mat-calendar {
      margin: 0 -8px 4px;
      /* Room for the longest month, so changing the month never moves the actions. */
      min-height: 311px;
    }
    mat-form-field {
      width: 100%;
    }
    .time-buttons {
      display: flex;
      align-items: center;
    }
    .actions {
      justify-content: flex-end;
      margin-top: 8px;
    }
    .clear {
      margin-right: auto;
    }
  `,
})
export class TaskDateDialogComponent {
  readonly ref = inject<DialogRef<TaskDate | null, TaskDateDialogComponent>>(DialogRef);
  private readonly calendar = viewChild(MatCalendar<Date>);
  readonly initial = inject<TaskDate | undefined>(DIALOG_DATA);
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

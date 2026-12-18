import { Component, ChangeDetectionStrategy, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatIcon } from '@angular/material/icon';
import { TaskDraft, EntryField } from '../task-entry';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-task-preview',
  imports: [DatePipe, MatIcon],
  template: `
    <div class="metadata" aria-live="polite">
      @if (draft().parentId) {
        <button
          type="button"
          [disabled]="busy()"
          (click)="dismiss.emit('section')"
          aria-label="Keep section as plain text"
          title="Keep section as plain text"
        >
          <mat-icon>view_agenda</mat-icon>{{ destination() }}<mat-icon>close</mat-icon>
        </button>
      } @else {
        <span class="context"
          ><mat-icon>{{ isSubtask() ? 'subdirectory_arrow_right' : 'view_agenda' }}</mat-icon
          >{{ destination() }}</span
        >
      }
      @if (draft().dueAt) {
        <button
          type="button"
          [disabled]="busy()"
          (click)="dismiss.emit('date')"
          aria-label="Keep date words as plain text"
          title="Keep date words as plain text"
        >
          <mat-icon>event</mat-icon
          >{{ draft().dueAt | date: (draft().dueHasTime ? 'EEE, d MMM, HH:mm' : 'EEE, d MMM')
          }}<mat-icon>close</mat-icon>
        </button>
      }
      @for (tag of draft().tags; track tag) {
        <button
          type="button"
          class="tag"
          [disabled]="busy()"
          (click)="dismissTag.emit(tag)"
          aria-label="Keep @{{ tag }} as plain text"
          title="Keep @{{ tag }} as plain text"
        >
          <mat-icon>label_outline</mat-icon>{{ tag }}<mat-icon>close</mat-icon>
        </button>
      }
    </div>
  `,
  styles: `
    .metadata {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      min-height: 28px;
      font-size: 12px;
    }
    .metadata > *,
    .metadata button {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .metadata button,
    .context,
    .tag {
      border: 1px solid color-mix(in srgb, currentColor 15%, transparent);
      border-radius: 5px;
      padding: 3px 6px;
      color: inherit;
      background: transparent;
      font: inherit;
    }
    .context {
      opacity: 0.7;
    }
    .metadata .tag {
      color: var(--sl-primary, var(--header-color, #006b75));
    }
    .metadata button {
      cursor: pointer;
    }
    mat-icon {
      width: 16px;
      height: 16px;
      font-size: 16px;
      flex-shrink: 0;
    }

    .metadata > * {
      max-width: 100%;
      overflow-wrap: anywhere;
      box-sizing: border-box;
    }
  `,
})
export class TaskPreviewComponent {
  readonly draft = input.required<TaskDraft>();
  readonly destination = input.required<string>();
  readonly isSubtask = input(false);
  readonly busy = input(false);
  readonly dismissTag = output<string>();
  readonly dismiss = output<EntryField>();
}

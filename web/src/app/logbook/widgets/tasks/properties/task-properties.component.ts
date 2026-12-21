import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  Injector,
  input,
  output,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { Dialog } from '@angular/cdk/dialog';
import { createFlexibleConnectedPositionStrategy } from '@angular/cdk/overlay';
import { MatDialog } from '@angular/material/dialog';
import { Observable } from 'rxjs';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';
import { Tasks } from '@model/tasks';
import { TaskDate } from '../composer/task-date';
import { TaskDateDialogComponent } from './task-date-dialog.component';
import { TaskTagsDialogComponent, TaskTagChoices } from './task-tags-dialog.component';

export type TaskProperties = Pick<Tasks, 'dueAt' | 'dueHasTime' | 'tags' | 'parentId'>;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-task-properties',
  imports: [DatePipe, MatIcon, MatTooltip],
  templateUrl: './task-properties.component.html',
  styleUrl: './task-properties.component.scss',
})
export class TaskPropertiesComponent {
  private readonly dialog = inject(MatDialog);
  private readonly popover = inject(Dialog);
  private readonly injector = inject(Injector);
  private readonly destroy = inject(DestroyRef);
  readonly task = input.required<TaskProperties>();
  readonly tags = input.required<string[]>();
  readonly sections = input.required<Tasks[]>();
  readonly bookId = input<string>();
  readonly parentId = input<string>();
  readonly context = input<string>();
  readonly isSubtask = input(false);
  readonly disabled = input(false);
  readonly details = input(false);
  readonly typedSection = input(false);
  readonly pickerOpen = signal(false);
  readonly changed = output<TaskProperties>();
  readonly dismissSection = output<void>();
  readonly tagClicked = output<string>();
  readonly destination = computed(() => this.task().parentId ?? this.parentId() ?? this.bookId());
  readonly sectionName = computed(() => {
    if (this.isSubtask() && this.destination() === this.parentId())
      return this.context()?.split('\n')[0];
    return this.sections().find((section) => section.id === this.destination())?.content;
  });

  selectSection(select: HTMLSelectElement, current: string) {
    const parentId = select.value;
    // In details the selection only changes once the write has succeeded.
    if (this.details()) select.value = current;
    this.changed.emit({ parentId });
  }

  private watchPicker<T>(
    ref: { close(): void },
    closed: Observable<T | undefined>,
    apply: (value: T) => void,
  ) {
    this.pickerOpen.set(true);
    const unregister = this.destroy.onDestroy(() => ref.close());
    closed.subscribe((value) => {
      unregister();
      this.pickerOpen.set(false);
      if (!this.destroy.destroyed && value !== undefined && !this.disabled()) apply(value);
    });
  }

  editDate(button: HTMLElement) {
    const { dueAt, dueHasTime } = this.task();
    // Open below the button, or above it when there is no room, and stay on screen.
    const position = createFlexibleConnectedPositionStrategy(this.injector, button)
      .withPositions([
        { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 4 },
        { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -4 },
        { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 4 },
        { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -4 },
      ])
      .withFlexibleDimensions(false)
      .withPush(true)
      .withViewportMargin(8);
    const ref = this.popover.open<TaskDate | null, TaskDate | undefined, TaskDateDialogComponent>(
      TaskDateDialogComponent,
      {
        ariaLabel: 'Due date',
        positionStrategy: position,
        backdropClass: 'cdk-overlay-transparent-backdrop',
        // Arrow keys can move through the days right away.
        autoFocus: '.mat-calendar-body-active',
        restoreFocus: button,
        data: dueAt ? { dueAt, dueHasTime: !!dueHasTime } : undefined,
      },
    );
    this.watchPicker(ref, ref.closed, (date) =>
      this.changed.emit(date ?? { dueAt: null, dueHasTime: false }),
    );
  }

  editTags() {
    const ref = this.dialog.open<TaskTagsDialogComponent, TaskTagChoices, string[]>(
      TaskTagsDialogComponent,
      {
        width: '360px',
        maxWidth: '96vw',
        data: { selected: this.task().tags ?? [], available: this.tags() },
      },
    );
    this.watchPicker(ref, ref.afterClosed(), (tags) => this.changed.emit({ tags }));
  }
}

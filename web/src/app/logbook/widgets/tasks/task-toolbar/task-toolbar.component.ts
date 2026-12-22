import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { TasksService } from '@shared/tasks.service';
import { TaskDisplayMenuComponent } from '../task-display-menu/task-display-menu.component';
import { TaskViewState } from '../task-view-state';

@Component({
  selector: 'app-task-toolbar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIcon, MatTooltip, TaskDisplayMenuComponent],
  templateUrl: './task-toolbar.component.html',
  styleUrl: './task-toolbar.component.scss',
})
export class TaskToolbarComponent {
  protected readonly view = inject(TaskViewState);
  protected readonly tasks = inject(TasksService);

  readonly title = input.required<string>();
  readonly remaining = input.required<number>();
  readonly matching = input.required<number>();
  readonly disabled = input(false);

  readonly addTask = output<void>();

  private readonly addButton = viewChild.required<ElementRef<HTMLButtonElement>>('addButton');

  focusAdd() {
    this.addButton().nativeElement.focus({ preventScroll: true });
  }
}

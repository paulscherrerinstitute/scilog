import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { DisplayKey, filterFields, sortFields } from '../../../core/task/task-display';
import { TaskViewState } from '../task-view-state';

@Component({
  selector: 'app-task-display-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, NgTemplateOutlet, MatButton, MatIcon, MatMenuModule],
  templateUrl: './task-display-menu.component.html',
  styleUrl: './task-display-menu.component.scss',
})
export class TaskDisplayMenuComponent {
  readonly tags = input.required<readonly string[]>();
  readonly disabled = input(false);

  protected readonly view = inject(TaskViewState);
  protected readonly sortFields = sortFields;
  protected readonly filterFields = filterFields;
  private readonly trigger = viewChild('displayButton', {
    read: ElementRef,
  });

  protected changeOption(key: DisplayKey, value: string) {
    this.view.changeDisplay({ [key]: value });
  }

  focus() {
    this.trigger()?.nativeElement.focus({ preventScroll: true });
  }
}

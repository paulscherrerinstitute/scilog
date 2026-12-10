import {
  ChangeDetectionStrategy,
  Component,
  Input,
  Output,
  EventEmitter,
  OnChanges,
  SimpleChanges,
  ViewChild,
  ElementRef,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { TaskComposerComponent } from './task-composer.component';
import { parseTaskEntry, taskEntryText, TaskDraft } from './task-entry';
import { FormsModule } from '@angular/forms';
import { Tasks } from '@model/tasks';
import { TasksService } from '@shared/tasks.service';
import { IsAllowedService } from 'src/app/overview/is-allowed.service';
import { MatCheckbox, MatCheckboxChange } from '@angular/material/checkbox';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { TaskActionsService } from './task-actions.service';
import { TextFieldModule } from '@angular/cdk/text-field';
import { MatInput } from '@angular/material/input';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-task',
  templateUrl: './task.component.html',
  styleUrls: ['./task.component.scss'],
  providers: [IsAllowedService],
  imports: [
    FormsModule,
    MatCheckbox,
    MatTooltip,
    MatIconButton,
    MatIcon,
    MatMenuModule,
    MatInput,
    TextFieldModule,
    DatePipe,
    TaskComposerComponent,
  ],
})
export class TaskComponent implements OnChanges {
  @Input() task: Tasks;
  @Input() children: Tasks[] = [];
  @Input() descendantCount = 0;
  @Input() expanded = false;
  @Input() showDisclosure = true;
  @Input() externalComposer = false;
  @Output() additionRequested = new EventEmitter<void>();
  @Input() contextOnly = false;
  @Output() tagSelected = new EventEmitter<string>();
  @Output() detailsRequested = new EventEmitter<string>();
  @Output() expansionChanged = new EventEmitter<void>();
  @Output() subtaskAdded = new EventEmitter<void>();
  @Output() deletionRequested = new EventEmitter<void>();
  editing = false;
  editedContent = '';
  private originalContent = '';
  private originalEntry = '';
  private editElement?: HTMLTextAreaElement;
  @ViewChild('editInput') set editInput(input: ElementRef<HTMLTextAreaElement>) {
    if (input?.nativeElement !== this.editElement) input?.nativeElement.focus();
    this.editElement = input?.nativeElement;
  }
  showSubtaskInput = false;
  busy = false;
  error = '';

  constructor(
    private tasksService: TasksService,
    private actions: TaskActionsService,
    protected isActionAllowed: IsAllowedService,
  ) {}

  ngOnChanges(changes: SimpleChanges) {
    if (changes['task'] && changes['task'].previousValue?.id !== this.task.id) {
      this.editing = false;
      this.showSubtaskInput = false;
      this.error = '';
    }
    this.isActionAllowed.snippet = this.task;
    this.isAllowed();
  }

  editKey(event: KeyboardEvent) {
    if (event.isComposing || event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault();
    void this.saveEdit();
  }

  get taskTitle() {
    return this.task.content.split('\n', 1)[0];
  }
  get taskDescription() {
    const newline = this.task.content.indexOf('\n');
    return newline < 0 ? '' : this.task.content.slice(newline);
  }

  get completedChildren() {
    return this.children.filter((child) => child.isDone).length;
  }

  async toggleTaskIsDone(event?: MatCheckboxChange) {
    if (!this.isActionAllowed.canUpdate(false) || this.busy || this.editing) return;
    const previous = this.task.isDone;
    await this.perform(() => this.actions.toggle(this.task));
    if (event)
      event.source.checked =
        this.tasksService.tasks?.find((task) => task.id === this.task.id)?.isDone ?? previous;
  }

  startEdit() {
    if (this.busy || !this.isActionAllowed.canUpdate(false)) return;
    this.originalContent = this.task.content;
    this.originalEntry = taskEntryText(this.task);
    this.editedContent = this.originalEntry;
    this.editing = true;
    this.showSubtaskInput = false;
    this.error = '';
  }

  cancelEdit() {
    if (this.busy) return;
    this.editing = false;
    this.editedContent = '';
    this.error = '';
  }

  async saveEdit() {
    const content = this.editedContent.trim();
    if (!content || this.busy || !this.editing || !this.isActionAllowed.canUpdate(false)) return;
    if (
      this.task.content !== this.originalContent ||
      taskEntryText(this.task) !== this.originalEntry
    ) {
      this.error = 'This task changed elsewhere. Cancel and edit the latest version.';
      return;
    }
    if (content === this.originalEntry) {
      this.cancelEdit();
      return;
    }
    await this.perform(async () => {
      const draft = parseTaskEntry(content, this.sections);
      if (!draft.content) {
        this.error = 'Add a task name before saving.';
        return;
      }
      await this.tasksService.updateTask(
        {
          ...draft,
          dueAt: draft.dueAt ?? null,
          dueHasTime: draft.dueHasTime ?? false,
          priority: draft.priority ?? 4,
        },
        this.task.id,
      );
      this.editing = false;
      this.editedContent = '';
    });
  }

  deleteTask() {
    if (this.isActionAllowed.canDelete(false) && !this.busy && !this.editing)
      this.deletionRequested.emit();
  }

  toggleSubtaskInput() {
    if (this.busy || this.editing || !this.isActionAllowed.canUpdate(false)) return;
    if (this.task.isDone) return;
    if (this.externalComposer) {
      this.additionRequested.emit();
      return;
    }
    this.showSubtaskInput = !this.showSubtaskInput;
  }

  cancelSubtask() {
    if (!this.busy) this.showSubtaskInput = false;
  }

  get sections() {
    return this.tasksService.tasks?.filter((task) => task.kind === 'section') ?? [];
  }
  get tags() {
    return [...new Set((this.tasksService.tasks ?? []).flatMap((task) => task.tags ?? []))];
  }
  createSubtask = async (draft: TaskDraft) => {
    if (!this.isActionAllowed.canUpdate(false) || this.task.isDone)
      throw new Error('Cannot add subtask');
    await this.tasksService.addTask({
      ...draft,
      parentId: draft.parentId ?? this.task.id,
      snippetType: 'task',
      isDone: false,
      isPrivate: this.task.isPrivate,
    });
    this.subtaskAdded.emit();
  };
  private async perform(action: () => Promise<void>) {
    this.busy = true;
    this.error = '';
    try {
      await action();
    } catch {
      this.error = 'Could not save task. Please retry.';
    } finally {
      this.busy = false;
    }
  }

  isAllowed() {
    this.isActionAllowed.tooltips = {};
    this.isActionAllowed.canDelete(false);
    this.isActionAllowed.canUpdate(false);
  }
}

import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild,
  OnDestroy,
} from '@angular/core';
import { TextFieldModule } from '@angular/cdk/text-field';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { MatIcon } from '@angular/material/icon';
import { Tasks } from '@model/tasks';
import { EntryField, parseTaskEntry, TaskDraft } from './task-entry';

export interface TaskEntryState {
  text: string;
  literal: EntryField[];
  reference: string;
  saving: boolean;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-task-composer',
  imports: [TextFieldModule, FormsModule, DatePipe, MatIcon],
  template: ` <form class="composer" (ngSubmit)="submit()">
    <textarea
      #entry
      cdkTextareaAutosize
      cdkAutosizeMinRows="1"
      cdkAutosizeMaxRows="8"
      name="task"
      [attr.aria-label]="label"
      placeholder="What needs to be done?"
      autocomplete="off"
      [ngModel]="text"
      (ngModelChange)="change($event)"
      (keydown)="key($event)"
      [readOnly]="busy"
      role="combobox"
      aria-autocomplete="list"
      [attr.aria-expanded]="suggestions.length > 0"
      aria-controls="task-entry-suggestions-{{ uid }}"
      [attr.aria-activedescendant]="
        suggestions.length ? 'task-entry-option-' + uid + '-' + selected : null
      "
    ></textarea>
    @if (suggestions.length) {
      <div
        class="suggestions"
        role="listbox"
        id="task-entry-suggestions-{{ uid }}"
        [attr.aria-label]="suggestionKind === '@' ? 'Tags' : 'Sections'"
      >
        @for (option of suggestions; track option; let i = $index) {
          <button
            type="button"
            role="option"
            id="task-entry-option-{{ uid }}-{{ i }}"
            [attr.aria-selected]="i === selected"
            (mousedown)="$event.preventDefault()"
            (click)="accept(option)"
          >
            <mat-icon>{{ suggestionKind === '@' ? 'label_outline' : 'view_agenda' }}</mat-icon>{{
              option
            }}
            @if (suggestionKind === '@' && !tags.includes(option)) {
              <small>Create tag</small>
            }
          </button>
        }
      </div>
    }
    <div class="metadata" aria-live="polite">
      <span class="context"
        ><mat-icon>{{ isSubtask ? 'subdirectory_arrow_right' : 'view_agenda' }}</mat-icon
        >{{ destination }}</span
      >
      @if (draft.dueAt) {
        <button
          type="button"
          (click)="makeLiteral('date')"
          aria-label="Keep date words as plain text"
          title="Keep date words as plain text"
        >
          <mat-icon>event</mat-icon
          >{{ draft.dueAt | date: (draft.dueHasTime ? 'EEE, d MMM, HH:mm' : 'EEE, d MMM')
          }}<mat-icon>close</mat-icon>
        </button>
      }
      @if (draft.priority) {
        <button type="button" (click)="makeLiteral('priority')" title="Keep priority as plain text">
          <mat-icon>flag</mat-icon>P{{ draft.priority }}<mat-icon>close</mat-icon>
        </button>
      }
      @for (tag of draft.tags; track tag) {
        <span class="tag"><mat-icon>label_outline</mat-icon>{{ tag }}</span>
      }
      @if (draft.tags.length) {
        <button
          type="button"
          class="literal"
          (click)="makeLiteral('tags')"
          aria-label="Keep tags as plain text"
        >
          <mat-icon>close</mat-icon>
        </button>
      }
      @if (draft.parentId) {
        <button
          type="button"
          class="literal"
          (click)="makeLiteral('section')"
          aria-label="Keep section as plain text"
        >
          <mat-icon>close</mat-icon>
        </button>
      }
    </div>
    <div class="composer-footer">
      <span>tomorrow 14:00 · @tag · /section · p2 · Shift+Enter for a new line</span>
      <button type="button" class="cancel" (click)="cancelled.emit()" [disabled]="busy">
        Cancel
      </button>
      <button type="submit" class="submit" [disabled]="busy || !draft.content">
        {{ busy ? 'Adding…' : 'Add task' }}<mat-icon>north</mat-icon>
      </button>
    </div>
    @if (error) {
      <p role="alert">{{ error }}</p>
    }
  </form>`,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
        margin: 8px 0 14px;
      }
      .composer {
        position: relative;
        border: 1px solid
          color-mix(in srgb, var(--sl-text, var(--default-text-color, #333)) 25%, transparent);
        border-radius: 10px;
        padding: 12px;
        background: var(--sl-surface, var(--dashboard-item, #fff));
      }
      .composer:focus-within {
        border-color: var(--sl-primary, var(--header-color, #006b75));
        box-shadow: 0 0 0 2px
          color-mix(in srgb, var(--sl-primary, var(--header-color, #006b75)) 8%, transparent);
      }
      textarea {
        resize: none;
        box-sizing: border-box;
        width: 100%;
        font: inherit;
        font-size: 14px;
        line-height: 24px;
        border: 0;
        outline: 0;
        color: inherit;
        background: transparent;
        padding: 0 2px 8px;
      }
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
      .tag {
        color: var(--sl-primary, var(--header-color, #006b75));
      }
      .metadata button {
        cursor: pointer;
      }
      .metadata .literal {
        border: 0;
        padding: 0;
      }
      mat-icon {
        width: 16px;
        height: 16px;
        font-size: 16px;
        flex-shrink: 0;
      }
      .composer-footer {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-top: 12px;
        padding-top: 10px;
        border-top: 1px solid color-mix(in srgb, currentColor 10%, transparent);
      }
      .composer-footer > span {
        flex: 1;
        font-size: 11px;
        opacity: 0.55;
      }
      .composer-footer button {
        border: 0;
        border-radius: 5px;
        padding: 6px 10px;
        font: inherit;
        font-size: 12px;
        cursor: pointer;
      }
      .cancel {
        background: transparent;
        color: inherit;
      }
      .submit {
        display: flex;
        align-items: center;
        gap: 5px;
        background: var(--sl-primary, var(--header-color, #006b75));
        color: white;
      }
      .submit:disabled {
        opacity: 0.4;
        cursor: default;
      }
      .suggestions {
        position: absolute;
        top: 42px;
        left: 12px;
        right: 12px;
        z-index: 10;
        border: 1px solid color-mix(in srgb, currentColor 15%, transparent);
        border-radius: 8px;
        background: var(--sl-surface, var(--dashboard-item, #fff));
        box-shadow: 0 8px 24px #0002;
        overflow: hidden;
      }
      .suggestions button {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        padding: 9px 12px;
        border: 0;
        background: transparent;
        color: inherit;
        text-align: left;
        font: inherit;
        font-size: 13px;
        cursor: pointer;
      }
      .suggestions button[aria-selected='true'] {
        background: color-mix(
          in srgb,
          var(--sl-primary, var(--header-color, #006b75)) 10%,
          transparent
        );
      }
      .suggestions small {
        margin-left: auto;
        opacity: 0.6;
      }
      p {
        font-size: 12px;
        color: var(--warn-color, #b3261e);
        margin: 8px 0 0;
      }
      @media (max-width: 500px) {
        .composer-footer > span {
          display: none;
        }
        .composer-footer {
          justify-content: flex-end;
        }
      }
    `,
  ],
})
export class TaskComposerComponent implements OnDestroy {
  private static sequence = 0;
  uid = ++TaskComposerComponent.sequence;
  @Input() parentId: string;
  @Input() context = 'No section';
  @Input() isSubtask = false;
  @Input() label = 'New task';
  @Input() autofocus = true;
  @Input() sections: Tasks[] = [];
  @Input() tags: string[] = [];
  @Input() saveTask: (draft: TaskDraft) => Promise<void>;
  @Input() set entryState(state: TaskEntryState | undefined) {
    if (!state) return;
    this.text = state.text;
    this.literal = new Set(state.literal);
    this.reference = new Date(state.reference);
  }
  @Output() entryStateChange = new EventEmitter<TaskEntryState>();
  private publishState() {
    this.entryStateChange.emit({
      text: this.text,
      literal: [...this.literal],
      reference: this.reference.toISOString(),
      saving: this.busy,
    });
  }
  @Output() cancelled = new EventEmitter<void>();
  @Output() saved = new EventEmitter<void>();
  @ViewChild('entry') set entry(input: ElementRef<HTMLTextAreaElement>) {
    if (this.autofocus && input?.nativeElement !== this.element)
      input?.nativeElement.focus({ preventScroll: true });
    this.element = input?.nativeElement;
    if (this.autofocus) this.reveal();
  }
  private element?: HTMLTextAreaElement;
  private revealFrame?: number;
  private reveal() {
    if (this.revealFrame !== undefined) cancelAnimationFrame(this.revealFrame);
    this.revealFrame = requestAnimationFrame(() => {
      const host = this.element?.closest<HTMLElement>('.task-container,mat-dialog-content');
      const form = this.element?.closest('form');
      if (!host || !form) return;
      const bounds = host.getBoundingClientRect();
      const box = form.getBoundingClientRect();
      const bottom = Math.min(bounds.bottom, window.innerHeight - 12);
      if (box.bottom > bottom) host.scrollTop += box.bottom - bottom + 12;
      else if (box.top < bounds.top) host.scrollTop -= bounds.top - box.top + 12;
    });
  }
  ngOnDestroy() {
    if (this.revealFrame !== undefined) cancelAnimationFrame(this.revealFrame);
  }
  text = '';
  busy = false;
  error = '';
  selected = 0;
  literal = new Set<EntryField>();
  private reference = new Date();
  private parsedKey = '';
  private parsed: TaskDraft;
  get draft() {
    const key = JSON.stringify([
      this.text,
      this.sections.map((section) => [section.id, section.content]),
      this.reference.toISOString(),
      [...this.literal],
    ]);
    if (key !== this.parsedKey) {
      this.parsed = parseTaskEntry(this.text, this.sections, this.reference, this.literal);
      this.parsedKey = key;
    }
    return this.parsed;
  }
  get destination() {
    return this.sections.find((item) => item.id === this.draft.parentId)?.content ?? this.context;
  }
  get token() {
    return /(?:^|\s)([@/])([^\s]*)$/.exec(this.text);
  }
  get suggestionKind() {
    return this.token?.[1];
  }
  get suggestions() {
    const token = this.token;
    if (!token) return [];
    const choices = token[1] === '@' ? this.tags : this.sections.map((item) => item.content);
    const matches = choices.filter((item) =>
      item.toLocaleLowerCase().startsWith(token[2].toLocaleLowerCase()),
    );
    if (token[1] === '@' && token[2] && !matches.includes(token[2])) matches.push(token[2]);
    return matches.slice(0, 6);
  }
  change(value: string) {
    this.reference = new Date();
    this.text = value;
    this.selected = 0;
    this.literal.clear();
    this.error = '';
    this.publishState();
    this.reveal();
  }
  accept(value: string) {
    const token = this.token;
    if (!token) return;
    const escaped = /\s/.test(value) ? '"' + value + '"' : value;
    this.text =
      this.text.slice(0, token.index!) +
      (token[0].startsWith(' ') ? ' ' : '') +
      token[1] +
      escaped +
      ' ';
    this.selected = 0;
    this.publishState();
    this.element?.focus({ preventScroll: true });
  }
  makeLiteral(field: EntryField) {
    this.literal.add(field);
    this.publishState();
    this.element?.focus({ preventScroll: true });
  }
  key(event: KeyboardEvent) {
    if (event.isComposing || (event.key === 'Enter' && event.shiftKey)) return;
    if (this.suggestions.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      this.selected =
        (this.selected + (event.key === 'ArrowDown' ? 1 : -1) + this.suggestions.length) %
        this.suggestions.length;
    } else if (
      (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey)) &&
      this.suggestions.length
    ) {
      event.preventDefault();
      this.accept(this.suggestions[this.selected] ?? this.suggestions[0]);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      void this.submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!this.busy) this.cancelled.emit();
    }
  }
  async submit() {
    if (this.busy || !this.draft.content) return;
    this.busy = true;
    this.publishState();
    this.error = '';
    try {
      await this.saveTask({ ...this.draft, parentId: this.draft.parentId ?? this.parentId });
      this.text = '';
      this.literal.clear();
      this.publishState();
      this.saved.emit();
      this.element?.focus({ preventScroll: true });
    } catch {
      this.error = 'Could not add task. Your draft is kept; please retry.';
    } finally {
      this.busy = false;
      this.publishState();
    }
  }
}

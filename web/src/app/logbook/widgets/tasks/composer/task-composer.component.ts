import {
  Component,
  ChangeDetectionStrategy,
  computed,
  input,
  signal,
  ElementRef,
  output,
  viewChild,
  afterNextRender,
  OnDestroy,
} from '@angular/core';
import { CdkTextareaAutosize, TextFieldModule } from '@angular/cdk/text-field';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TaskHighlightsComponent } from './highlights/task-highlights.component';
import { TaskPropertiesComponent, TaskProperties } from '../properties/task-properties.component';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';
import { Tasks } from '@model/tasks';
import {
  EntryField,
  EntrySpan,
  taskEntryToken,
  decodeEntryToken,
  spansAtCaret,
  retainLiteralSpans,
  parseTaskEntry,
  TaskDraft,
} from './task-entry';
import { taskTooltipOptions } from '../task-tooltip-options';
import { TaskEntryState } from '../task-drafts';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-task-composer',
  providers: [taskTooltipOptions],
  host: {
    // Firefox can clear :active during focusout while the pointer is still down.
    '(document:pointerdown)': 'setPointerDown(true)',
    '(document:pointerup)': 'setPointerDown(false)',
    '(document:pointercancel)': 'setPointerDown(false)',
    '(window:blur)': 'setPointerDown(false)',
    '(document:click)': 'closeIfEmpty($event)',
    '(focusout)': 'onFocusOut()',
  },
  imports: [
    DatePipe,
    TextFieldModule,
    FormsModule,
    TaskPropertiesComponent,
    TaskHighlightsComponent,
    MatIcon,
    MatTooltip,
  ],
  templateUrl: './task-composer.component.html',
  styleUrl: './task-composer.component.scss',
})
export class TaskComposerComponent implements OnDestroy {
  private static sequence = 0;
  readonly uid = ++TaskComposerComponent.sequence;

  readonly parentId = input<string>();
  readonly bookId = input<string>();
  private readonly properties = viewChild(TaskPropertiesComponent);
  readonly context = input('No section');
  readonly isSubtask = input(false);
  readonly label = input('New task');
  readonly autofocus = input(true);
  readonly sections = input<Tasks[]>([]);
  readonly tags = input<string[]>([]);
  readonly saveTask = input<(draft: TaskDraft) => Promise<void>>();
  readonly entryState = input(new TaskEntryState());
  readonly editBusy = input(false);
  readonly readOnly = input(false);
  readonly editing = input(false);

  readonly cancelled = output<'cancel' | 'blur'>();
  readonly editSubmitted = output<void>();

  private readonly autosize = viewChild(CdkTextareaAutosize);
  private readonly entry = viewChild<ElementRef<HTMLTextAreaElement>>('entry');

  private pointerDown = false;
  private sizeObserver?: ResizeObserver;
  private revealFrame?: number;

  readonly selected = signal(0);
  private readonly caret = signal(0);
  private readonly suggestionsDismissed = signal(true);

  readonly busy = computed(() => this.editBusy() || this.entryState().saving());
  readonly text = computed(() => this.entryState().value().text);
  readonly error = computed(() => this.entryState().error());

  protected readonly submitLabel = computed(() => {
    if (this.editing()) return this.busy() ? 'Saving…' : 'Save';
    return this.busy() ? 'Adding…' : 'Add task';
  });

  private readonly parsed = computed(() => {
    const { text, reference, literal } = this.entryState().value();
    return parseTaskEntry(text, this.sections(), reference, literal, this.entryState().date());
  });

  readonly dateSuggestion = computed(() => this.parsed().suggestion);
  protected readonly dateFormat = computed(() => {
    const date = this.dateSuggestion();
    const day = new Date(date.dueAt).toDateString();
    const reference = new Date(this.entryState().value().reference);
    let format = 'EEE, d MMM';
    if (day === reference.toDateString()) format = "'Today'";
    reference.setDate(reference.getDate() + 1);
    if (day === reference.toDateString()) format = "'Tomorrow'";
    return date.dueHasTime ? format + ', HH:mm' : format;
  });

  readonly highlighted = computed(() => this.parsed().highlighted);
  readonly draft = computed(() => {
    const state = this.entryState();
    const draft = this.parsed().draft;
    const parentId = draft.parentId ?? state.sectionId();
    return {
      ...draft,
      tags: [...new Set([...draft.tags, ...state.tags()])],
      ...(parentId && { parentId }),
    };
  });

  protected readonly typedSection = computed(() => !!this.parsed().draft.parentId);

  changeProperties(patch: TaskProperties) {
    if (this.busy() || this.readOnly()) return;
    const state = this.entryState();
    if ('dueAt' in patch) {
      if (patch.dueAt) state.date.set({ dueAt: patch.dueAt, dueHasTime: !!patch.dueHasTime });
      else state.clearDate();
    }
    if (patch.tags) {
      state.removeWords(this.highlighted().filter((span) => span.field === 'tags'));
      state.tags.set(patch.tags);
    }
    if (patch.parentId) {
      state.removeWords(this.highlighted().filter((span) => span.field === 'section'));
      state.sectionId.set(patch.parentId === this.parentId() ? undefined : patch.parentId);
    }
    this.suggestionsDismissed.set(true);
    this.focus();
  }

  readonly token = computed(() => {
    if (this.caret() < this.text().length && !/\s/.test(this.text()[this.caret()])) return null;
    const token = /(?:^|\s)([#/])([^\s]*)$/.exec(this.text().slice(0, this.caret()));
    // "#3" or "issue #12" is plain text. Only a letter or a quote starts a tag.
    if (token?.[1] === '#' && token[2] && !/^[\p{L}"]/u.test(token[2])) return null;
    return token;
  });

  readonly suggestionKind = computed(() => this.token()?.[1]);

  readonly suggestions = computed(() => {
    const token = this.token();
    if (this.suggestionsDismissed() || this.busy() || !token) return [];
    const typed = decodeEntryToken(token[2]);
    const choices = token[1] === '#' ? this.tags() : this.sections().map((item) => item.content);
    const matches = choices.filter((item) =>
      item.toLocaleLowerCase().startsWith(typed.toLocaleLowerCase()),
    );
    if (token[1] === '#' && typed && !matches.includes(typed)) matches.push(typed);
    return matches.slice(0, 6);
  });

  constructor() {
    afterNextRender(() => {
      const element = this.element;
      if (!element) return;
      if (this.autofocus()) this.focus();
      if (typeof ResizeObserver === 'undefined') return;
      let width = 0;
      this.sizeObserver = new ResizeObserver(([entry]) => {
        if (entry.contentRect.width === width) return;
        width = entry.contentRect.width;
        this.autosize()?.resizeToFitContent(true);
        if (element === document.activeElement) this.reveal();
      });
      this.sizeObserver.observe(element);
    });
  }

  ngOnDestroy() {
    this.sizeObserver?.disconnect();
    if (this.revealFrame !== undefined) cancelAnimationFrame(this.revealFrame);
  }

  private get element() {
    return this.entry()?.nativeElement;
  }

  get hasFocus() {
    return !!this.element?.form?.contains(document.activeElement);
  }

  protected setPointerDown(down: boolean) {
    this.pointerDown = down;
  }

  onFocusOut() {
    // Let the document click land before removing a form above its target.
    if (!this.pointerDown) requestAnimationFrame(() => this.closeIfEmpty());
  }

  closeIfEmpty(event?: MouseEvent) {
    const form = this.element?.form;
    if (
      !form?.isConnected ||
      this.pointerDown ||
      this.busy() ||
      this.entryState().hasDraft() ||
      this.properties()?.pickerOpen() ||
      this.hasFocus
    )
      return;
    if (!event || !event.composedPath().includes(form)) this.cancelled.emit('blur');
  }

  focus() {
    this.element?.focus({ preventScroll: true });
    this.reveal();
  }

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

  caretMoved() {
    if (
      this.element?.selectionStart !== this.caret() ||
      this.element?.selectionEnd !== this.caret()
    )
      this.suggestionsDismissed.set(true);
  }

  change(value: string, caret = value.length) {
    this.caret.set(caret);
    const state = this.entryState();
    const { text, literal } = state.value();
    state.value.set({
      text: value,
      literal: retainLiteralSpans(text, value, literal),
      reference: new Date(),
    });
    this.selected.set(0);
    this.suggestionsDismissed.set(false);
    state.error.set('');
    this.reveal();
  }

  accept(value: string) {
    const token = this.token();
    if (!token) return;
    const escaped = taskEntryToken(value, token[1] === '#' ? 'tags' : 'section');
    const suffix = this.text().slice(this.caret());
    const prefix = this.text().slice(0, this.caret() - token[2].length) + escaped;
    const space = suffix ? '' : ' ';
    const position = prefix.length + (suffix.startsWith(' ') ? 1 : space.length);
    this.change(prefix + space + suffix, position);
    this.suggestionsDismissed.set(true);
    if (this.element) {
      this.element.value = this.text();
      this.element.focus({ preventScroll: true });
      this.element.setSelectionRange(position, position);
    }
  }

  editDescription() {
    const lineBreak = this.text().indexOf('\n');
    if (lineBreak < 0) this.change(this.text() + '\n');
    const start = lineBreak < 0 ? this.text().length : lineBreak + 1;
    // An editor opened from details may still be waiting for the initial ngModel write.
    this.element.value = this.text();
    this.focus();
    this.element.setSelectionRange(start, start);
  }

  keepTagLiteral(tag: string) {
    this.entryState().tags.update((tags) => tags.filter((item) => item !== tag));
    this.keepLiteral(
      this.highlighted().filter((span) => span.field === 'tags' && span.tag === tag),
    );
  }

  confirmDate() {
    const suggestion = this.dateSuggestion();
    if (!suggestion || this.busy() || this.readOnly()) return;
    this.entryState().confirm(suggestion);
    this.suggestionsDismissed.set(true);
    this.focus();
  }

  makeLiteral(field: EntryField) {
    if (field === 'date' && this.entryState().date()) {
      this.entryState().clearDate();
      this.focus();
      return;
    }
    this.keepLiteral(this.highlighted().filter((span) => span.field === field));
  }

  private keepLiteral(spans: EntrySpan[]) {
    this.entryState().value.update((value) => ({
      ...value,
      literal: [...value.literal, ...spans],
    }));
    this.suggestionsDismissed.set(true);
    this.element?.focus({ preventScroll: true });
  }

  key(event: KeyboardEvent) {
    if (event.isComposing || (event.key === 'Enter' && event.shiftKey)) return;
    const options = this.suggestions();
    if (options.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      this.selected.set(
        (this.selected() + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length,
      );
    } else if (
      (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey)) &&
      options.length
    ) {
      event.preventDefault();
      this.accept(options[this.selected()] ?? options[0]);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      void this.submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (this.busy() || event.repeat) return;
      if (options.length) {
        this.suggestionsDismissed.set(true);
        return;
      }
      if (this.dateSuggestion()) {
        this.makeLiteral('date');
        return;
      }
      const spans = spansAtCaret(
        this.highlighted(),
        this.element?.selectionStart ?? this.text().length,
      );
      if (spans.length) this.keepLiteral(spans);
      else this.cancelled.emit('cancel');
    }
  }

  async submit() {
    if (this.busy() || this.readOnly() || !this.draft().content) return;
    // Focus before disabling the submit button. A save that finishes later
    // must not reclaim focus from another editor.
    this.element?.focus({ preventScroll: true });
    if (this.editing()) {
      this.editSubmitted.emit();
      return;
    }
    const state = this.entryState();
    state.saving.set(true);
    state.error.set('');
    try {
      const save = this.saveTask();
      if (!save) throw new Error('Missing task save handler');
      await save({
        ...this.draft(),
        parentId: this.draft().parentId ?? this.parentId(),
      });
      state.reset();
    } catch {
      state.error.set('Could not add task. Your draft is kept. Please retry.');
    } finally {
      state.saving.set(false);
    }
    if (this.entryState() === state) this.closeIfEmpty();
  }
}

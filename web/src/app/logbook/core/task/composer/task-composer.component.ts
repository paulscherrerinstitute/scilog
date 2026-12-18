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
import { FormsModule } from '@angular/forms';
import { TaskHighlightsComponent } from './highlights/task-highlights.component';
import { TaskPreviewComponent } from './preview/task-preview.component';
import { MatIcon } from '@angular/material/icon';
import { Tasks } from '@model/tasks';
import {
  EntryField,
  EntrySpan,
  TextRange,
  taskEntryToken,
  spansAtCaret,
  retainLiteralSpans,
  parseTaskEntry,
  TaskDraft,
} from './task-entry';

// Keep one draft across composer remounts when the dashboard grouping changes.
export class TaskEntryState {
  readonly saving = signal(false);
  readonly error = signal('');
  readonly value;
  constructor(text = '', literal: TextRange[] = [], reference = new Date()) {
    this.value = signal({ text, literal, reference });
  }
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-task-composer',
  host: {
    // Wait for the click to land before removing a form above its target.
    '(document:click)': 'closeIfEmpty($event)',
    '(focusout)': 'onFocusOut()',
  },
  imports: [TextFieldModule, FormsModule, TaskPreviewComponent, TaskHighlightsComponent, MatIcon],
  templateUrl: './task-composer.component.html',
  styleUrl: './task-composer.component.scss',
})
export class TaskComposerComponent implements OnDestroy {
  private static sequence = 0;
  readonly uid = ++TaskComposerComponent.sequence;
  readonly parentId = input<string>();
  readonly context = input('No section');
  readonly isSubtask = input(false);
  readonly label = input('New task');
  readonly autofocus = input(true);
  readonly sections = input<Tasks[]>([]);
  readonly tags = input<string[]>([]);
  readonly saveTask = input<(draft: TaskDraft) => Promise<void>>();
  readonly entryState = input(new TaskEntryState());
  readonly editBusy = input(false);
  readonly busy = computed(() => {
    return this.editBusy() || this.entryState().saving();
  });
  readonly text = computed(() => {
    return this.entryState().value().text;
  });
  readonly error = computed(() => {
    return this.entryState().error();
  });
  readonly cancelled = output<'cancel' | 'blur'>();
  onFocusOut() {
    // A pointer press can blur the field before the user releases the button.
    // In that case the click handler owns dismissal.
    if (!document.documentElement.matches(':active')) {
      requestAnimationFrame(() => this.closeIfEmpty());
    }
  }
  get hasFocus() {
    return !!this.element?.form?.contains(document.activeElement);
  }

  closeIfEmpty(event?: MouseEvent) {
    const form = this.element?.form;
    if (!form?.isConnected || this.busy() || this.text().trim() || this.hasFocus) return;
    if (!event || !event.composedPath().includes(form)) this.cancelled.emit('blur');
  }

  private readonly autosize = viewChild(CdkTextareaAutosize);
  private readonly entry = viewChild<ElementRef<HTMLTextAreaElement>>('entry');
  private get element() {
    return this.entry()?.nativeElement;
  }
  private sizeObserver?: ResizeObserver;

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
  focus() {
    this.element?.focus({ preventScroll: true });
    this.reveal();
  }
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
    this.sizeObserver?.disconnect();
    if (this.revealFrame !== undefined) cancelAnimationFrame(this.revealFrame);
  }
  readonly readOnly = input(false);
  readonly editing = input(false);
  readonly editSubmitted = output<void>();
  readonly selected = signal(0);
  private readonly caret = signal(0);
  private readonly suggestionsDismissed = signal(true);
  private readonly parsed = computed(() => {
    const { text, reference, literal } = this.entryState().value();
    const highlighted: EntrySpan[] = [];
    const draft = parseTaskEntry(text, this.sections(), reference, literal, highlighted);
    return { draft, highlighted };
  });
  readonly highlighted = computed(() => {
    return this.parsed().highlighted;
  });
  readonly draft = computed(() => {
    return this.parsed().draft;
  });
  readonly destination = computed(() => {
    return (
      this.sections().find((item) => item.id === this.draft().parentId)?.content ?? this.context()
    );
  });
  readonly token = computed(() => {
    if (this.caret() < this.text().length && !/\s/.test(this.text()[this.caret()])) return null;
    return /(?:^|\s)([@/])([^\s]*)$/.exec(this.text().slice(0, this.caret()));
  });
  readonly suggestionKind = computed(() => {
    return this.token()?.[1];
  });
  readonly suggestions = computed(() => {
    const token = this.token();
    if (this.suggestionsDismissed() || this.busy() || !token) return [];
    const choices = token[1] === '@' ? this.tags() : this.sections().map((item) => item.content);
    const matches = choices.filter((item) =>
      item.toLocaleLowerCase().startsWith(token[2].toLocaleLowerCase()),
    );
    if (token[1] === '@' && token[2] && !matches.includes(token[2])) matches.push(token[2]);
    return matches.slice(0, 6);
  });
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
    const escaped = taskEntryToken(value, token[1] === '@' ? 'tags' : 'section');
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
  keepTagLiteral(tag: string) {
    this.keepLiteral(
      this.highlighted().filter((span) => {
        if (span.field !== 'tags') return false;
        const token = this.text().slice(span.start + 1, span.end);
        return token === taskEntryToken(tag, 'tags');
      }),
    );
  }
  makeLiteral(field: EntryField) {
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
      state.value.set({ text: '', literal: [], reference: new Date() });
    } catch {
      state.error.set('Could not add task. Your draft is kept. Please retry.');
    } finally {
      state.saving.set(false);
    }
    this.closeIfEmpty();
  }
}

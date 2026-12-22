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
import { matchingTags } from '@shared/tag-suggestions';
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

type EntryOption =
  | { kind: 'tag'; key: string; name: string }
  | { kind: 'section'; key: string; name: string; id: string };
type EntryChoice = EntryOption | { kind: 'date'; key: 'date' };

const DATE: EntryChoice = { kind: 'date', key: 'date' };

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

  /** The key of the highlighted choice, '' for the text, null for the default. */
  private readonly selected = signal<string | null>(null);
  private readonly caret = signal(0);
  private readonly suggestionsDismissed = signal(true);
  /** Where the caret was when the arrow keys last moved the highlight. */
  private highlightCaret = 0;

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
    this.selected.set(null);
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

  /** The tags or sections that match the typed word. Sections are told apart by id. */
  readonly options = computed<EntryOption[]>(() => {
    const token = this.token();
    if (this.suggestionsDismissed() || this.busy() || !token) return [];
    const typed = decodeEntryToken(token[2]);
    const starts = (name: string) => name.toLocaleLowerCase().startsWith(typed.toLocaleLowerCase());
    if (token[1] === '/') {
      return this.sections()
        .filter((section) => starts(section.content))
        .slice(0, 6)
        .map(({ id, content }) => ({ kind: 'section', key: 'section:' + id, name: content, id }));
    }
    const matches = matchingTags(this.tags(), typed);
    // Keep a row for creating the typed tag, however many others match.
    const names =
      typed && !matches.includes(typed) ? [...matches.slice(0, 5), typed] : matches.slice(0, 6);
    return names.map((name) => ({ kind: 'tag', key: 'tag:' + name, name }));
  });

  readonly suggestions = computed(() => this.options().map((option) => option.name));

  /** Tag or section suggestions first, then the date suggestion. */
  readonly choices = computed<EntryChoice[]>(() => {
    const date = this.dateSuggestion() && !this.busy() && !this.readOnly();
    return date ? [...this.options(), DATE] : this.options();
  });

  /** -1 keeps the text active. A tag or section list highlights its first entry. */
  readonly active = computed(() => {
    const selected = this.selected();
    const index = this.choices().findIndex((choice) => choice.key === selected);
    if (selected === '' || index >= 0) return index;
    return this.options().length ? 0 : -1;
  });

  readonly dateActive = computed(() => this.choices()[this.active()] === DATE);

  protected readonly activeOption = computed(() => {
    const index = this.active();
    if (index < 0) return null;
    return this.dateActive()
      ? `task-entry-date-${this.uid}`
      : `task-entry-option-${this.uid}-${index}`;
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
    const caret = this.dateActive() ? this.highlightCaret : this.caret();
    if (this.element?.selectionStart !== caret || this.element?.selectionEnd !== caret) {
      // Moving the caret returns to the text, so Enter saves it as typed.
      this.suggestionsDismissed.set(true);
      this.selected.set(null);
    }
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
    this.selected.set(null);
    this.suggestionsDismissed.set(false);
    state.error.set('');
    this.reveal();
  }

  accept(option: EntryOption) {
    const token = this.token();
    if (!token) return;
    const state = this.entryState();
    const suffix = this.text().slice(this.caret());
    const start = this.caret() - token[2].length;
    let text: string;
    let position: number;
    const byId = option.kind === 'section' && this.sharesName(option);
    if (byId) {
      // Typed text would name the first section of that name, so keep the choice by id.
      const before = this.text().slice(0, start - 1);
      const after = before.endsWith(' ') || !before ? suffix.replace(/^ /, '') : suffix;
      text = before + after;
      position = before.length;
      state.sectionId.set(option.id === this.parentId() ? undefined : option.id);
    } else {
      const field = option.kind === 'tag' ? 'tags' : 'section';
      const prefix = this.text().slice(0, start) + taskEntryToken(option.name, field);
      const space = suffix ? '' : ' ';
      text = prefix + space + suffix;
      position = prefix.length + (suffix.startsWith(' ') ? 1 : space.length);
    }
    this.change(text, position);
    if (byId) {
      // A section typed elsewhere in the text would win over the chosen one.
      const typed = this.highlighted().filter((span) => span.field === 'section');
      state.removeWords(typed.filter((span) => span.start >= position));
      const tail = Math.max(0, this.text().length - position);
      state.removeWords(typed.filter((span) => span.start < position));
      position = this.text().length - tail;
      this.caret.set(position);
    }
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

  private sharesName(option: EntryOption) {
    const name = option.name.toLocaleLowerCase();
    return this.sections().filter((item) => item.content.toLocaleLowerCase() === name).length > 1;
  }

  key(event: KeyboardEvent) {
    if (event.isComposing || (event.key === 'Enter' && event.shiftKey)) return;
    const options = this.options();
    const choices = this.choices();
    const active = this.active();
    if (this.movesHighlight(event)) {
      event.preventDefault();
      // A held key stops at the edge of the text instead of switching the date on and off.
      if (event.repeat && !options.length) return;
      this.highlightCaret = this.element?.selectionStart ?? 0;
      // The text is one more stop in the cycle, so ArrowUp at the top returns to it.
      const stops = choices.length + 1;
      const next = (active + 1 + (event.key === 'ArrowDown' ? 1 : -1) + stops) % stops;
      this.selected.set(next ? choices[next - 1].key : '');
    } else if ((event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey)) && active >= 0) {
      event.preventDefault();
      if (this.dateActive()) this.confirmDate();
      else this.accept(options[active]);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      void this.submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (this.busy() || event.repeat) return;
      if (options.length || active >= 0) {
        // Dismiss the highlighted date or the open list and return to the text,
        // so Enter saves the text as typed.
        if (this.dateActive()) this.makeLiteral('date');
        this.suggestionsDismissed.set(true);
        this.selected.set('');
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

  private movesHighlight(event: KeyboardEvent) {
    if (!['ArrowDown', 'ArrowUp'].includes(event.key) || !this.choices().length) return false;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
    if (this.suggestions().length || this.active() >= 0) return true;
    // Only a date suggestion is shown. Keep the arrows for moving the caret, also
    // between the rows of a wrapped line. Take ArrowDown only at the end of the
    // text and ArrowUp only at the start, where the caret cannot move.
    const element = this.element;
    if (!element || element.selectionStart !== element.selectionEnd) return false;
    return element.selectionEnd === (event.key === 'ArrowDown' ? element.value.length : 0);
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

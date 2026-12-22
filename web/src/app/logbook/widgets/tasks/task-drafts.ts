import { Injectable, signal, WritableSignal } from '@angular/core';
import { Tasks } from '@model/tasks';
import {
  literalTaskWords,
  retainLiteralSpans,
  parseTaskEntry,
  taskEntryText,
  TaskDraft,
  TextRange,
} from './composer/task-entry';
import { DateSuggestion, TaskDate } from './composer/task-date';

interface EntryText {
  text: string;
  literal: TextRange[];
  reference: Date;
}

export class TaskEntryState {
  readonly date = signal<TaskDate | undefined>(undefined);
  private restore?: { before: EntryText; after: string; spans: TextRange[]; literal: TextRange[] };
  readonly tags = signal<string[]>([]);
  readonly sectionId = signal<string | undefined>(undefined);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly value: WritableSignal<EntryText>;

  constructor(text = '', literal: TextRange[] = [], reference = new Date()) {
    this.value = signal({ text, literal, reference });
  }

  removeWords(spans: TextRange[]) {
    if (!spans.length) return;
    const before = this.value();
    let { text, literal } = before;
    // Work from the right to preserve the offsets of earlier words.
    for (const span of [...spans].reverse()) {
      let { start, end } = span;
      if (text[end] === ' ') end++;
      else if (text[start - 1] === ' ') start--;
      const next = text.slice(0, start) + text.slice(end);
      literal = retainLiteralSpans(text, next, literal);
      text = next;
    }
    this.value.set({ ...before, text, literal });
  }

  confirm({ dueAt, dueHasTime, spans }: DateSuggestion) {
    const before = this.value();
    this.removeWords(spans);
    const { text, literal } = this.value();
    this.restore = { before, after: text, spans, literal };
    this.date.set({ dueAt, dueHasTime });
  }

  clearDate() {
    this.date.set(undefined);
    if (!this.restore) return;
    const { before, after, spans, literal } = this.restore;
    this.restore = undefined;
    const current = this.value();
    if (current.text === after && current.literal === literal) {
      this.value.set({ ...before, literal: [...before.literal, ...spans] });
      return;
    }
    // Preserve intervening edits when the original insertion point may have moved.
    const words = spans.map(({ start, end }) => before.text.slice(start, end)).join(' ');
    const text = current.text + (current.text && !/\s$/.test(current.text) ? ' ' : '') + words;
    const range = { start: text.length - words.length, end: text.length };
    this.value.set({ ...current, text, literal: [...current.literal, range] });
  }

  hasDraft() {
    return !!(this.value().text.trim() || this.date() || this.tags().length || this.sectionId());
  }

  reset() {
    this.tags.set([]);
    this.sectionId.set(undefined);
    this.restore = undefined;
    this.date.set(undefined);
    this.value.set({ text: '', literal: [], reference: new Date() });
  }
}

export class TaskEditState extends TaskEntryState {
  readonly original: TaskDraft;
  private readonly initial;

  constructor(task: Tasks, sections: Tasks[]) {
    const text = taskEntryText(task);
    const literal = literalTaskWords(task.content);
    const now = new Date();
    super(text, literal, now);
    if (task.dueAt) this.date.set({ dueAt: task.dueAt, dueHasTime: task.dueHasTime });
    this.original = parseTaskEntry(text, sections, now, literal, this.date()).draft;
    this.initial = this.value();
  }

  changed() {
    const { text, literal } = this.value();
    if (this.tags().length || this.sectionId()) return true;
    if (
      this.date()?.dueAt !== this.original.dueAt ||
      this.date()?.dueHasTime !== this.original.dueHasTime
    )
      return true;
    if (text !== this.initial.text || literal.length !== this.initial.literal.length) return true;
    return literal.some(({ start, end }, i) => {
      const original = this.initial.literal[i];
      return start !== original.start || end !== original.end;
    });
  }
}

// Membership is reactive so a remounted row can resume an editor, including a pending save.
class Drafts<T> {
  private readonly entries = signal(new Map<string, T>());

  get(id: string) {
    return this.entries().get(id);
  }

  open(id: string, create: () => T) {
    if (this.entries().has(id)) return;
    const draft = create();
    this.entries.update((items) => new Map(items).set(id, draft));
  }

  remove(id: string) {
    if (!this.entries().has(id)) return;
    const next = new Map(this.entries());
    next.delete(id);
    this.entries.set(next);
  }

  some(predicate: (entry: T) => boolean) {
    for (const entry of this.entries().values()) {
      if (predicate(entry)) return true;
    }
    return false;
  }

  clear() {
    this.entries.set(new Map());
  }
}

class TaskEditors {
  readonly additions = new Drafts<TaskEntryState>();
  readonly edits = new Drafts<TaskEditState>();

  hasDraft() {
    return (
      this.additions.some((entry) => entry.hasDraft()) || this.edits.some((edit) => edit.changed())
    );
  }
}

/** Owned by one Tasks widget. The details dialog uses the same lifetime but independent editors. */
@Injectable()
export class TaskDrafts {
  readonly panel = new TaskEditors();
  readonly details = new TaskEditors();
  readonly sectionTitles = new Drafts<{ original: string; text: WritableSignal<string> }>();

  private readonly editors = [
    this.panel.additions,
    this.panel.edits,
    this.details.additions,
    this.details.edits,
    this.sectionTitles,
  ];

  hasDraft() {
    return (
      this.panel.hasDraft() ||
      this.details.hasDraft() ||
      this.sectionTitles.some((title) => title.text() !== title.original)
    );
  }

  discard(ids: string[]) {
    for (const editor of this.editors) {
      for (const id of ids) editor.remove(id);
    }
  }

  clear() {
    for (const editor of this.editors) editor.clear();
  }
}

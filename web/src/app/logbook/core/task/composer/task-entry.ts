import { casual, type ParsedResult } from 'chrono-node/en';
import { Tasks } from '@model/tasks';

export interface TaskDraft {
  content: string;
  tags: string[];
  dueAt?: string;
  dueHasTime?: boolean;
  parentId?: string;
}
export function subtaskFromDraft(parent: Tasks, draft: TaskDraft): Tasks {
  return {
    ...draft,
    parentId: draft.parentId ?? parent.id,
    snippetType: 'task',
    isDone: false,
    isPrivate: parent.isPrivate,
  };
}

export type EntryField = 'date' | 'tags' | 'section';
export interface TextRange {
  start: number;
  end: number;
}
export interface EntrySpan extends TextRange {
  field: EntryField;
}

/** Existing content is literal independently of whether NLP can recognize its dates. */
export function literalTaskWords(text: string): TextRange[] {
  return [...text.matchAll(/\S+/g)].map((match) => ({
    start: match.index!,
    end: match.index! + match[0].length,
  }));
}

export function taskEntryToken(value: string, field: 'tags' | 'section'): string {
  const plain =
    field === 'tags' ? /^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u.test(value) : /^[^\s/"\\]+$/.test(value);
  return plain ? value : JSON.stringify(value);
}

function quotedToken(value: string): string | undefined {
  try {
    return JSON.parse('"' + value + '"') as string;
  } catch {
    return undefined;
  }
}

/** Recognized spans are in document order, regardless of which parser matched first. */
export function spansAtCaret(spans: EntrySpan[], caret: number): EntrySpan[] {
  const match = spans.find((span) => span.start <= caret && caret <= span.end) ?? spans.at(-1);
  if (!match) return [];
  // A single due date may straddle a tag or section. Dismiss both parts together.
  return match.field === 'date' ? spans.filter((span) => span.field === 'date') : [match];
}

/** Track literal words across edits to the surrounding text. */
export function retainLiteralSpans<T extends TextRange>(
  previous: string,
  next: string,
  spans: T[],
): T[] {
  if (!spans.length || previous === next) return spans;
  let prefix = 0;
  while (prefix < previous.length && previous[prefix] === next[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < Math.min(previous.length, next.length) - prefix &&
    previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]
  )
    suffix++;
  const shift = next.length - previous.length;
  return spans.flatMap((span) => {
    if (span.end <= prefix) return [span];
    if (span.start >= previous.length - suffix)
      return [{ ...span, start: span.start + shift, end: span.end + shift }];
    return [];
  });
}

// Chrono can merge "tomorrow at 5 bar" into one date. Hide ambiguous
// numbers before parsing, keeping offsets intact for the editor highlights.
function maskNonDates(text: string): string {
  const blank = (value: string) => ' '.repeat(value.length);
  return text
    .replace(/(?:^|\s)\/[^\s]+|\b[^\s]+@[^\s]+\.[^\s]+/g, blank)
    .replace(/(?<![\d/])\d{1,2}\/\d{1,2}(?![\d/])/g, blank)
    .replace(/\bat\s+\d{1,2}\b(?!:\d|\s*[ap]\.?m\b)/gi, blank);
}

const bareWeekday = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/i;

function isScheduleCandidate({ text, start }: ParsedResult): boolean {
  if (/\b(today|tomorrow|tonight)\b/i.test(text)) return true;
  if (/\d{1,2}:\d{2}|\d\s*[ap]\.?m\b/i.test(text)) return true;

  // A bare "m" can mean metres. Use "min" or "minutes" for a delay.
  if (/^in\s/i.test(text)) return !/(?:\s|\d)m\b/i.test(text);
  if (bareWeekday.test(text)) return true;
  if (start.isCertain('weekday') && /^(on|next|this)\s/i.test(text)) return true;

  if (!start.isCertain('month') || !start.isCertain('day')) return false;
  return (
    /\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}\/\d{1,2}\/\d{4}/.test(text) ||
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i.test(text)
  );
}

function findSchedule(text: string, now: Date) {
  if (/\b(every|daily|weekly|monthly)\b/i.test(text)) return;
  const dateText = maskNonDates(text);
  const candidates = casual.parse(dateText, now, { forwardDate: true }).filter(isScheduleCandidate);
  // Count all weekdays before checking position, so "Monday or Friday" stays literal.
  if (candidates.length !== 1 || candidates[0].end) return;

  const [result] = candidates;
  const end = result.index + result.text.length;
  const deadline = /\bby\s+$/i.exec(text.slice(0, result.index));
  if (bareWeekday.test(result.text) && !deadline && text.slice(end).trim()) return;
  return { start: deadline?.index ?? result.index, end, dateText, components: result.start };
}

export function parseTaskEntry(
  text: string,
  sections: Tasks[] = [],
  now = new Date(),
  literal: readonly (TextRange | EntrySpan)[] = [],
  recognized: EntrySpan[] = [],
): TaskDraft {
  const ranges: [number, number][] = [];
  const take = (field: EntryField, start: number, end: number) => {
    recognized.push({ field, start, end });
    ranges.push([start, end]);
  };
  const source = text
    .split('')
    .map((char, index) =>
      literal.some((span) => index >= span.start && index < span.end) ? ' ' : char,
    )
    .join('');
  const draft: TaskDraft = { content: '', tags: [] };

  // Lex both metadata kinds together so quoted contents cannot become another token.
  const metadata: [number, number][] = [];
  for (const match of source.matchAll(
    /(?:^|\s)(?:@(?:"((?:\\.|[^"\\\r\n])*)"|([\p{L}\p{N}][\p{L}\p{N}_-]*))|\/(?:"((?:\\.|[^"\\\r\n])*)"|([^\s/]+)))(?=\s|$)/gu,
  )) {
    const start = match.index! + match[0].search(/\S/);
    const end = match.index! + match[0].length;
    metadata.push([start, end]);
    if (match[1] !== undefined || match[2] !== undefined) {
      const tag = match[1] === undefined ? match[2] : quotedToken(match[1]);
      if (!tag) continue;
      draft.tags.push(tag);
      take('tags', start, end);
    } else {
      const name = match[3] === undefined ? match[4] : quotedToken(match[3]);
      const section =
        name &&
        sections.find((item) => item.content.toLocaleLowerCase() === name.toLocaleLowerCase());
      if (section) {
        draft.parentId = section.id;
        take('section', start, end);
      }
    }
  }
  draft.tags = [...new Set(draft.tags)];

  // Do not parse dates inside a tag, quoted section, path or email address.
  const plain = source
    .split('')
    .map((char, index) =>
      metadata.some(([start, end]) => index >= start && index < end) ? ' ' : char,
    )
    .join('');
  const schedule = findSchedule(plain, now);
  if (schedule) {
    const { components, dateText, end } = schedule;
    draft.dueAt = components.date().toISOString();
    draft.dueHasTime = components.isCertain('hour');
    // Chrono can join date and time across masked words. Keep those words
    // out of the highlighted spans and the text removed from the title.
    let start = schedule.start;
    for (let i = start; i < end; i++) {
      if (dateText[i] === text[i] && !/[\r\n]/.test(text[i])) continue;
      const part = text.slice(start, i).trimEnd();
      if (part) take('date', start, start + part.length);
      while (i < end && /\s/.test(dateText[i])) i++;
      start = i;
    }
    if (start < end) take('date', start, end);
  }
  recognized.sort((a, b) => a.start - b.start);
  // Remove recognised spans once, preserving the remainder exactly apart from whitespace.
  draft.content = text
    .split('')
    .filter((_, index) => !ranges.some(([start, end]) => index >= start && index < end))
    .join('')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();
  return draft;
}

/** Put metadata back into editable syntax, rather than hiding it in another form. */
export function taskEntryText(task: Tasks): string {
  const parts = [task.content];
  for (const tag of task.tags ?? []) parts.push('@' + taskEntryToken(tag, 'tags'));
  if (task.dueAt) {
    const date = new Date(task.dueAt);
    const pad = (value: number) => String(value).padStart(2, '0');
    parts.push(
      task.dueHasTime
        ? date.toISOString()
        : `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    );
  }
  return parts.join(' ');
}

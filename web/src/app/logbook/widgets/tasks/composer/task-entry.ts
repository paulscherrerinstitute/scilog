import { suggestDate, TaskDate } from './task-date';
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

export type EntrySpan = TextRange &
  ({ field: 'tags'; tag: string } | { field: 'section' | 'date' });

/** Existing content is literal independently of whether NLP can recognize its dates. */
export function literalTaskWords(text: string): TextRange[] {
  return [...text.matchAll(/\S+/g)].map((match) => ({
    start: match.index!,
    end: match.index! + match[0].length,
  }));
}

export function taskEntryToken(value: string, field: 'tags' | 'section'): string {
  const plain =
    field === 'tags' ? /^\p{L}[\p{L}\p{N}_-]*$/u.test(value) : /^[^\s/"\\]+$/.test(value);
  return plain ? value : JSON.stringify(value);
}

function quotedToken(value: string): string | undefined {
  try {
    return JSON.parse('"' + value + '"') as string;
  } catch {
    return undefined;
  }
}

/** The name a typed tag or section stands for, also while its quotes are still open. */
export function decodeEntryToken(raw: string): string {
  if (!raw.startsWith('"')) return raw;
  const body = /^"((?:\\.|[^"\\])*)"?$/.exec(raw)?.[1];
  return body === undefined ? raw.slice(1) : (quotedToken(body) ?? raw.slice(1));
}

/** Recognized spans are in document order, regardless of which parser matched first. */
export function spansAtCaret(spans: EntrySpan[], caret: number): EntrySpan[] {
  const match = spans.find((span) => span.start <= caret && caret <= span.end) ?? spans.at(-1);
  return match ? [match] : [];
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

// Preserve the original indices for the textarea mirror and date suggestions.
function mask(text: string, spans: readonly TextRange[]) {
  const chars = text.split('');
  for (const { start, end } of spans) chars.fill(' ', start, end);
  return chars.join('');
}

export function parseTaskEntry(
  text: string,
  sections: Tasks[] = [],
  now = new Date(),
  literal: readonly TextRange[] = [],
  confirmed?: TaskDate,
) {
  const highlighted: EntrySpan[] = [];
  const source = mask(text, literal);
  const draft: TaskDraft = { content: '', tags: [], ...confirmed };

  // Lex both metadata kinds together so quoted contents cannot become another token.
  // A tag starts with a letter, so issue numbers such as "#12" stay plain text.
  const metadata: TextRange[] = [];
  for (const match of source.matchAll(
    /(?:^|\s)(?:#(?:"((?:\\.|[^"\\\r\n])*)"|(\p{L}[\p{L}\p{N}_-]*))|\/(?:"((?:\\.|[^"\\\r\n])*)"|([^\s/]+)))(?=\s|$)/gu,
  )) {
    const start = match.index! + match[0].search(/\S/);
    const end = match.index! + match[0].length;
    metadata.push({ start, end });
    if (match[1] !== undefined || match[2] !== undefined) {
      const tag = match[1] === undefined ? match[2] : quotedToken(match[1]);
      if (!tag) continue;
      draft.tags.push(tag);
      highlighted.push({ field: 'tags', tag, start, end });
    } else {
      const name = match[3] === undefined ? match[4] : quotedToken(match[3]);
      const section =
        name &&
        sections.find((item) => item.content.toLocaleLowerCase() === name.toLocaleLowerCase());
      if (section) {
        draft.parentId = section.id;
        highlighted.push({ field: 'section', start, end });
      }
    }
  }

  draft.tags = [...new Set(draft.tags)];

  const suggestion = confirmed ? undefined : suggestDate(text, mask(source, metadata), now);
  // Only explicit metadata is removed on save. Suggested dates remain ordinary text.
  draft.content = mask(text, highlighted)
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();

  if (suggestion) highlighted.push(...suggestion.spans);
  highlighted.sort((a, b) => a.start - b.start);
  return { draft, suggestion, highlighted };
}

/** Dates stay in their chip. Only the title and labels belong in the text field. */
export function taskEntryText(task: Tasks): string {
  const parts = [task.content];
  for (const tag of task.tags ?? []) parts.push('#' + taskEntryToken(tag, 'tags'));
  return parts.join(' ');
}

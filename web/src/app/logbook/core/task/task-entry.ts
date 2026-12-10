import { casual } from 'chrono-node/en';
import { Tasks } from '@model/tasks';

export interface TaskDraft {
  content: string;
  tags: string[];
  dueAt?: string;
  dueHasTime?: boolean;
  priority?: number;
  parentId?: string;
}
export type EntryField = 'date' | 'priority' | 'tags' | 'section';

/** Deliberately bounded syntax: numbers/units and unrecognised words remain literal. */
export function parseTaskEntry(
  text: string,
  sections: Tasks[] = [],
  now = new Date(),
  literal = new Set<EntryField>(),
): TaskDraft {
  const ranges: [number, number][] = [];
  const take = (match: RegExpMatchArray) =>
    ranges.push([match.index! + match[0].search(/\S/), match.index! + match[0].length]);
  const draft: TaskDraft = { content: '', tags: [] };
  if (!literal.has('tags')) {
    for (const match of text.matchAll(
      /(?:^|\s)@(?:"([^"\n]+)"|([\p{L}\p{N}][\p{L}\p{N}_-]*))(?=\s|$)/gu,
    )) {
      draft.tags.push(match[1] ?? match[2]);
      take(match);
    }
    draft.tags = [...new Set(draft.tags)];
  }
  if (!literal.has('section')) {
    for (const match of text.matchAll(/(?:^|\s)\/(?:"([^"\n]+)"|([^\s/]+))(?=\s|$)/gu)) {
      const section = sections.find(
        (item) => item.content.toLocaleLowerCase() === (match[1] ?? match[2]).toLocaleLowerCase(),
      );
      if (section) {
        draft.parentId = section.id;
        take(match);
      }
    }
  }
  if (!literal.has('priority')) {
    const match = /(?:^|\s)p([1-4])(?=\s|$)/i.exec(text);
    if (match) {
      draft.priority = Number(match[1]);
      take(match);
    }
  }
  if (!literal.has('date')) {
    // Do not parse dates inside a tag, quoted section, path or email address.
    const plain = text
      .split('')
      .map((char, index) =>
        ranges.some(([start, end]) => index >= start && index < end) ? ' ' : char,
      )
      .join('');
    const protectedRanges: [number, number][] = [];
    for (const match of plain.matchAll(
      /\b\d+(?:\.\d+)?\s*(?:keV|MeV|GeV|eV|mA|µA|uA|nA|pA|mV|kV|MHz|kHz|Hz|mm|cm|nm|µm|um|mbar|hPa|Pa|mT|T|K)\b|(?:^|\s)\/[^\s]+|\b[^\s]+@[^\s]+\.[^\s]+/g,
    )) {
      protectedRanges.push([match.index!, match.index! + match[0].length]);
    }
    const dateText = plain
      .split('')
      .map((char, index) =>
        protectedRanges.some(([start, end]) => index >= start && index < end) ? ' ' : char,
      )
      .join('');
    const results = casual.parse(dateText, now, { forwardDate: true });
    // A due date is a single instant. Ranges and recurrence stay literal until
    // the task model can represent them without silently changing their meaning.
    if (
      results.length === 1 &&
      !results[0].end &&
      !/\b(every|daily|weekly|monthly)\b/i.test(plain)
    ) {
      const result = results[0];
      draft.dueAt = result.start.date().toISOString();
      draft.dueHasTime = result.start.isCertain('hour');
      ranges.push([result.index, result.index + result.text.length]);
    }
  }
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
  for (const tag of task.tags ?? []) parts.push('@' + (/\s/.test(tag) ? '"' + tag + '"' : tag));
  if (task.priority && task.priority < 4) parts.push('p' + task.priority);
  if (task.dueAt) {
    const date = new Date(task.dueAt);
    const pad = (value: number) => String(value).padStart(2, '0');
    parts.push(`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`);
    if (task.dueHasTime) parts.push(`${pad(date.getHours())}:${pad(date.getMinutes())}`);
  }
  return parts.join(' ');
}

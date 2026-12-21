import { casual, type ParsedResult } from 'chrono-node/en';
import type { EntrySpan } from './task-entry';

export interface TaskDate {
  dueAt: string;
  dueHasTime: boolean;
}

export interface DateSuggestion extends TaskDate {
  spans: EntrySpan[];
}

const clock = /\d{1,2}:\d{2}|\d\s*[ap]\.?m\b/i;
const month = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;
const weekday = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/i;

// Filter before Chrono joins "tomorrow" and the number in "20 °C".
const dates = casual.clone();
dates.refiners.unshift({
  refine: (_, results) =>
    results.filter(
      ({ start, text }) => !start.isOnlyTime() || !/\d/.test(text) || clock.test(text),
    ),
});

function isSchedule({ text, start }: ParsedResult) {
  if (/^in\s/i.test(text)) return !/(?:\s|\d)m\b/i.test(text);
  if (clock.test(text) || /\b(today|tomorrow|tonight)\b/i.test(text)) return true;
  if (start.isCertain('weekday')) return weekday.test(text) || /^(on|next|this)\s/i.test(text);
  return (
    start.isCertain('month') &&
    start.isCertain('day') &&
    (/\d{4}[-/]|\/\d{4}/.test(text) || month.test(text))
  );
}

// Normalize only the parser input. Never change offsets into the editor text.
function dateSource(text: string) {
  return text
    .replace(/\S+/g, (word) => {
      if (/^\d{1,4}\/\d{1,2}\/\d{1,4}$/.test(word)) return word;
      if (/[/\\@#]|\.\p{L}+$/u.test(word)) return ' '.repeat(word.length);
      // A signed measurement following a clock would otherwise become its UTC offset.
      return word.replace(/^[+-](?=\d+(?![\d:]))/, '#');
    })
    .trimEnd();
}

function normalizeClocks(text: string) {
  // An explicit "at" stays meaningful as more words are typed. Be conservative
  // with bare decimals before other words, e.g. "14.00 keV".
  return text
    .replace(/\bat\s+(\d{1,2})\.([0-5]\d)(?=\s|$)/gi, (value) => value.replace('.', ':'))
    .replace(
      /(?<!\S)([01]\d|2[0-3])\.([0-5]\d)(?=$|\s+(?:today|tomorrow|tonight|on|next|this|CET|CEST|UTC|GMT)\b)/gi,
      '$1:$2',
    );
}

function dateWords(match: ParsedResult, plain: string, text: string): EntrySpan[] {
  const prefix = /\bby\s+$/i.exec(plain.slice(0, match.index));
  const start = prefix?.index ?? match.index;
  const end = match.index + match.text.trimEnd().length;
  const spans: EntrySpan[] = [];
  // Chrono can join dates across masked tags. Only highlight the date words.
  for (const word of plain.slice(start, end).matchAll(/\S+/g)) {
    const offset = start + word.index;
    const last = spans.at(-1);
    if (last && /^[ \t]*$/.test(text.slice(last.end, offset))) last.end = offset + word[0].length;
    else spans.push({ field: 'date', start: offset, end: offset + word[0].length });
  }
  return spans;
}

export function suggestDate(text: string, source: string, now: Date): DateSuggestion | undefined {
  const plain = dateSource(source);
  if (/\b(every|daily|weekly|monthly)\b/i.test(plain)) return;

  // Chrono accepts a measurement following a named date as a year ("20 December 10 keV").
  const normalized = normalizeClocks(plain).replace(
    /\b(\d{1,2} [a-z]+|[a-z]+ \d{1,2}) (\d{2,4})(?![\d:]|\s*[ap]m\b)/gi,
    (all, date, number) =>
      month.test(date) && !/^(19|20)\d{2}$/.test(number)
        ? date + ' ' + '#'.repeat(number.length)
        : all,
  );
  const matches = dates.parse(normalized, now, { forwardDate: true }).filter(isSchedule);
  if (!matches.length || matches.length > 2 || matches.some((match) => match.end)) return;

  const [first, second] = matches;
  let result = first;
  if (second) {
    // Allow "tomorrow 10 keV at 14:00", but never guess between alternative dates.
    if (
      first.start.isCertain('hour') ||
      !/^at\s/i.test(second.text) ||
      !second.start.isCertain('hour')
    )
      return;
    const combined = dates.parse(first.text + ' ' + second.text, now, { forwardDate: true });
    if (combined.length !== 1 || combined[0].end) return;
    result = combined[0];
  }
  const spans = matches.flatMap((match) => dateWords(match, plain, text));
  return { dueAt: result.date().toISOString(), dueHasTime: result.start.isCertain('hour'), spans };
}

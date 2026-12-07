// Dates the way a logbook needs them: 24 hour clock, the weekday while it still helps, the year
// only when it is not this one.

const TIME = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const DAY_LONG = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const DATE_LONG = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const FULL = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

type DateLike = Date | string | number | null | undefined;

function toDate(value: DateLike): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Whole days between two dates, by calendar day: 0 is today, 1 is yesterday. */
export function daysAgo(value: DateLike, now: Date = new Date()): number | null {
  const date = toDate(value);
  if (!date) return null;
  return Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
}

/** "08:12" */
export function clockTime(value: DateLike): string {
  const date = toDate(value);
  return date ? TIME.format(date) : '';
}

/** "Today", "Yesterday", "Thu 3 Dec", or "3 Dec 2025" for another year. */
export function dayLabel(value: DateLike, now: Date = new Date()): string {
  const date = toDate(value);
  if (!date) return '';
  const days = daysAgo(date, now);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return date.getFullYear() === now.getFullYear() ? DAY.format(date) : DATE.format(date);
}

/** "Today", "Yesterday", "Thursday 3 December", with the year when it is not this one. */
export function dayHeading(value: DateLike, now: Date = new Date()): string {
  const date = toDate(value);
  if (!date) return '';
  const days = daysAgo(date, now);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return date.getFullYear() === now.getFullYear() ? DAY_LONG.format(date) : DATE_LONG.format(date);
}

/** "3 Dec 2026" */
export function calendarDate(value: DateLike): string {
  const date = toDate(value);
  return date ? DATE.format(date) : '';
}

/** Everything, for tooltips: "Thursday 3 December 2026 at 08:12:38". */
export function fullDateTime(value: DateLike): string {
  const date = toDate(value);
  return date ? FULL.format(date) : '';
}

/** "just now", "12 min ago", "3 h ago", "yesterday", "4 days ago", then a date. */
export function timeAgo(value: DateLike, now: Date = new Date()): string {
  const date = toDate(value);
  if (!date) return '';
  const minutes = Math.round((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const days = daysAgo(date, now);
  if (days === 0) return `${Math.round(minutes / 60)} h ago`;
  if (days === 1) return 'yesterday';
  if (days !== null && days < 7) return `${days} days ago`;
  return date.getFullYear() === now.getFullYear()
    ? DAY.format(date).replace(/^\w+ /, '')
    : DATE.format(date);
}

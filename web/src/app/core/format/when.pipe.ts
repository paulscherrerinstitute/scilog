import { Pipe, PipeTransform } from '@angular/core';
import { calendarDate, fullDateTime, timeAgo } from './time';

type DateLike = Date | string | number | null | undefined;

/** "12 min ago", "yesterday", "4 days ago", then a date. Computed when the value arrives. */
@Pipe({ name: 'timeAgo' })
export class TimeAgoPipe implements PipeTransform {
  transform(value: DateLike): string {
    return timeAgo(value);
  }
}

/** "3 Dec 2026" */
@Pipe({ name: 'calendarDate' })
export class CalendarDatePipe implements PipeTransform {
  transform(value: DateLike): string {
    return calendarDate(value);
  }
}

/** "Thursday 3 December 2026 at 08:12:38", for tooltips. */
@Pipe({ name: 'fullDateTime' })
export class FullDateTimePipe implements PipeTransform {
  transform(value: DateLike): string {
    return fullDateTime(value);
  }
}

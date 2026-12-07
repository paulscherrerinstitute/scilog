import { Pipe, PipeTransform } from '@angular/core';
import { calendarDate, fullDateTime, timeAgo } from './time';

type DateLike = Date | string | number | null | undefined;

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

@Pipe({ name: 'fullDateTime' })
export class FullDateTimePipe implements PipeTransform {
  transform(value: DateLike): string {
    return fullDateTime(value);
  }
}

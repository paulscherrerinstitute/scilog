import {
  DestroyRef,
  Injectable,
  Pipe,
  PipeTransform,
  computed,
  inject,
  signal,
} from '@angular/core';
import { calendarDate, fullDateTime, timeAgo } from './time';

type DateLike = Date | string | number | null | undefined;

const CLOCK_STEP_MS = 30_000;

@Injectable({ providedIn: 'root' })
export class Clock {
  readonly now = signal(new Date());

  /** Local calendar day shared by entry timestamps. */
  readonly today = computed(() => new Date(this.now()).setHours(0, 0, 0, 0));

  constructor() {
    const ticking = setInterval(() => this.now.set(new Date()), CLOCK_STEP_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(ticking));
  }
}

@Pipe({ name: 'timeAgo', pure: false })
export class TimeAgoPipe implements PipeTransform {
  private readonly now = inject(Clock).now;

  transform(value: DateLike): string {
    return timeAgo(value, this.now());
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

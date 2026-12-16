import { signal, Signal } from '@angular/core';
import { defer, firstValueFrom, Observable, Subject, takeUntil } from 'rxjs';

interface RangeResource<T> {
  readonly loaded: Signal<boolean>;
  readonly error: Signal<unknown>;
  /** Share an in-flight range. Cancelled or failed reads resolve to an empty page. */
  read(index: number, count: number): Promise<T[]>;
  /** Cancel pending pages and clear errors before switching queries. */
  reset(): void;
}

/** A viewport may need multiple ranges concurrently. Share only identical outstanding reads. */
export function paginatedResource<T>(
  load: (index: number, count: number) => Observable<T[]>,
): RangeResource<T> {
  const cancelled = new Subject<void>();
  const loaded = signal(false);
  const error = signal<unknown>(null);
  let pending = new Map<string, Promise<T[]>>();
  return {
    loaded: loaded.asReadonly(),
    error: error.asReadonly(),
    read(index, count): Promise<T[]> {
      const ranges = pending;
      const key = index + ':' + count;
      const existing = ranges.get(key);
      if (existing) return existing;
      loaded.set(false);
      const result = firstValueFrom(defer(() => load(index, count)).pipe(takeUntil(cancelled)), {
        defaultValue: [] as T[],
      })
        .then(
          (rows) => {
            if (ranges !== pending) return [];
            error.set(null);
            return rows;
          },
          (reason) => {
            if (ranges === pending) error.set(reason);
            return [];
          },
        )
        .finally(() => {
          ranges.delete(key);
          if (ranges === pending && !ranges.size) loaded.set(true);
        });
      ranges.set(key, result);
      return result;
    },
    reset(): void {
      pending = new Map();
      cancelled.next();
      loaded.set(false);
      error.set(null);
    },
  };
}

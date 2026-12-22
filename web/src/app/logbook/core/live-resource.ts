import { inject } from '@angular/core';
import { defer, first, Observable, timer } from 'rxjs';
import { WidgetItemConfig } from '@model/config';
import { ChangeStreamService } from './change-stream.service';

import type { ChangeStreamNotification } from './changestreamnotification.model';

interface LiveUpdates<T> {
  refreshOn?: (event: ChangeStreamNotification) => boolean;
  refresh?: Observable<string>;
  /** Keep the fallback timer and explicit refreshes when the socket reports a terminal error. */
  keepHttpOnSocketError?: boolean;
  load: (id: string) => Observable<T>;
  filter?: WidgetItemConfig['filter'];
  defaultValue: T;
}

// ChangeStreamService retries registration indefinitely. Keep HTTP reads available during a socket outage.
const JOIN_GRACE_MS = 1500;

/** Refresh on registration and matching events, coalescing overlapping requests. */
export function withLiveUpdates<T>(
  options: LiveUpdates<T>,
): (request: { params: string }) => Observable<T> {
  const changes = inject(ChangeStreamService);
  const config: WidgetItemConfig = { general: {}, filter: options.filter ?? {}, view: {} };
  return ({ params: id }) =>
    new Observable<T>((subscriber) => {
      let loading = false;
      let dirty = false;

      // Let a slow read finish even under continuous traffic, then catch up once.
      function refresh(): void {
        if (subscriber.closed) return;
        if (loading) {
          dirty = true;
          return;
        }
        loading = true;
        subscriber.add(
          defer(() => options.load(id))
            .pipe(first())
            .subscribe({
              next: (value) => subscriber.next(value),
              error: (error) => subscriber.error(error),
              complete: () => {
                loading = false;
                if (dirty) {
                  dirty = false;
                  refresh();
                }
              },
            }),
        );
      }

      const fallback = timer(JOIN_GRACE_MS).subscribe(refresh);
      subscriber.add(fallback);
      const onReady = (): void => {
        fallback.unsubscribe();
        refresh();
      };
      subscriber.add(
        changes.getNotification(id, config, { onReady }).subscribe({
          next: (event) => {
            if (!options.refreshOn || options.refreshOn(event)) refresh();
          },
          error: (error) => {
            if (!options.keepHttpOnSocketError) subscriber.error(error);
          },
          complete: () => {
            // The session ended. Clear the previous user's snapshot and cancel any GET.
            subscriber.next(options.defaultValue);
            subscriber.complete();
          },
        }),
      );
      if (options.refresh && !subscriber.closed) {
        subscriber.add(
          options.refresh.subscribe((book) => {
            if (book === id) refresh();
          }),
        );
      }
    });
}

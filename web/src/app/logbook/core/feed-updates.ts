import { tagConditions } from '@shared/tag-filter';
import { catchError, defer, EMPTY, merge, Observable, Subject, auditTime } from 'rxjs';
import { ChangeStreamService } from './change-stream.service';
import { ChangeStreamNotification } from './changestreamnotification.model';
import { WidgetItemConfig } from '@model/config';

/** Forward deltas from each logbook and catch up after a registration gap. */
export function feedUpdates(
  changes: ChangeStreamService,
  config: WidgetItemConfig,
): Observable<ChangeStreamNotification> {
  return defer(() => {
    const { targetId, additionalLogbooks = [] } = config.filter;
    const books = new Set([targetId, ...additionalLogbooks].filter(Boolean));
    const subscription = {
      ...config,
      filter: { ...config.filter, tagConditions: tagConditions(config.filter) },
    };
    const ready = new Subject<ChangeStreamNotification>();
    const streams = [...books].map((book) =>
      changes
        .getNotification(book, subscription, {
          onReady: () => ready.next({ operationType: 'join' }),
        })
        .pipe(
          catchError((error) => {
            console.error('Logbook notification stream failed', book, error);
            return EMPTY;
          }),
        ),
    );
    return merge(ready.pipe(auditTime(0)), ...streams);
  });
}

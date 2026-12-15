import { Component, signal, input, ChangeDetectionStrategy } from '@angular/core';
import {
  BehaviorSubject,
  tap,
  catchError,
  concatMap,
  EMPTY,
  startWith,
  map,
  of,
  switchMap,
  Subject,
  merge,
  filter,
} from 'rxjs';
import { ChangeStreamService } from '@shared/change-stream.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { WidgetItemConfig } from '@model/config';
import { Basesnippets } from '@model/basesnippets';
import { SnippetComponent } from '@shared/snippet/snippet.component';
import { SnippetViewerDataService } from '@shared/remote-data.service';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';

import { MatIcon } from '@angular/material/icon';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-snippet-viewer',
  templateUrl: './snippet-viewer.component.html',
  styleUrls: ['./snippet-viewer.component.scss'],
  imports: [SnippetComponent, MatIcon],
})
export class SnippetViewerComponent {
  /** Settings of the pinned entry selected by the dashboard. */
  readonly config = input<WidgetItemConfig>();
  readonly rows = signal<Basesnippets[]>([]);
  readonly loading = signal(false);
  readonly failed = signal(false);

  constructor(
    private dataService: SnippetViewerDataService,
    private logbookInfo: LogbookInfoService,
    private notificationService: ChangeStreamService,
  ) {
    toObservable(this.config)
      .pipe(
        switchMap((config) => {
          const target =
            config?.general.type === 'snippetViewer' ? config.filter.targetId : undefined;
          this.rows.set([]);
          const book = this.logbookInfo.logbookInfo?.id;
          this.failed.set(false);
          this.loading.set(false);
          if (!target || !book) return EMPTY;
          // A shared template may pin an entry from a different logbook.
          const source = new BehaviorSubject(book);
          return source.pipe(
            switchMap((id) => {
              const ready = new Subject<null>();
              return merge(
                ready,
                this.notificationService
                  .getNotification(
                    id,
                    { ...config, filter: { targetId: target } },
                    { onReady: () => ready.next(null) },
                  )
                  .pipe(filter((event) => event.id === target)),
              ).pipe(
                catchError((error) => {
                  console.error('Snippet viewer notification stream failed', error);
                  return EMPTY;
                }),
              );
            }),
            // Queue updates while the initial snapshot or a replacement is loading.
            startWith(null),
            concatMap((data) => {
              if (
                data &&
                data.operationType !== 'replace' &&
                data.operationType !== 'insert' &&
                !data.removedFields?.length &&
                !data.content?.parentId
              )
                return of({ data, snapshot: null });
              this.loading.set(true);
              return this.dataService.getSnippetViewerData$(target).pipe(
                tap((snapshot) => {
                  const pin = snapshot.find((row) => row.id === target && !row.deleted);
                  if (pin?.parentId && pin.parentId !== source.value) source.next(pin.parentId);
                }),
                map((snapshot) => ({ data, snapshot })),
                catchError((error) => {
                  this.loading.set(false);
                  this.failed.set(true);
                  console.error('Failed to load pinned snippet', error);
                  return EMPTY;
                }),
              );
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe(({ data, snapshot }) => {
        if (snapshot !== null) {
          this.loading.set(false);
          this.failed.set(false);
          this.rows.set(snapshot.filter((row) => !row.deleted));
          return;
        }
        if (data.operationType === 'delete' || data.content?.deleted) this.rows.set([]);
        else
          this.rows.update((rows) =>
            rows.map((item) => (item.id === data.id ? { ...item, ...data.content } : item)),
          );
      });
  }
}

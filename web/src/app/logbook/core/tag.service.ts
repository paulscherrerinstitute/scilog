import { map, Observable } from 'rxjs';
import { computed, inject, Injectable, linkedSignal } from '@angular/core';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { TagDataService } from '@shared/remote-data.service';
import { rxResource } from '@angular/core/rxjs-interop';
import { withLiveUpdates } from './live-resource';
import { WidgetItemConfig } from '@model/config';

const unrelatedFields = new Set([
  'configuration',
  'content',
  'textcontent',
  'files',
  'updatedAt',
  'updatedBy',
  'isDone',
]);

@Injectable({ providedIn: 'root' })
export class TagService {
  private readonly data = inject(TagDataService);
  private readonly book = inject(LogbookInfoService);
  private readonly bookId = computed(() => this.book.logbookInfo?.id);
  readonly autoReuse = linkedSignal({ source: this.bookId, computation: () => false });

  private readonly remote = rxResource({
    params: () => this.bookId() || undefined,
    stream: withLiveUpdates({
      load: (id) => this.data.getTags$(id),
      defaultValue: [],
      refreshOn: ({ operationType, content, removedFields }) => {
        if (operationType === 'insert') {
          return !!content.tags?.length && content.parentId === this.book.logbookInfo?.id;
        }
        if (operationType !== 'update' || removedFields?.length) return true;
        // Unknown fields can affect membership or visibility of tagged entries.
        const fields = Object.keys(content);
        return !fields.length || fields.some((field) => !unrelatedFields.has(field));
      },
    }),
  });

  readonly error = this.remote.error;
  readonly loading = this.remote.isLoading;
  readonly tags = computed(() =>
    this.remote.hasValue() ? this.remote.value().map((tag) => tag.name) : [],
  );

  /** Restart the current logbook subscription after a read error. */
  retry(): void {
    this.remote.reload();
  }

  /** Read a single suggestion for a draft that has not been edited. */
  getLastTags$(config: WidgetItemConfig): Observable<string[]> {
    return this.data.getLastEntry$(config).pipe(map((rows) => rows[0]?.tags ?? []));
  }
}

import { matchesTags, tagClauses } from '@shared/tag-filter';
import { inject, Injectable, OnDestroy, signal } from '@angular/core';
import {
  auditTime,
  concatMap,
  firstValueFrom,
  merge,
  Subject,
  Subscription,
  takeUntil,
} from 'rxjs';
import isEqual from 'lodash/isEqual';
import { Edits, latestEdit } from '@model/edits';
import { Basesnippets } from '@model/basesnippets';
import { WidgetItemConfig } from '@model/config';
import { ChangeStreamService } from './change-stream.service';
import { ChangeStreamNotification } from './changestreamnotification.model';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { isDescending, LogbookScrollService } from './logbook-scroll.service';
import { feedUpdates } from './feed-updates';

/** Reconcile one widget's ordered notifications against the virtual scroller's buffer. */
@Injectable()
export class LogbookFeed implements OnDestroy {
  private readonly scroll = inject(LogbookScrollService);
  private readonly data = inject(LogbookItemDataService);
  private readonly changes = inject(ChangeStreamService);
  // A count response may already include delayed inserts. Batch structural changes
  // and read absolute totals in the same queue as reloads.
  private readonly recounts = new Subject<'recount'>();
  private readonly localUpdates = new Subject<ChangeStreamNotification>();
  private readonly cancel = new Subject<void>();
  private active?: Subscription;
  private generation = 0;
  private readonly pendingSubsnippets = new Map<
    string,
    { snippet: Basesnippets; timer: ReturnType<typeof setTimeout> }
  >();
  readonly count = signal(0);
  readonly error = signal<unknown>(null);
  /** Emits right before a live entry adds a row, while the feed still shows the old list. */
  readonly inserting = new Subject<void>();
  /** The id of a live entry once its row is in place. None for one at the old end: nobody waits for it there. */
  readonly inserted = new Subject<string | void>();
  readonly removed = new Subject<string>();
  config: WidgetItemConfig;
  private mayMissRow = false;

  /** Capture the current query, including repeated visits to the same configuration. */
  captureVisit(): () => boolean {
    const generation = this.generation;
    const config = this.config;
    return () => generation === this.generation && this.config === config;
  }

  async bufferedComment(entry: Basesnippets): Promise<Basesnippets | undefined> {
    const rows = await this.scroll.bufferedRows();
    return rows
      .find((row) => row.id === entry.parentId)
      ?.subsnippets?.find((child) => child.id === entry.id);
  }

  /** Bind the viewport before registering live changes for this visit. */
  async initialize(config: WidgetItemConfig): Promise<void> {
    this.reset(config);
    if (!config) return;
    const current = this.captureVisit();
    try {
      const position = await this.scroll.initialize(config, current);
      if (!position || !current()) return;
      // Descending lists start at zero. Count after reload to include newly loaded rows.
      const count = position.count ?? (await firstValueFrom(this.data.getCount$(config))).count;
      if (!current()) return;
      this.count.set(count);
      this.start();
    } catch (error) {
      if (current()) this.error.set(error);
    }
  }

  /** Discard pending events, lookups and buffered replies before changing queries. */
  private reset(config?: WidgetItemConfig): void {
    ++this.generation;
    this.active?.unsubscribe();
    this.active = undefined;
    this.cancel.next();
    this.clearPendingSubsnippets();
    this.config = config;
    this.mayMissRow = false;
    this.error.set(null);
    this.count.set(0);
  }

  ngOnDestroy(): void {
    this.reset();
    this.inserting.complete();
    this.inserted.complete();
    this.removed.complete();
  }

  /** Whether retries can use the ordered live queue. */
  get live(): boolean {
    return !!this.active && !this.active.closed;
  }

  /** Serialize retries with live changes for the active query. */
  retry(): void {
    this.localUpdates.next({ operationType: 'replace' });
  }

  /** Refresh a saved entry in delivery order with live updates and edit locks. */
  refreshSavedEdit(id: string): void {
    this.localUpdates.next({ operationType: 'saved', id });
  }

  /** Catch up after registration and serialize updates from every selected logbook. */
  start(): void {
    this.active?.unsubscribe();
    if (!this.config) return;
    const current = this.captureVisit();
    this.active = merge(
      this.recounts.pipe(auditTime(200)),
      this.localUpdates,
      feedUpdates(this.changes, this.config),
    )
      .pipe(
        concatMap(async (event) => {
          try {
            if (event === 'recount') {
              await this.closeGap(current);
              const result = await firstValueFrom(
                this.data.getCount$(this.config).pipe(takeUntil(this.cancel)),
                { defaultValue: undefined },
              );
              if (current() && result) this.count.set(result.count);
            } else await this.apply(event);
          } catch (error) {
            if (current()) {
              this.error.set(error);
              console.error('Failed to apply logbook update', error);
            }
          }
        }),
      )
      .subscribe();
  }

  /** A page that was on its way while an entry arrived above it can miss one row. */
  private async closeGap(current: () => boolean): Promise<void> {
    if (!this.mayMissRow || !current()) return;
    const matches = await this.bufferMatches(this.config, current);
    if (!current()) return;
    // While the reader scrolls on to other pages, look again after the next pause.
    if (matches === undefined) return this.recounts.next('recount');
    this.mayMissRow = false;
    if (!matches) await this.scroll.reloadInPlace();
  }

  /**
   * A redundant reload destroys mounted entries, including open menu triggers.
   * Undefined when the reader went on to other rows during the request.
   */
  private async bufferMatches(
    config: WidgetItemConfig,
    current: () => boolean,
  ): Promise<boolean | undefined> {
    try {
      const rows = await this.scroll.bufferedRows();
      if (!current() || !rows.length || this.scroll.pageError()) return false;
      const adapter = this.scroll.datasource.adapter;
      const index = adapter.bufferInfo.firstIndex;
      if (!Number.isInteger(index) || index < 0) return false;
      if (adapter.eof && index + rows.length !== this.count()) return false;
      const fresh = await firstValueFrom(
        this.data
          .getDataBuffer$({ config, index, count: rows.length })
          .pipe(takeUntil(this.cancel)),
        { defaultValue: undefined },
      );
      if (!current() || !fresh) return false;
      const latest = await this.scroll.bufferedRows();
      if (adapter !== this.scroll.datasource.adapter || this.scroll.pageError()) return false;
      if (adapter.bufferInfo.firstIndex !== index || latest.length !== rows.length)
        return undefined;
      return sameBuffer(latest, fresh);
    } catch {
      return false;
    }
  }

  /** Apply a single event. Call in delivery order, including across asynchronous restores. */
  async apply(event: ChangeStreamNotification): Promise<void> {
    const config = this.config;
    const current = this.captureVisit();
    if (!config) return;
    const join = event.operationType === 'join';
    if (join || event.operationType === 'replace' || event.removedFields?.length) {
      const result = await firstValueFrom(
        this.data.getCount$(config).pipe(takeUntil(this.cancel)),
        { defaultValue: undefined },
      );
      if (!current() || !result) return;
      const { count } = result;
      if (
        join &&
        count === this.count() &&
        !this.error() &&
        (await this.bufferMatches(config, current))
      )
        return;
      if (!current()) return;
      this.clearPendingSubsnippets();
      this.count.set(count);
      this.error.set(null);
      await this.scroll.reload();
      return;
    }
    const id = event.id ?? event.content?.id;
    let patch: Basesnippets = event.operationType === 'delete' ? { deleted: true } : event.content;
    if (!patch && event.operationType !== 'saved') return;
    const rows = await this.scroll.bufferedRows();
    if (!current()) return;
    const row = rows.find((item) => item.id === id);
    const parent = rows.find((item) => item.subsnippets?.some((child) => child.id === id));
    if (event.operationType === 'saved') {
      const entry = row ?? parent?.subsnippets.find((child) => child.id === id);
      if (!entry) return;
      // An unrelated update can advance updatedAt even if the save notification was lost.
      const saved = await firstValueFrom(
        this.data.getBasesnippet$(id, config.filter).pipe(takeUntil(this.cancel)),
        { defaultValue: undefined },
      );
      if (!current() || !saved) return;
      if (saved.parentId !== entry.parentId) return this.apply({ operationType: 'replace' });
      // Preserve the feed's nested replies and lock history.
      const { subsnippets, parentId, ...fields } = saved;
      // Only a change in tags needs to reconcile the filtered timeline.
      if (isEqual(fields.tags, entry.tags)) delete fields.tags;
      return this.apply({ operationType: 'update', id, content: fields });
    }
    if (event.operationType === 'update' && patch.parentId && !patch.deleted) {
      this.removePendingSubsnippet(id);
      const restored = await firstValueFrom(
        this.data.getBasesnippet$(id, config.filter).pipe(takeUntil(this.cancel)),
        { defaultValue: undefined },
      );
      if (!current() || !restored) return;
      if (!restored.deleted) {
        // A move can change both membership and position.
        if (row || parent || (patch.tags !== undefined && this.hasTagFilter()))
          return this.apply({ operationType: 'replace' });
        return this.apply({ id, operationType: 'insert', content: restored });
      }
      // A history move may be the only notification after a refresh. Only
      // top-level entries need to wait for the delete event to reconcile offsets.
      if (!parent) return;
      patch = { deleted: true };
    }
    // A concurrent page can shift offsets even when the affected row is buffered.
    const bufferedInsert = row && event.operationType === 'insert';
    if (bufferedInsert || (patch.deleted && !parent && !this.pendingSubsnippets.has(id))) {
      const result = await firstValueFrom(
        this.data.getCount$(config).pipe(takeUntil(this.cancel)),
        {
          defaultValue: undefined,
        },
      );
      if (!current() || !result) return;
      const countChanged = result.count !== this.count();
      this.count.set(result.count);
      if (bufferedInsert) this.inserting.next();
      if (row && patch.deleted) {
        await this.scroll.removeRow(id);
        if (!current()) return;
      }
      // Excluded entries can still generate delete notifications.
      const aligned = (row || !countChanged) && (await this.bufferMatches(config, current));
      if (!aligned && current()) await this.scroll.reload();
      if (!current()) return;
      // A page can bring a new entry before its event: it is still new to the reader.
      if (bufferedInsert)
        this.inserted.next(this.atOldEnd(rows[0] === row, rows.at(-1) === row) ? undefined : id);
      if (patch.deleted && id) this.removed.next(id);
      return;
    }
    if (event.operationType === 'insert') {
      if (parent) {
        if (patch.parentId && parent.id !== patch.parentId) await this.scroll.reload();
        return;
      }
      return this.insert(patch, rows, current);
    }

    const pending = this.pendingSubsnippets.get(id);
    if (pending) {
      if (parent || patch.deleted) this.removePendingSubsnippet(id);
      else pending.snippet = { ...pending.snippet, ...patch };
      if (!parent) return;
    }
    const remove =
      patch.deleted || (patch.tags !== undefined && !matchesTags(this.config.filter, patch.tags));
    if (parent) {
      const subsnippets = parent.subsnippets.flatMap((child) =>
        child.id !== id ? [child] : remove ? [] : [{ ...child, ...patch }],
      );
      await this.scroll.replaceRow({ ...parent, subsnippets });
    } else if (remove || (patch.tags !== undefined && this.hasTagFilter())) {
      // A concurrent page can already contain a new match at a shifted offset.
      await this.apply({ operationType: 'replace' });
      if (remove && current()) this.removed.next(id);
      return;
    } else if (row) {
      await this.scroll.replaceRow({ ...row, ...patch });
    }
    if (current()) await this.scroll.updateViewportEstimate();
  }

  private async insert(
    patch: Basesnippets,
    rows: Basesnippets[],
    current: () => boolean,
  ): Promise<void> {
    const id = patch.id;
    if (patch.snippetType === 'edit') {
      await this.lock(rows, patch);
      return;
    }
    if (
      !['paragraph', 'image'].includes(patch.snippetType) ||
      !matchesFeed(this.config.filter, patch)
    )
      return;
    if (patch.linkType === 'comment' || patch.linkType === 'quote') {
      const target = rows.find((item) => item.id === patch.parentId);
      if (!target) this.bufferSubsnippet(patch);
      else {
        this.removePendingSubsnippet(id);
        await this.scroll.replaceRow({
          ...target,
          subsnippets: [...(target.subsnippets ?? []), patch],
        });
      }
      return;
    }
    // A forward page read after a head insert can repeat the preceding page's last row.
    if (new Set(rows.map((item) => item.id)).size !== rows.length) {
      this.inserting.next();
      await this.apply({ operationType: 'replace' });
      if (!current()) return;
      this.inserted.next(id);
      return;
    }
    const entry = { ...patch };
    for (const [key, pending] of this.pendingSubsnippets) {
      if (pending.snippet.parentId !== id) continue;
      if (
        matchesTags(this.config.filter, pending.snippet.tags) &&
        !entry.subsnippets?.some((child) => child.id === key)
      )
        entry.subsnippets = [...(entry.subsnippets ?? []), pending.snippet];
      this.removePendingSubsnippet(key);
    }
    this.inserting.next();
    const descending = isDescending(this.config);
    const first = rows[0]?.defaultOrder,
      last = rows.at(-1)?.defaultOrder;
    const before = descending ? entry.defaultOrder > first : entry.defaultOrder < first;
    const after = descending ? entry.defaultOrder < last : entry.defaultOrder > last;
    if (first != null && last != null && entry.defaultOrder != null && !before && !after) {
      // An entry announced after a newer one: place it among the loaded rows.
      const comesNext = (row: Basesnippets) =>
        descending ? row.defaultOrder < entry.defaultOrder : row.defaultOrder > entry.defaultOrder;
      await this.scroll.insertBefore(entry, comesNext);
      if (!current()) return;
      this.recounts.next('recount');
      this.inserted.next(id);
      return;
    }
    const prepend = before || (first == null && descending);
    // Off screen the list only counts the new row, so the reader stays where they are.
    if (prepend) await this.scroll.prependToBOF(entry);
    else await this.scroll.appendToEOF(entry);
    if (!current()) return;
    if (prepend && !this.scroll.isBOF) this.mayMissRow = true;
    this.recounts.next('recount');
    this.inserted.next(rows.length && this.atOldEnd(prepend, !prepend) ? undefined : id);
  }

  private atOldEnd(first: boolean, last: boolean): boolean {
    return isDescending(this.config) ? last && this.scroll.isEOF : first && this.scroll.isBOF;
  }

  private hasTagFilter(): boolean {
    return tagClauses(this.config.filter).length > 0;
  }

  private async lock(rows: Basesnippets[], lock: Edits): Promise<void> {
    for (const row of rows) {
      const target =
        row.id === lock.parentId ? row : row.subsnippets?.find((item) => item.id === lock.parentId);
      if (!target) continue;
      const children = target.subsnippets ?? [];
      if (
        children.some((child) => child.id === lock.id) ||
        latestEdit([...children, lock]) !== lock
      )
        return;
      const subsnippets = children.filter((child) => child.snippetType !== 'edit');
      // Keep the release on the buffered entry so an older heartbeat cannot revive its lock.
      subsnippets.push(lock);
      const updated = { ...target, subsnippets };
      await this.scroll.replaceRow(
        target === row
          ? updated
          : {
              ...row,
              subsnippets: row.subsnippets.map((child) => (child === target ? updated : child)),
            },
      );
      // Deleting on POST can remove the release before the server broadcasts it.
      if (lock.toDelete)
        void this.data
          .deleteAllInProgressEditing(target.id)
          .catch((error) => console.warn('Could not clean up edit markers', error));
      return;
    }
  }

  private bufferSubsnippet(snippet: Basesnippets): void {
    if (!snippet.id || !snippet.parentId || this.pendingSubsnippets.has(snippet.id)) return;
    if (this.pendingSubsnippets.size >= 50) {
      this.removePendingSubsnippet(this.pendingSubsnippets.keys().next().value);
    }
    const id = snippet.id;
    const timer = setTimeout(() => this.removePendingSubsnippet(id), 5000);
    this.pendingSubsnippets.set(id, { snippet, timer });
  }

  private removePendingSubsnippet(id: string): void {
    const pending = this.pendingSubsnippets.get(id);
    if (pending) clearTimeout(pending.timer);
    this.pendingSubsnippets.delete(id);
  }

  private clearPendingSubsnippets(): void {
    for (const id of this.pendingSubsnippets.keys()) this.removePendingSubsnippet(id);
  }
}

// REST adds a derived ACL summary. Compare the underlying permissions and locks from both transports.
function sameBuffer(rows: Basesnippets[], fresh: Basesnippets[]): boolean {
  const content = (row: Basesnippets): Basesnippets & { calculatedACLs?: string } => ({
    ...row,
    calculatedACLs: undefined,
    subsnippets: undefined,
  });
  const children = (row: Basesnippets): Basesnippets[] =>
    (row.subsnippets ?? []).filter((child) => child.snippetType !== 'edit');
  return (
    rows.length === fresh.length &&
    rows.every((row, index) => {
      const snapshot = fresh[index];
      if (!isEqual(content(row), content(snapshot))) return false;
      const local = latestEdit(row.subsnippets);
      const remote = latestEdit(snapshot.subsnippets);
      // A buffered release can outlive server cleanup. A newer release in REST
      // must reach the buffer before it can reject a delayed heartbeat.
      const keepRelease = local?.toDelete && (!remote || latestEdit([local, remote]) === local);
      if (!keepRelease && !isEqual(local && content(local), remote && content(remote)))
        return false;
      return sameBuffer(children(row), children(snapshot));
    })
  );
}

type FeedFilter = WidgetItemConfig['filter'];

/** Match live entries against the selected logbooks and tags. Replies reference their parent entry. */
export function matchesFeed(filter: FeedFilter, snippet: Basesnippets): boolean {
  const { targetId, additionalLogbooks = [] } = filter;
  return (
    matchesTags(filter, snippet.tags) &&
    (snippet.linkType === 'comment' ||
      snippet.linkType === 'quote' ||
      !targetId ||
      snippet.parentId === targetId ||
      additionalLogbooks.includes(snippet.parentId))
  );
}

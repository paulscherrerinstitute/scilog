import { paginatedResource } from './paginated-resource';
import { Basesnippets } from '@model/basesnippets';
import { Injectable, OnDestroy } from '@angular/core';
import { IDatasource, Datasource, SizeStrategy } from 'ngx-ui-scroll';
import { WidgetItemConfig } from '@model/config';
import { Observable, Subject, filter, firstValueFrom, takeUntil, timer } from 'rxjs';

const LIST_START_WAIT_MS = 2000;

interface InitialPosition {
  index: number;
  count?: number;
}

type Announced = { id?: string; subsnippets?: { id?: string }[] };

@Injectable()
export class ScrollBaseService implements OnDestroy {
  datasource: IDatasource = null;
  startIndex = 0;
  config: WidgetItemConfig = null;
  private readonly ranges = paginatedResource((index, count) =>
    this.loadRange(index, count, this.config),
  );
  readonly pageError = this.ranges.error;
  get isLoaded(): boolean {
    return this.ranges.loaded();
  }
  private startKnown?: Promise<boolean>;
  private letPagesGo?: (ready: boolean) => void;
  private runs = 0;
  private readonly superseded = new Subject<void>();
  private shown: { config: WidgetItemConfig; startIndex: number } = null;
  private jumpingTo?: { index: number };
  private listVersion = 0;

  /** Position the viewport and return its placement snapshot unless superseded. */
  public async initialize(
    config: WidgetItemConfig,
    isCurrent: () => boolean = () => true,
  ): Promise<InitialPosition | undefined> {
    if (!isCurrent()) return;

    const run = this.supersede();
    const current = (): boolean => run === this.runs && isCurrent();
    this.config = config;
    this.setupDatasource();
    await this.datasource.adapter.reload();

    if (!current()) return;

    this.startKnown = new Promise<boolean>((resolve) => (this.letPagesGo = resolve));
    let position: InitialPosition;
    try {
      position = await this.initialPosition(config);
      const { index: startIndex } = position;

      if (!current()) return;

      // ngx-ui-scroll ignores a reset until it has started.
      if (startIndex !== this.startIndex) await this.waitForStart(LIST_START_WAIT_MS);

      if (!current()) return;

      this.startIndex = startIndex;
      if (!this.setupDatasource())
        this.placeOnceStarted(current).catch((error) =>
          console.error('Failed to place the list once it started', error),
        );
    } finally {
      // A cancelled count must not start a queued page read during navigation.
      if (run === this.runs) this.releasePages(!!position && isCurrent());
    }
    await this.datasource.adapter.reload();
    if (current()) return position;
  }

  private supersede(): number {
    this.jumpingTo = undefined;
    this.ranges.reset();
    this.releasePages(false);
    this.superseded.next();
    return ++this.runs;
  }

  private waitForStart(limit?: number): Promise<boolean> {
    const adapter = this.datasource.adapter;
    if (adapter.init) return Promise.resolve(true);
    if (!adapter.init$) return Promise.resolve(false);
    const started = adapter.init$.pipe(filter(Boolean), takeUntil(this.superseded));
    return firstValueFrom(limit === undefined ? started : started.pipe(takeUntil(timer(limit))), {
      defaultValue: false,
    });
  }

  private async placeOnceStarted(current: () => boolean): Promise<void> {
    if (!(await this.waitForStart()) || !current()) return;
    this.setupDatasource();
    await this.datasource.adapter.reload();
  }

  private releasePages(ready: boolean): void {
    this.letPagesGo?.(ready);
    this.startKnown = undefined;
    this.letPagesGo = undefined;
  }

  protected readonly preserveItemSizesOnJump: boolean = false;

  /** False when the adapter has not started and still needs the requested position. */
  private setupDatasource(): boolean {
    const wanted = { config: this.config, startIndex: this.startIndex };
    const datasource = new Datasource({
      get: async (index: number, count: number) => {
        if ((await this.startKnown) === false || this.shown !== wanted) return [];
        const rows = await this.ranges.read(index, count);
        // The list takes an empty page for its end, and never asks for it again.
        if (!rows.length && this.pageError() && this.datasource.adapter.itemsCount)
          throw new Error('A page did not load');
        return rows;
      },
      settings: {
        minIndex: 0,
        startIndex: this.startIndex,
        bufferSize: 50,
        padding: 3,
        sizeStrategy: this.preserveItemSizesOnJump ? SizeStrategy.Frequent : SizeStrategy.Average,
      },
      devSettings: { cacheOnReload: this.preserveItemSizesOnJump },
    });
    ++this.listVersion;
    if (this.datasource) {
      const asked = this.datasource.get;
      this.datasource.adapter.reset(datasource);
      if (this.datasource.get === asked) {
        return this.shown?.config === wanted.config && this.shown?.startIndex === wanted.startIndex;
      }
      this.ranges.reset();
    } else {
      this.datasource = datasource;
    }
    this.shown = wanted;
    return true;
  }

  protected async initialPosition(_config: WidgetItemConfig): Promise<InitialPosition> {
    return { index: 0 };
  }

  protected loadRange(
    index: number,
    count: number,
    config: WidgetItemConfig,
  ): Observable<Basesnippets[]> {
    throw new Error('Provide a page loader for this viewport');
  }

  ngOnDestroy(): void {
    ++this.listVersion;
    this.shown = null;
    this.supersede();
    this.superseded.complete();
  }

  async updateViewportEstimate() {
    const adapter = this.datasource.adapter;
    await adapter.relax();
    if (this.datasource?.adapter === adapter) adapter.check();
  }

  /** Abandon the current query and reset its viewport. */
  reset(): void {
    if (this.datasource != null) {
      ++this.listVersion;
      this.supersede();
      this.datasource.adapter.reset();
    }
  }

  /** Append a live entry only if pagination has not already included it. */
  async appendToEOF(content: Announced): Promise<void> {
    if (await this.stillMissing(content))
      await this.datasource.adapter.append({ items: [content], eof: true });
  }

  /** Prepend a live entry to a descending feed. */
  async prependToBOF(content: Announced): Promise<void> {
    if (await this.stillMissing(content))
      await this.datasource.adapter.prepend({ items: [content], bof: true, increase: true });
  }

  /**
   * Put a live entry in front of the first buffered row that comes after it, or at the end.
   * Unlike a reload, this keeps every other row where the reader sees it. Indexes are server
   * offsets, so the rows after the new one move up by one in either order.
   */
  async insertBefore(content: Announced, comesNext: (row: unknown) => boolean): Promise<void> {
    if (!(await this.stillMissing(content))) return;
    let placed = false;
    await this.datasource.adapter.insert({
      items: [content],
      before: ({ data }) => (placed = comesNext(data)),
    });
    if (!placed) await this.datasource.adapter.append({ items: [content], eof: true });
  }

  private async stillMissing(content: Announced): Promise<boolean> {
    const version = this.listVersion;
    const adapter = this.datasource.adapter;
    await adapter.relax();
    if (version !== this.listVersion) return false;
    if (!content.id) return true;
    let held: Announced | undefined;
    await adapter.fix({
      updater: ({ data }) => {
        if ((data as Announced)?.id === content.id) held = data as Announced;
      },
    });
    if (version !== this.listVersion) return false;
    if (!held) return true;
    const children = held.subsnippets ?? [];
    const replies = (content.subsnippets ?? []).filter(
      (reply) => !children.some((child) => child.id === reply.id),
    );
    if (replies.length)
      await adapter.replace({
        predicate: ({ data }) => (data as Announced).id === content.id,
        items: [{ ...held, subsnippets: [...children, ...replies] }],
      });
    return false;
  }

  /** Retry the active window after invalidation or a failed read. */
  async reload(): Promise<void> {
    this.ranges.reset();
    ++this.listVersion;
    const adapter = this.datasource.adapter;
    // Until a jump settles, firstVisible can still describe the previous page.
    const index = this.jumpingTo?.index ?? adapter.firstVisible?.$index;
    await adapter.reload(Number.isFinite(index) && index >= 0 ? index : undefined);
  }

  get isBOF() {
    return this.datasource.adapter.bof;
  }

  get isEOF() {
    return this.datasource.adapter.eof;
  }
  /** Move to a zero-based index and wait for the viewport to settle. */
  async goToSnippetIndex(index: number): Promise<void> {
    const jump = { index };
    this.jumpingTo = jump;
    try {
      this.ranges.reset();
      this.startIndex = index;
      if (this.preserveItemSizesOnJump) {
        ++this.listVersion;
        // A link can ask for an entry before the list has started.
        if (!this.datasource.adapter.init) {
          const run = this.runs;
          if (!(await this.waitForStart()) || run !== this.runs) return;
        }
        await this.datasource.adapter.reload(index);
      } else {
        this.setupDatasource();
        await this.datasource.adapter.reload();
      }
      await this.datasource.adapter.relax();
    } finally {
      if (this.jumpingTo === jump) this.jumpingTo = undefined;
    }
  }
}

import { Injectable } from '@angular/core';
import { IDatasource, Datasource, SizeStrategy } from 'ngx-ui-scroll';
import { WidgetItemConfig } from '@model/config';
import { Subject, filter, firstValueFrom, map, race, takeUntil, timer } from 'rxjs';

const LIST_START_WAIT_MS = 2000;

type Announced = { id?: string; subsnippets?: { id?: string }[] };

@Injectable()
export class ScrollBaseService {
  datasource: IDatasource = null;
  startIndex = 0;
  config: WidgetItemConfig = null;
  isLoaded = false;
  private startKnown: Promise<void> = Promise.resolve();
  private letPagesGo: () => void = () => {};
  private runs = 0;
  private readonly superseded = new Subject<void>();
  private resetIgnored = false;
  private shown: { config: WidgetItemConfig; startIndex: number } = null;
  private pages = { givenUp: false };
  private listVersion = 0;

  constructor() {
    this.getDataBuffer = this.isLoadedDecorator(this.getDataBuffer.bind(this));
  }

  /**
   * Configure the datasource and initial scroll position for a view.
   *
   * Checks freshness before setup and after asynchronous reload and position
   * calculation. A stale run returns without starting further work or publishing
   * its calculated position. Requests already in flight are allowed to finish.
   *
   * @param config - Configuration used for datasource requests and positioning.
   * @param isCurrent - Whether the owning view is still active and unchanged;
   * callers must return false when it is superseded or destroyed. Defaults to true.
   * @returns Resolves after initialization finishes or a freshness check stops it.
   */
  public async initialize(
    config: WidgetItemConfig,
    isCurrent: () => boolean = () => true,
  ): Promise<void> {
    if (!isCurrent()) return;

    const run = this.supersede();
    this.config = config;
    this.setupDatasource();
    this.letPagesGo();
    await this.datasource.adapter.reload();

    if (!isCurrent()) return;

    const letPagesGo = this.holdPages();
    try {
      const startIndex = await this.calculateStartIndex(config);

      if (!isCurrent()) return;

      // ngx-ui-scroll ignores a reset until it has started.
      if (startIndex !== this.startIndex) await this.listStarted();

      if (!isCurrent()) return;

      this.startIndex = startIndex;
      this.setupDatasource();
      if (this.resetIgnored)
        this.placeOnceStarted(run, isCurrent).catch((error) =>
          console.error('Failed to place the list once it started', error),
        );
    } finally {
      letPagesGo();
    }
    await this.datasource.adapter.reload();
  }

  private supersede(): number {
    this.superseded.next();
    return ++this.runs;
  }

  private listStarted(): Promise<unknown> {
    const adapter = this.datasource?.adapter;
    if (!adapter || adapter.init || !adapter.init$) return Promise.resolve();
    const running = adapter.init$.pipe(filter((started) => started));
    return firstValueFrom(race(running, timer(LIST_START_WAIT_MS)), { defaultValue: undefined });
  }

  private async placeOnceStarted(run: number, isCurrent: () => boolean) {
    const started = await firstValueFrom(
      this.datasource.adapter.init$.pipe(
        filter((started) => started),
        map(() => true),
        takeUntil(this.superseded),
      ),
      { defaultValue: false },
    );
    if (!started || run !== this.runs || !isCurrent()) return;
    this.setupDatasource();
    await this.datasource.adapter.reload();
  }

  private holdPages(): () => void {
    let letPagesGo: () => void;
    this.startKnown = new Promise<void>((resolve) => (letPagesGo = resolve));
    this.letPagesGo = letPagesGo;
    return letPagesGo;
  }

  protected readonly preserveItemSizesOnJump: boolean = false;

  protected setupDatasource() {
    const config: WidgetItemConfig = this.config;
    const pages = { givenUp: false };
    const datasource = new Datasource({
      get: async (index: number, count: number) => {
        // Items added on top have indexes below 0, while the first one stands at 0 on the server.
        const first = this.datasource.adapter.bufferInfo?.absMinIndex;
        const addedOnTop = Number.isFinite(first) && first < 0 ? -first : 0;
        await this.startKnown;
        if (pages.givenUp) return [];
        const items = await this.getDataBuffer(index + addedOnTop, count, config);
        // The list takes an empty page for its end, and never asks for it again.
        if (!items && this.datasource.adapter.itemsCount) throw new Error('A page did not load');
        return items;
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
    const wanted = { config, startIndex: this.startIndex };
    this.resetIgnored = false;
    if (this.datasource) {
      const asked = this.datasource.get;
      this.datasource.adapter.reset(datasource);
      if (this.datasource.get === asked) {
        this.resetIgnored =
          this.shown?.config !== wanted.config || this.shown?.startIndex !== wanted.startIndex;
        return;
      }
      this.pages.givenUp = true;
    } else {
      this.datasource = datasource;
    }
    this.pages = pages;
    this.shown = wanted;
  }

  protected async calculateStartIndex(_config: WidgetItemConfig): Promise<number> {
    return 0;
  }

  getDataBuffer(index: number, count: number, config: any): Promise<any[]> {
    throw new Error('Abstract method needs to be implemented in derived class.');
  }

  isLoadedDecorator(func: Function) {
    const decorated = async (index: number, count: number, config: any) => {
      this.isLoaded = false;
      let data;
      try {
        data = await func(index, count, config);
      } catch (error) {
        console.error(
          'Failed to load scroll data',
          error instanceof Error ? error.stack : (error?.message ?? String(error)),
        );
      } finally {
        this.isLoaded = true;
        return data;
      }
    };
    return decorated;
  }

  async updateViewportEstimate() {
    await this.datasource.adapter.relax();
    this.datasource.adapter.check();
  }

  remove(id: string) {
    this.datasource.adapter.remove({ predicate: ({ data }) => (data as { id: string }).id === id });
  }

  reset() {
    if (this.datasource != null) {
      this.isLoaded = false;
      ++this.listVersion;
      this.supersede();
      this.datasource.adapter.reset();
    }
  }

  async appendToEOF(content: any) {
    let resArray: any = [];
    resArray.push(content);
    const version = this.listVersion;
    await this.datasource.adapter.relax();
    if (!(await this.stillMissing(content, version))) return;
    await this.datasource.adapter.append({ items: resArray, eof: true });
  }

  async prependToBOF(content: any) {
    let resArray: any = [];
    resArray.push(content);
    console.log(resArray);
    const version = this.listVersion;
    await this.datasource.adapter.relax();
    if (!(await this.stillMissing(content, version))) return;
    await this.datasource.adapter.prepend({ items: resArray, bof: true });
  }

  /** Puts the item in front of the first loaded one that comes next, or at the end. */
  async insertBefore(content: any, comesNext: (item: any) => boolean, decrease: boolean) {
    const version = this.listVersion;
    await this.datasource.adapter.relax();
    if (!(await this.stillMissing(content, version))) return;
    let placed = false;
    await this.datasource.adapter.insert({
      items: [content],
      before: ({ data }) => (placed = comesNext(data)),
      decrease,
    });
    if (!placed) await this.datasource.adapter.append({ items: [content], eof: true });
  }

  private async stillMissing(content: Announced, version: number): Promise<boolean> {
    if (version !== this.listVersion) return false;
    const held = await this.holds(content);
    return !held && version === this.listVersion;
  }

  private async holds(content: Announced): Promise<boolean> {
    const id = content?.id;
    if (!id) return false;
    let held = false;
    await this.datasource.adapter.fix({
      updater: ({ data }) => {
        const item = data as Announced;
        if (item?.id !== id) return;
        held = true;
        // Replies that arrived before their entry travel with the announcement only.
        const replies = (content.subsnippets ?? []).filter(
          (reply) => !item.subsnippets?.some(({ id }) => id === reply.id),
        );
        if (replies.length) item.subsnippets = [...(item.subsnippets ?? []), ...replies];
      },
    });
    return held;
  }

  async relax() {
    await this.datasource.adapter.relax();
  }

  async reload() {
    ++this.listVersion;
    await this.datasource.adapter.reload();
  }

  get isBOF() {
    return this.datasource.adapter.bof;
  }

  get isEOF() {
    return this.datasource.adapter.eof;
  }
  async goToSnippetIndex(index: number, _cb_after_relax: (...args: any[]) => void = () => {}) {
    // jump to index in viewport, starting with index 0
    this.startIndex = index;
    if (this.preserveItemSizesOnJump) {
      ++this.listVersion;
      await this.datasource.adapter.reload(index);
    } else {
      this.setupDatasource();
      await this.datasource.adapter.reload();
    }
    await this.datasource.adapter.relax();
    _cb_after_relax(this.startIndex + 1, ...arguments);
  }
}

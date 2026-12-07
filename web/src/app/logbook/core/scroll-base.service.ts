import { Injectable } from '@angular/core';
import { IDatasource, Datasource, SizeStrategy } from 'ngx-ui-scroll';
import { WidgetItemConfig } from '@model/config';
import { filter, firstValueFrom, race, timer } from 'rxjs';

/** How long a list is given to start on the page before it is set up without it. */
const LIST_START_WAIT_MS = 2000;

@Injectable()
export class ScrollBaseService {
  datasource: IDatasource = null;
  startIndex = 0;
  config: WidgetItemConfig = null;
  isLoaded = false;
  /**
   * Resolved while the list may ask for pages. While it is being set up they wait: a list that
   * runs before the place to start at is known would read its first page from the oldest
   * entry, only to have it thrown away for the page with the newest.
   */
  private startKnown: Promise<void> = Promise.resolve();
  private letPagesGo: () => void = () => {};
  private setUps = 0;
  /** The pages asked for with the settings the list has; given up when it takes new ones. */
  private pages = { givenUp: false };

  constructor() {
    this.getDataBuffer = this.isLoadedDecorator(this.getDataBuffer.bind(this));
  }

  public async initialize(config: WidgetItemConfig) {
    // console.log("Config: ", this.config);
    this.config = config;
    this.setupDatasource();
    await this.datasource.adapter.reload();
    this.holdPages();
    try {
      const assumed = this.startIndex;
      await this.setupStart();
      // The list on the page starts a moment after it is drawn, and until then it hears neither
      // a reset nor a reload. When the place to start at is known first, the list is waited
      // for: otherwise a long logbook opens at its first entry instead of its newest.
      if (this.startIndex !== assumed) await this.listStarted();
      this.setupDatasource();
    } finally {
      this.releasePages();
    }
    await this.datasource.adapter.reload();

    // this.datasource.adapter.loopPending$.subscribe((val)=>{
    //   console.log("viewport is loading:")
    //   console.log(val);
    // })
  }

  /** Resolves once the list on the page runs. A list that does not start is not waited for. */
  private listStarted(): Promise<unknown> {
    const adapter = this.datasource?.adapter;
    if (!adapter || adapter.init || !adapter.init$) return Promise.resolve();
    const running = adapter.init$.pipe(filter((started) => started));
    return firstValueFrom(race(running, timer(LIST_START_WAIT_MS)), { defaultValue: undefined });
  }

  private holdPages() {
    if (this.setUps++ === 0) {
      this.startKnown = new Promise<void>((resolve) => (this.letPagesGo = resolve));
    }
  }

  private releasePages() {
    if (--this.setUps === 0) this.letPagesGo();
  }

  protected readonly preserveItemSizesOnJump: boolean = false;

  protected setupDatasource() {
    const pages = { givenUp: false };
    const datasource = new Datasource({
      get: async (index: number, count: number) => {
        await this.startKnown;
        // The list took other settings meanwhile and no longer waits for this page.
        if (pages.givenUp) return [];
        return this.getDataBuffer(index, count, this.config);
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
    if (this.datasource) {
      const asked = this.datasource.get;
      this.datasource.adapter.reset(datasource);
      // A list that runs takes the new settings at once. One that has not started does not hear
      // the reset and will start with the settings it has, so its pages still count.
      if (this.datasource.get !== asked) {
        this.pages.givenUp = true;
        this.pages = pages;
      }
    } else {
      this.datasource = datasource;
      this.pages = pages;
    }
  }

  async setupStart() {
    this.startIndex = 0;
  }

  getDataBuffer(index: number, count: number, config: any) {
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
      this.datasource.adapter.reset();
    }
  }

  async appendToEOF(content: any) {
    let resArray: any = [];
    resArray.push(content);
    await this.datasource.adapter.relax();
    if (await this.holds(content)) return;
    await this.datasource.adapter.append({ items: resArray, eof: true });
  }

  async prependToBOF(content: any) {
    let resArray: any = [];
    resArray.push(content);
    console.log(resArray);
    await this.datasource.adapter.relax();
    if (await this.holds(content)) return;
    await this.datasource.adapter.prepend({ items: resArray, bof: true });
  }

  /**
   * True when the list holds this very item already. An item that is announced while the list
   * reads a page from the server may be on that page, because it was written before the server
   * answered. Adding it as well would show it twice.
   */
  private async holds(content: { id?: string }): Promise<boolean> {
    const id = content?.id;
    if (!id) return false;
    let held = false;
    await this.datasource.adapter.fix({
      updater: ({ data }) => {
        if ((data as { id?: string })?.id === id) held = true;
      },
    });
    return held;
  }

  async relax() {
    await this.datasource.adapter.relax();
  }

  async reload() {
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
      await this.datasource.adapter.reload(index);
    } else {
      this.setupDatasource();
      await this.datasource.adapter.reload();
    }
    await this.datasource.adapter.relax();
    _cb_after_relax(this.startIndex + 1, ...arguments);
  }
}

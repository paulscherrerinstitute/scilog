import { Injectable, ElementRef, OnDestroy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subject, auditTime, concatMap, filter, firstValueFrom } from 'rxjs';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { ScrollBaseService } from './scroll-base.service';
import { Basesnippets } from '@model/basesnippets';
import { WidgetItemConfig } from '@model/config';

@Injectable()
export class LogbookScrollService extends ScrollBaseService implements OnDestroy {
  // Tall entries should retain their measured heights without skewing the estimate for unseen entries.
  protected override readonly preserveItemSizesOnJump = true;
  private searchAnchor: { id: string; offset: number } | null = null;
  private resizeAlignmentQueued = false;
  private readonly entryResized = new Subject<void>();
  containerRef: ElementRef<HTMLElement> = null;

  constructor(private logbookItemDataService: LogbookItemDataService) {
    super();
    this.entryResized
      .pipe(
        auditTime(0),
        filter(() => {
          if (this.resizeAlignmentQueued) return false;
          this.resizeAlignmentQueued = true;
          return true;
        }),
        concatMap(() => {
          this.resizeAlignmentQueued = false;
          return this.measureEntries().catch((error) => {
            console.error('Failed to measure the entries again', error);
          });
        }),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  protected override loadRange(
    index: number,
    count: number,
    config: WidgetItemConfig,
  ): Observable<Basesnippets[]> {
    return this.logbookItemDataService.getDataBuffer$({ index, count, config });
  }

  /** Inspect the virtual buffer, including rows without a mounted component. */
  async bufferedRows(): Promise<Basesnippets[]> {
    const rows: Basesnippets[] = [];
    const adapter = this.datasource?.adapter;
    if (!adapter?.init) return rows;
    await adapter.relax();
    if (adapter !== this.datasource?.adapter) return rows;
    await adapter.fix({
      updater: ({ data }) => {
        rows.push(data as Basesnippets);
      },
    });
    return rows;
  }

  /** Load the rows around the reader again and put the row they read back where it was. */
  async reloadInPlace(): Promise<void> {
    const viewport = this.containerRef?.nativeElement;
    const first = this.datasource?.adapter.firstVisible;
    const id = (first?.data as Basesnippets)?.id;
    let reading: typeof this.searchAnchor = null;
    if (!this.searchAnchor && viewport && id && first.element) {
      const offset =
        first.element.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
      this.searchAnchor = reading = { id, offset: offset - viewport.clientTop };
    }
    await this.reload();
    if (this.searchAnchor) await this.alignSearchAnchor();
    if (reading && this.searchAnchor === reading) this.searchAnchor = null;
  }

  async anchorSearchResult(id: string): Promise<void> {
    await this.holdEntry(id, 0);
  }

  /** Hold an entry this far below the top of the feed while the rows around it settle. */
  async holdEntry(id: string, offset: number): Promise<void> {
    this.searchAnchor = { id, offset };
    await this.alignSearchAnchor();
  }

  clearSearchAnchor(): void {
    this.searchAnchor = null;
  }

  onEntryResized(): void {
    this.entryResized.next();
  }

  /** The list places the feed and its pages by the heights it measured, also in a panel still too narrow. */
  private async measureEntries(): Promise<void> {
    if (this.searchAnchor) await this.alignSearchAnchor();
    else if (this.datasource?.adapter) await this.updateViewportEstimate();
  }

  private async alignSearchAnchor() {
    const anchor = this.searchAnchor;
    const adapter = this.datasource?.adapter;
    if (!anchor || !adapter) return;
    await adapter.relax();
    if (this.searchAnchor !== anchor || this.datasource?.adapter !== adapter) return;
    await adapter.check();
    await adapter.relax();
    if (this.searchAnchor !== anchor || this.datasource?.adapter !== adapter) return;
    const viewport: HTMLElement | undefined = this.containerRef?.nativeElement;
    if (!viewport) return;
    await adapter.fix({
      updater: ({ data, element }) => {
        if (!element || (data as Basesnippets).id !== anchor.id || this.searchAnchor !== anchor)
          return;
        const offset = element.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
        viewport.scrollTop += offset - viewport.clientTop - anchor.offset;
      },
    });
  }

  protected override async initialPosition(
    config: WidgetItemConfig,
  ): Promise<{ index: number; count?: number }> {
    if (isDescending(config)) return { index: 0 };
    const { count } = await firstValueFrom(this.logbookItemDataService.getCount$(config));
    return { index: Math.max(0, count - 1), count };
  }

  /** Remove the entry by identity, even if a page loaded since the notification. */
  async removeRow(id: string): Promise<void> {
    await this.datasource.adapter.remove({
      predicate: ({ data }) => (data as Basesnippets).id === id,
    });
  }

  /** Replace a buffered row without changing its position. */
  async replaceRow(row: Basesnippets): Promise<void> {
    await this.datasource.adapter.replace({
      predicate: ({ data }) => (data as Basesnippets).id === row.id,
      items: [row],
    });
  }

  override ngOnDestroy(): void {
    super.ngOnDestroy();
    this.clearSearchAnchor();
  }
}

/** Whether the newest entry is at the beginning of the feed. */
export function isDescending(config: WidgetItemConfig): boolean {
  return config?.view?.order?.[0]?.split(' ')[1] === 'DESC';
}

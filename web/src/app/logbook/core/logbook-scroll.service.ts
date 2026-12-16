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
  private navigation = 0;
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

  /** Keep the reader's row and pixel offset unless they were following the head. */
  async prependEntry(entry: Basesnippets, hasRows: boolean): Promise<boolean> {
    const viewport = this.containerRef?.nativeElement;
    const navigation = this.navigation;
    const buffered = !hasRows || this.isBOF;
    const follow = buffered && !this.searchAnchor && (viewport?.scrollTop ?? 0) <= 1;
    if (!follow && !this.searchAnchor && viewport) {
      const first = this.datasource?.adapter.firstVisible;
      const id = (first?.data as Basesnippets)?.id;
      if (id && first.element) {
        const offset =
          first.element.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
        this.searchAnchor = { id, offset: offset - viewport.clientTop };
      }
    }
    const anchor = this.searchAnchor;
    if (buffered) await this.prependToBOF(entry);
    // A concurrent page fetch may already include the new offset outside the buffer.
    else await this.reload();
    if (anchor && anchor === this.searchAnchor) await this.alignSearchAnchor();
    return follow && navigation === this.navigation && !this.searchAnchor;
  }

  async anchorSearchResult(id: string): Promise<void> {
    this.searchAnchor = { id, offset: 0 };
    await this.alignSearchAnchor();
  }

  clearSearchAnchor(): void {
    ++this.navigation;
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

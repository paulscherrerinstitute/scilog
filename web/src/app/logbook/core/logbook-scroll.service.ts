import { Injectable, ElementRef, OnDestroy } from '@angular/core';
import { Subscription, Subject, auditTime, concatMap, filter } from 'rxjs';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { ScrollBaseService } from './scroll-base.service';
import { Basesnippets } from '@model/basesnippets';

@Injectable()
export class LogbookScrollService extends ScrollBaseService implements OnDestroy {
  // Tall entries should retain their measured heights without skewing the estimate for unseen entries.
  protected override readonly preserveItemSizesOnJump = true;
  private searchAnchor: { id: string } | null = null;
  private resizeAlignmentQueued = false;
  private readonly entryResized = new Subject<void>();
  currentViewSubscription: Subscription = null;
  private itemsStatus = new Map();
  isLoadedSubject: Subject<void> = new Subject();
  subscriptions: Subscription[] = [];
  containerRef: ElementRef = null;
  scrollToEnd = false;
  targetPosition = null;

  constructor(private logbookItemDataService: LogbookItemDataService) {
    super();
    this.subscriptions.push(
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
            return this.alignSearchAnchor().catch((error) => {
              console.error('Failed to align search result', error);
            });
          }),
        )
        .subscribe(),
    );
  }

  getDataBuffer(index: number, count: number, config: any) {
    return this.logbookItemDataService.getDataBuffer(index, count, config);
  }

  async anchorSearchResult(id: string) {
    this.searchAnchor = { id };
    await this.alignSearchAnchor();
  }

  async prependInPlace(content: Basesnippets) {
    const { adapter } = this.datasource;
    const viewport: HTMLElement = this.containerRef.nativeElement;
    let read: { id: string; top: number } | undefined;
    await adapter.relax();
    await adapter.fix({
      updater: ({ data, element }) => {
        if (read || !element) return;
        const { top, bottom } = element.getBoundingClientRect();
        if (bottom > viewport.getBoundingClientRect().top) {
          read = { id: (data as Basesnippets).id, top };
        }
      },
    });
    await this.prependToBOF(content);
    await adapter.relax();
    if (!read || this.datasource?.adapter !== adapter) return;
    await adapter.fix({
      updater: ({ data, element }) => {
        if (element && (data as Basesnippets).id === read.id) {
          viewport.scrollTop += element.getBoundingClientRect().top - read.top;
        }
      },
    });
  }

  clearSearchAnchor() {
    this.searchAnchor = null;
  }

  onEntryResized() {
    if (this.searchAnchor) this.entryResized.next();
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
        viewport.scrollTop += offset - viewport.clientTop;
      },
    });
  }

  async setupStart() {
    console.log(this.config);
    let _descending = false;
    if (typeof this.config.view.order != 'undefined' && this.config.view.order.length > 0) {
      _descending = this.config.view.order[0].split(' ')[1] == 'DESC' ? true : false;
    }
    if (_descending) {
      this.startIndex = 0;
    } else {
      let count = await this.logbookItemDataService.getCount(this.config);
      console.log(count);
      this.startIndex = count.count - 1;
    }
  }

  setItemStatus(id: string, isLoading: boolean) {
    if (isLoading) this.itemsStatus.set(id, true);
    else this.itemsStatus.delete(id);

    if (!isLoading) {
      this.isLoadedSubject.next();
    }
  }

  itemsLoading() {
    // this.itemsStatus
    let _isLoading = false;
    if (typeof this.itemsStatus != 'undefined') {
      this.itemsStatus.forEach((val, key) => {
        // console.log(val, key);
        if (val) {
          _isLoading = true;
        }
      });
    }
    return _isLoading;
  }
  ngOnDestroy() {
    this.clearSearchAnchor();
    this.subscriptions.forEach((element) => {
      element.unsubscribe();
    });
  }
}

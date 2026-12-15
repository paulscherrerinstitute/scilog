import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  Output,
  QueryList,
  ViewChild,
  ViewChildren,
  AfterViewInit,
  OnDestroy,
  afterNextRender,
  ChangeDetectionStrategy,
} from '@angular/core';
import { ResizedEvent } from 'src/app/core/directives/resized.directive';
import { WidgetItemConfig } from 'src/app/core/model/config';
import { Logbooks } from 'src/app/core/model/logbooks';
import { LogbookDataService } from 'src/app/core/remote-data.service';
import { LogbookWidgetComponent } from '../logbook-cover/logbook-cover.component';
import {
  CdkVirtualScrollViewport,
  CdkFixedSizeVirtualScroll,
  CdkVirtualForOf,
} from '@angular/cdk/scrolling';
import { firstValueFrom, Subject, takeUntil, Subscription } from 'rxjs';
import { ResizedDirective } from '../../core/directives/resized.directive';

type Sizes = {
  width: number;
  height: number;
};

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-overview-scroll',
  templateUrl: './overview-scroll.component.html',
  styleUrls: ['./overview-scroll.component.css'],
  imports: [
    CdkVirtualScrollViewport,
    CdkFixedSizeVirtualScroll,
    ResizedDirective,
    CdkVirtualForOf,
    LogbookWidgetComponent,
  ],
})
export class OverviewScrollComponent implements AfterViewInit, OnDestroy {
  @Input() config: WidgetItemConfig;
  @Input() initialSearch = '';

  @Output() logbookEdit = new EventEmitter<Logbooks>();
  @Output() logbookSelection = new EventEmitter<string>();

  @ViewChild(CdkVirtualScrollViewport) viewPort: CdkVirtualScrollViewport;
  @ViewChildren(LogbookWidgetComponent, { read: ElementRef })
  logbookWidgetComponent: QueryList<ElementRef>;

  logbooks: Logbooks[][] = [];
  isLoaded: boolean;
  private contentSize: Sizes = { width: 296, height: 176 };
  private readonly gap = 12;
  private minPageSize = 20;
  private pageSize: number;
  private asked = 0;
  private isLoadingMore = false;
  private generation = 0;
  private shownGeneration = 0;
  private deletions = 0;
  private pendingDeletions = 0;
  private deleting: Promise<unknown> = Promise.resolve();
  private groupSize: number;
  private updateSizes = true;
  private endOfData = false;
  private renderedRangeSubscription: Subscription;

  constructor(
    private dataService: LogbookDataService,
    private changeRef: ChangeDetectorRef,
  ) {
    afterNextRender({
      read: () => {
        if (!this.updateSizes) return;
        this.updateSizes = false;
        this.compareAndRefreshSizes(this.elementSize(this.viewPort.elementRef));
      },
    });
  }

  async ngAfterViewInit() {
    this.search = this.initialSearch.trim();
    this.setGroupSize(this.elementSize(this.viewPort.elementRef));
    await this.startOver();
    this.renderedRangeSubscription = this.viewPort.renderedRangeStream.subscribe(
      async ({ start, end }) => await this.onScroll(end),
    );
  }

  get itemSize() {
    return this.contentSize.height;
  }

  get columns() {
    return this.groupSize ?? 1;
  }

  get isAddingMore() {
    return this.isLoadingMore && this.asked > 0;
  }

  get isEmpty() {
    return !!this.isLoaded && this.logbooks.length === 0;
  }

  private setPageSize(pageSize: number) {
    const minSize = this.minPageSize;
    if (this.pageSize && this.pageSize % this.groupSize === 0) return;
    this.pageSize =
      pageSize > minSize ? pageSize : Math.ceil(minSize / this.groupSize) * this.groupSize;
  }

  private setGroupSize(containerSize: Sizes) {
    const cols = Math.max(
      Math.floor((containerSize.width + this.gap) / (this.contentSize.width + this.gap)),
      1,
    );
    const rows = Math.ceil(containerSize.height / this.contentSize.height);
    this.groupSize = cols;
    this.setPageSize(cols * rows * 2);
  }

  private elementSize(element: ElementRef) {
    const elementSize = element.nativeElement.getBoundingClientRect();
    return { width: elementSize.width, height: elementSize.height };
  }

  private splitIntoGroups(logbooks: Logbooks[]) {
    const groups = [];
    while (logbooks.length) groups.push(logbooks.splice(0, this.groupSize));
    return groups;
  }

  private regroupLogbooks() {
    return this.splitIntoGroups([...this.logbooks.flat()]);
  }

  private search = '';
  private readonly cancelPages = new Subject<void>();

  private async startOver(): Promise<void> {
    this.cancelPages.next();
    this.generation++;
    this.asked = 0;
    this.endOfData = false;
    await this.load([]);
  }

  private async loadMore(count = this.pageSize) {
    if (this.endOfData || this.isLoadingMore) return;
    await this.load(undefined, count);
  }

  private async load(before?: Logbooks[], count = this.pageSize) {
    const generation = this.generation;
    this.isLoadingMore = true;
    this.isLoaded = false;
    try {
      let page: Logbooks[];
      for (;;) {
        if (this.pendingDeletions) await this.deleting;
        if (generation !== this.generation) return;
        const deletions = this.deletions;
        page = await firstValueFrom(
          this.dataService
            .getDataBuffer$({ index: this.asked, count, config: this.config, search: this.search })
            .pipe(takeUntil(this.cancelPages)),
          { defaultValue: [] },
        );
        if (generation !== this.generation) return;
        if (deletions === this.deletions) break;
      }
      this.asked += count;
      this.endOfData = page.length < count;
      this.logbooks = this.splitIntoGroups(this.joined(before ?? this.logbooks.flat(), page));
      this.shownGeneration = generation;
    } finally {
      if (generation === this.generation) {
        this.isLoadingMore = false;
        this.isLoaded = true;
      }
    }
  }

  private joined(logbooks: Logbooks[], page: Logbooks[]) {
    const held = new Set(logbooks.map((logbook) => logbook.id));
    return [...logbooks, ...page.filter((logbook) => !held.has(logbook.id))];
  }

  async reloadLogbooks(resetSort = true, search?: string) {
    if (search !== null && search !== undefined) this.search = search;
    this.viewPort.scrollToOffset(0);
    await this.startOver();
  }

  private compareAndRefreshSizes(containerSizes: Sizes) {
    const oldGroupSize = this.groupSize;
    this.setGroupSize(containerSizes);
    if (this.groupSize !== oldGroupSize) this.logbooks = this.regroupLogbooks();
  }

  async onScroll(index: number) {
    if (this.endOfData || index < this.logbooks.length) return;
    await this.loadMore();
    this.changeRef.detectChanges();
  }

  @HostListener('window:resize')
  onResized(event?: ResizedEvent) {
    if (!event) return;
    this.compareAndRefreshSizes(event.newRect);
  }

  trackByGroupId(index: number, logbooksGroup: Logbooks[]): string {
    return logbooksGroup.reduce(
      (previousValue, currentValue) => (previousValue += currentValue.id),
      '',
    );
  }

  editLogbook(logbook: Logbooks) {
    this.logbookEdit.emit(logbook);
  }

  afterLogbookEdit(logbook: Logbooks) {
    this.logbooks.forEach((group) =>
      group.forEach((log, i) => {
        if (log.id === logbook.id) group[i] = logbook;
      }),
    );
  }

  async deleteLogbook(logbookId: string) {
    this.deletions++;
    this.pendingDeletions++;
    const removed = this.dataService
      .deleteLogbook(logbookId)
      .then(() => this.removeShown(logbookId))
      .finally(() => this.pendingDeletions--);
    this.deleting = Promise.all([this.deleting, removed.catch(() => undefined)]);
    if (await removed) await this.loadMore(1);
  }

  private removeShown(logbookId: string): boolean {
    const shown = this.logbooks.flat();
    const logbooks = shown.filter((logbook) => logbook.id !== logbookId);
    if (logbooks.length === shown.length) return false;
    this.logbooks = this.splitIntoGroups(logbooks);
    if (this.shownGeneration !== this.generation) return false;
    this.asked--;
    return true;
  }

  logbookSelected(logbookId: string) {
    this.logbookSelection.emit(logbookId);
  }

  ngOnDestroy(): void {
    this.generation++;
    this.cancelPages.next();
    this.cancelPages.complete();
    if (this.renderedRangeSubscription) {
      this.renderedRangeSubscription.unsubscribe();
    }
  }
}

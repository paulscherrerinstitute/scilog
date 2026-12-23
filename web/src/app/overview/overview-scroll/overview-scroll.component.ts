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
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { Subscription } from 'rxjs';
import { GridKeysDirective } from '../../core/grid/grid-keys.directive';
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
    Grid,
    GridRow,
    GridCell,
    GridCellWidget,
    GridKeysDirective,
  ],
})
export class OverviewScrollComponent implements AfterViewInit, OnDestroy {
  @Input() config: WidgetItemConfig;

  @Output() logbookEdit = new EventEmitter<Logbooks>();
  @Output() logbookSelection = new EventEmitter<string>();

  @ViewChild(CdkVirtualScrollViewport) viewPort: CdkVirtualScrollViewport;
  @ViewChildren(LogbookWidgetComponent, { read: ElementRef })
  logbookWidgetComponent: QueryList<ElementRef>;

  logbooks: Logbooks[][] = [];
  isLoaded: boolean;
  // A card is at least `width` wide; a row of cards is `height` tall including the gap below it.
  private contentSize: Sizes = { width: 296, height: 176 };
  private readonly gap = 12;
  private minPageSize = 20;
  private pageSize: number;
  /** How many logbooks, from the top of the list on, the server was asked for so far. */
  private asked = 0;
  private isLoadingMore = false;
  /** Changes when the list starts over, so that a page of the list before is not added to it. */
  private generation = 0;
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
    this.setGroupSize(this.elementSize(this.viewPort.elementRef));
    await this.startOver();
    this.renderedRangeSubscription = this.viewPort.renderedRangeStream.subscribe(
      async ({ start, end }) => await this.onScroll(end),
    );
  }

  get itemSize() {
    return this.contentSize.height;
  }

  /** How many cards share a row. */
  get columns() {
    return this.groupSize ?? 1;
  }

  /** The next page is on its way, below what is shown. */
  get isAddingMore() {
    return this.isLoadingMore && this.asked > 0;
  }

  /** Loaded, and there is nothing to show. */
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

  /** Reads the list from its top; what is shown stays until the first page is there. */
  private async startOver() {
    this.generation++;
    this.asked = 0;
    this.endOfData = false;
    await this.load([]);
  }

  /** Adds the next page, or the next `count` logbooks, to the end of the list. */
  private async loadMore(count = this.pageSize) {
    if (this.endOfData || this.isLoadingMore) return;
    await this.load(undefined, count);
  }

  private async load(before?: Logbooks[], count = this.pageSize) {
    const generation = this.generation;
    this.isLoadingMore = true;
    this.isLoaded = false;
    try {
      const page: Logbooks[] = await this.dataService.getDataBuffer(this.asked, count, this.config);
      if (generation !== this.generation) return;
      this.asked += count;
      this.endOfData = page.length < count;
      this.logbooks = this.splitIntoGroups(this.joined(before ?? this.logbooks.flat(), page));
    } finally {
      if (generation === this.generation) {
        this.isLoadingMore = false;
        this.isLoaded = true;
      }
    }
  }

  /** A logbook that moved down the list between two pages comes with both; it is shown once. */
  private joined(logbooks: Logbooks[], page: Logbooks[]) {
    const held = new Set(logbooks.map((logbook) => logbook.id));
    return [...logbooks, ...page.filter((logbook) => !held.has(logbook.id))];
  }

  async reloadLogbooks(resetSort = true, search?: string) {
    if (search !== null && search !== undefined) this.dataService.searchString = search;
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
    await this.dataService.deleteLogbook(logbookId);
    const logbooks = this.logbooks.flat().filter((logbook) => logbook.id !== logbookId);
    this.logbooks = this.splitIntoGroups(logbooks);
    this.asked--;
    await this.loadMore(1);
  }

  logbookSelected(logbookId: string) {
    this.logbookSelection.emit(logbookId);
  }

  ngOnDestroy() {
    if (this.renderedRangeSubscription) {
      this.renderedRangeSubscription.unsubscribe();
    }
  }
}

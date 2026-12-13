import {
  signal,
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

  readonly logbooks = signal<Logbooks[][]>([]);
  readonly failed = signal(false);
  private readonly loaded = signal(false);
  get isLoaded(): boolean {
    return this.loaded();
  }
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

  constructor(private dataService: LogbookDataService) {
    afterNextRender({
      read: () => {
        if (!this.updateSizes) return;
        this.updateSizes = false;
        this.compareAndRefreshSizes(this.elementSize(this.viewPort.elementRef));
      },
    });
  }

  async ngAfterViewInit(): Promise<void> {
    this.search = this.initialSearch.trim();
    this.setGroupSize(this.elementSize(this.viewPort.elementRef));
    this.renderedRangeSubscription = this.viewPort.renderedRangeStream.subscribe(({ end }) => {
      if (!this.failed()) void this.onScroll(end);
    });
    await this.startOver();
  }

  get itemSize(): number {
    return this.contentSize.height;
  }

  get columns(): number {
    return this.groupSize ?? 1;
  }

  get isAddingMore(): boolean {
    return this.isLoadingMore && this.asked > 0;
  }

  get isEmpty(): boolean {
    return this.isLoaded && !this.failed() && this.logbooks().length === 0;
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
    return this.splitIntoGroups([...this.logbooks().flat()]);
  }

  private search = '';
  private readonly cancelPages = new Subject<void>();

  private async startOver(): Promise<void> {
    this.cancelPages.next();
    this.generation++;
    this.asked = 0;
    this.logbooks.set([]);
    this.endOfData = false;
    await this.load();
  }

  private async loadMore(count = this.pageSize) {
    if (this.endOfData || this.isLoadingMore) return;
    await this.load(count);
  }

  private async load(count = this.pageSize) {
    const generation = this.generation;
    this.isLoadingMore = true;
    this.loaded.set(false);
    this.failed.set(false);
    try {
      let bound: number | undefined;
      for (;;) {
        while (this.pendingDeletions && generation === this.generation) await this.deleting;
        if (generation !== this.generation) return;
        const rowsAtRequest = this.logbooks().length;
        const deletions = this.deletions;
        const page = await firstValueFrom(
          this.dataService
            .getDataBuffer$({ index: this.asked, count, config: this.config, search: this.search })
            .pipe(takeUntil(this.cancelPages)),
          { defaultValue: [] },
        );
        if (generation !== this.generation) return;
        // Nested matches are filtered after paging. A sparse range can have later matches.
        if (this.search && page.length < count && bound === undefined) {
          const total = await firstValueFrom(
            this.dataService.getCount$(this.config).pipe(takeUntil(this.cancelPages)),
            { defaultValue: null },
          );
          if (generation !== this.generation) return;
          bound = total.count;
        }
        if (deletions !== this.deletions) {
          bound = undefined;
          continue;
        }
        // A resize during the request can regroup cards before CDK renders the new range.
        const previousRows = Math.max(rowsAtRequest, this.logbooks().length);
        this.asked += count;
        this.endOfData = bound === undefined ? page.length < count : this.asked >= bound;
        this.logbooks.set(this.splitIntoGroups(this.joined(this.logbooks().flat(), page)));
        this.shownGeneration = generation;
        // A partially filled row does not advance the CDK rendered range.
        if (!this.search || this.endOfData || this.logbooks().length > previousRows) break;
      }
    } catch {
      if (generation === this.generation) this.failed.set(true);
    } finally {
      if (generation === this.generation) {
        this.isLoadingMore = false;
        this.loaded.set(true);
      }
    }
  }

  private joined(logbooks: Logbooks[], page: Logbooks[]) {
    const held = new Set(logbooks.map((logbook) => logbook.id));
    return [...logbooks, ...page.filter((logbook) => !held.has(logbook.id))];
  }

  /** Replace pending pages when the filter changes. */
  async reloadLogbooks(resetSort = true, search?: string): Promise<void> {
    if (search !== null && search !== undefined) this.search = search;
    this.viewPort.scrollToOffset(0);
    await this.startOver();
  }

  private compareAndRefreshSizes(containerSizes: Sizes) {
    const oldGroupSize = this.groupSize;
    this.setGroupSize(containerSizes);
    if (this.groupSize !== oldGroupSize) this.logbooks.set(this.regroupLogbooks());
  }

  /** Append the next page when the viewport reaches the last row. */
  async onScroll(index: number): Promise<void> {
    if (this.endOfData || index < this.logbooks().length) return;
    await this.loadMore();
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

  afterLogbookEdit(logbook: Logbooks): void {
    this.logbooks.update((groups) =>
      groups.map((group) =>
        group.map((entry) => (entry.id === logbook.id ? { ...entry, ...logbook } : entry)),
      ),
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
    if (await removed) await this.loadMore(this.search ? this.pageSize : 1);
  }

  private removeShown(logbookId: string): boolean {
    const shown = this.logbooks().flat();
    const logbooks = shown.filter((logbook) => logbook.id !== logbookId);
    if (logbooks.length === shown.length) return false;
    this.logbooks.set(this.splitIntoGroups(logbooks));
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

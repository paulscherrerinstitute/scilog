import {
  Component,
  signal,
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
import { Subscription } from 'rxjs';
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

  @Output() logbookEdit = new EventEmitter<Logbooks>();
  @Output() logbookSelection = new EventEmitter<string>();

  @ViewChild(CdkVirtualScrollViewport) viewPort: CdkVirtualScrollViewport;
  @ViewChildren(LogbookWidgetComponent, { read: ElementRef })
  logbookWidgetComponent: QueryList<ElementRef>;

  private readonly logbooksState = signal<Logbooks[][]>([]);
  get logbooks(): Logbooks[][] {
    return this.logbooksState();
  }
  set logbooks(value: Logbooks[][]) {
    this.logbooksState.set(value);
  }
  private readonly isLoadedState = signal<boolean>(false);
  get isLoaded(): boolean {
    return this.isLoadedState();
  }
  set isLoaded(value: boolean) {
    this.isLoadedState.set(value);
  }
  private contentSize: Sizes = { width: 300, height: 400 };
  private minPageSize = 20;
  private currentPage = 0;
  private pageSize: number;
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

  async ngAfterViewInit() {
    this.setGroupSize(this.elementSize(this.viewPort.elementRef));
    this.logbooks = await this.getAndGroupLogbooks();
    this.renderedRangeSubscription = this.viewPort.renderedRangeStream.subscribe(
      async ({ start, end }) => await this.onScroll(end),
    );
  }

  get itemSize() {
    return this.contentSize.height;
  }

  private setPageSize(pageSize: number) {
    const minSize = this.minPageSize;
    if (this.pageSize && this.pageSize % this.groupSize === 0) return;
    this.pageSize =
      pageSize > minSize ? pageSize : Math.ceil(minSize / this.groupSize) * this.groupSize;
  }

  private setGroupSize(containerSize: Sizes) {
    const cols = Math.max(Math.round(containerSize.width / this.contentSize.width) - 1, 1);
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

  private async getLogbooks(pageSize = this.pageSize, limit = this.pageSize) {
    return await this.dataService.getDataBuffer(pageSize * this.currentPage, limit, this.config);
  }

  private async getAndGroupLogbooks() {
    this.isLoaded = false;
    const logbooks = await this.getLogbooks();
    if (logbooks.length < this.pageSize || logbooks.length === 0) this.endOfData = true;
    this.currentPage++;
    this.isLoaded = true;
    return this.splitIntoGroups(logbooks);
  }

  private async refreshLogbooks(oldGroupSize: number, oldPageSize: number) {
    if (this.groupSize === oldGroupSize && this.pageSize === oldPageSize) return;
    else if (this.pageSize > oldPageSize || oldPageSize % this.groupSize)
      await this.reshapeOnResize(oldPageSize);
    else this.logbooks = this.regroupLogbooks();
  }

  private async reshapeOnResize(oldPageSize: number, logbooks: Logbooks[] = undefined) {
    const pageDiff = this.pageSize - oldPageSize;
    const _logbooks = [...(logbooks ?? this.logbooks.flat())];
    if (!this.endOfData)
      pageDiff > 0
        ? _logbooks.push(...(await this.getLogbooks(oldPageSize, pageDiff)))
        : _logbooks.splice(pageDiff, -pageDiff);
    this.logbooks = this.splitIntoGroups(_logbooks);
  }

  async reloadLogbooks(resetSort = true, search?: string) {
    if (search !== null && search !== undefined) this.dataService.searchString = search;
    this.viewPort.scrollToOffset(0);
    this.currentPage = 0;
    this.endOfData = false;
    this.logbooks = await this.getAndGroupLogbooks();
  }

  private async compareAndRefreshSizes(containerSizes: Sizes) {
    const oldGroupSize = this.groupSize;
    const oldPageSize = this.pageSize;
    this.setGroupSize(containerSizes);
    await this.refreshLogbooks(oldGroupSize, oldPageSize);
  }

  async onScroll(index: number) {
    if (this.endOfData) return;
    if (index < this.logbooks.length) return;
    const logbooks = await this.getAndGroupLogbooks();
    this.logbooks = this.logbooks.concat(logbooks);
  }

  @HostListener('window:resize')
  async onResized(event?: ResizedEvent) {
    if (!event) return;
    await this.compareAndRefreshSizes(event.newRect);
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
    this.logbooks = this.logbooks.map((group) =>
      group.map((item) => (item.id === logbook.id ? logbook : item)),
    );
  }

  async deleteLogbook(logbookId: string) {
    await this.dataService.deleteLogbook(logbookId);
    const logbooks = this.logbooks.flat().filter((logbook) => logbook.id !== logbookId);
    await this.reshapeOnResize(this.pageSize - 1, logbooks);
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

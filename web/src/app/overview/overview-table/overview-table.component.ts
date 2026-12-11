import { rxResource } from '@angular/core/rxjs-interop';
import { BufferQuery } from '@shared/remote-data.service';
import { signal, computed } from '@angular/core';
import {
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  ViewChild,
  AfterViewInit,
} from '@angular/core';
import {
  MatTableDataSource,
  MatTable,
  MatColumnDef,
  MatHeaderCellDef,
  MatHeaderCell,
  MatCellDef,
  MatCell,
  MatHeaderRowDef,
  MatHeaderRow,
  MatRowDef,
  MatRow,
} from '@angular/material/table';
import { MatPaginator } from '@angular/material/paginator';
import { MatSort, MatSortHeader, Sort } from '@angular/material/sort';
import { CdkDragDrop, moveItemInArray, CdkDropList, CdkDrag } from '@angular/cdk/drag-drop';
import { Logbooks } from '../../core/model/logbooks';
import { WidgetItemConfig } from '../../core/model/config';
import { LogbookDataService } from '../../core/remote-data.service';
import { Router, RouterLink } from '@angular/router';
import { ActionsMenuComponent } from '../actions-menu/actions-menu.component';
import { MatTooltip } from '@angular/material/tooltip';
import { BrandMarkComponent } from 'src/app/core/brand/brand-mark.component';
import { CalendarDatePipe, FullDateTimePipe, TimeAgoPipe } from 'src/app/core/format/when.pipe';
import { toneOf } from 'src/app/core/format/people';

@Component({
  selector: 'app-overview-table',
  templateUrl: './overview-table.component.html',
  styleUrls: ['./overview-table.component.scss'],
  host: { '[class.is-empty]': 'isEmpty' },
  imports: [
    MatTable,
    MatSort,
    CdkDropList,
    MatColumnDef,
    MatHeaderCellDef,
    MatHeaderCell,
    CdkDrag,
    MatSortHeader,
    MatCellDef,
    MatCell,
    ActionsMenuComponent,
    MatHeaderRowDef,
    MatHeaderRow,
    MatRowDef,
    MatRow,
    MatPaginator,
    MatTooltip,
    RouterLink,
    BrandMarkComponent,
    TimeAgoPipe,
    CalendarDatePipe,
    FullDateTimePipe,
  ],
})
export class OverviewTableComponent implements OnInit, AfterViewInit {
  @Input() config: WidgetItemConfig;
  @Input() initialSearch = '';

  @Output() logbookEdit = new EventEmitter<Logbooks>();
  @Output() logbookSelection = new EventEmitter<string>();

  @ViewChild(MatPaginator) paginator!: MatPaginator;

  private readonly query = signal<BufferQuery | undefined>(undefined);
  private readonly page = rxResource({
    params: this.query,
    // Search merges independently paged branches and sorts the combined rows.
    stream: ({ params }) => this.dataService.getDataBuffer$(params),
  });
  private readonly population = signal<WidgetItemConfig | undefined>(undefined);
  private readonly count = rxResource({
    params: this.population,
    stream: ({ params }) => this.dataService.getCount$(params),
  });
  private readonly rows = computed(
    () => new MatTableDataSource<Logbooks>(this.page.hasValue() ? this.page.value() : []),
  );
  get dataSource(): MatTableDataSource<Logbooks> {
    return this.rows();
  }
  get isLoaded(): boolean {
    return this.page.hasValue();
  }
  get totalItems(): number {
    // Nested matches can occur after an empty range. The unsearched count bounds
    // the offsets we can visit, so it must never be displayed as a match count.
    if (this.count.hasValue()) return this.count.value().count;
    return (this.query()?.index ?? 0) + this.dataSource.data.length;
  }
  displayedColumns = [
    'thumbnail',
    'name',
    'description',
    'ownerGroup',
    'touchedAt',
    'createdAt',
    'actions',
  ];
  private _config: WidgetItemConfig;
  protected search = '';
  sorted: Sort = { active: '', direction: '' };

  constructor(
    private dataService: LogbookDataService,
    private router: Router,
  ) {}

  ngOnInit(): void {
    this.search = this.initialSearch.trim();
    this._config = JSON.parse(JSON.stringify(this.config));
  }

  ngAfterViewInit(): void {
    this.getLogbooks();
    this.population.set(this._config);
  }

  onSortChange(sorted: Sort): void {
    this.sorted = sorted;
    this.paginator.pageIndex = 0;
    this._config.view.order = [`${sorted.active || 'defaultOrder'} ${sorted.direction || 'DESC'}`];
    this.getLogbooks();
  }

  onPageChange(): void {
    this.getLogbooks();
  }

  /** Replace the active page and cancel a superseded request. */
  getLogbooks(): void {
    const { pageIndex, pageSize } = this.paginator;
    this.query.set({
      index: pageIndex * pageSize,
      count: pageSize,
      config: structuredClone(this._config),
      search: this.search,
    });
  }

  /** Refresh rows and totals after a search or a logbook mutation. */
  reloadLogbooks(resetSort = true, search?: string): void {
    if (search != null) this.search = search.trim();
    if (resetSort) {
      this.sorted = { active: '', direction: '' };
      this.paginator.pageIndex = 0;
      this._config = JSON.parse(JSON.stringify(this.config));
    }
    this.getLogbooks();
    this.population.set(structuredClone(this._config));
  }

  openLogbook(row: string, event?: MouseEvent) {
    if (event?.ctrlKey || event?.metaKey || event?.shiftKey || event?.altKey) return;
    if (window.getSelection()?.toString()) return;
    this.logbookSelected(row);
    this.router.navigateByUrl(`/logbooks/${encodeURIComponent(row)}/dashboard`);
  }

  get isEmpty(): boolean {
    return (
      this.isLoaded &&
      !this.dataSource.data.length &&
      !this.paginator.pageIndex &&
      (!this.search || (this.count.hasValue() && this.totalItems <= this.paginator.pageSize))
    );
  }

  toneFor(logbook: Logbooks) {
    return toneOf(logbook?.id ?? logbook?.name);
  }

  drop(event: CdkDragDrop<string[]>) {
    moveItemInArray(this.displayedColumns, event.previousIndex, event.currentIndex);
  }

  getImage(thumbnailId: string | undefined) {
    if (!thumbnailId) return;
    return `${this.dataService.imagesLocation}/${thumbnailId}`;
  }

  editLogbook(logbook: Logbooks) {
    this.logbookEdit.emit(logbook);
  }

  async afterLogbookEdit() {
    this.reloadLogbooks(false);
  }

  async deleteLogbook(logbookId: string) {
    await this.dataService.deleteLogbook(logbookId);
    this.reloadLogbooks(false);
  }

  logbookSelected(logbookId: string) {
    this.logbookSelection.emit(logbookId);
  }
}

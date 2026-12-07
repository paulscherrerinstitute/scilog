import {
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  ViewChild,
  AfterViewInit,
  ChangeDetectionStrategy,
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
import { MatSort, MatSortHeader } from '@angular/material/sort';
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
  changeDetection: ChangeDetectionStrategy.Eager,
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

  @Output() logbookEdit = new EventEmitter<Logbooks>();
  @Output() logbookSelection = new EventEmitter<string>();

  @ViewChild(MatPaginator) paginator!: MatPaginator;
  @ViewChild(MatSort) sort!: MatSort;

  dataSource: MatTableDataSource<Logbooks>;
  totalItems: number;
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
  isLoaded: boolean;

  constructor(
    private dataService: LogbookDataService,
    private router: Router,
  ) {}

  ngOnInit() {
    this._config = JSON.parse(JSON.stringify(this.config));
  }

  ngAfterViewInit() {
    this.getLogbooks();
    this.itemsCount();
  }

  onSortChange(): void {
    this.paginator.pageIndex = 0;
    this._config.view.order = [
      `${this.sort.active || 'defaultOrder'} ${this.sort.direction || 'DESC'}`,
    ];
    this.getLogbooks();
  }

  onPageChange(): void {
    this.getLogbooks();
  }

  private async itemsCount() {
    this.totalItems = (await this.dataService.getCount(this._config)).count;
  }

  async getLogbooks() {
    this.isLoaded = false;
    const data = await this.dataService.getDataBuffer(
      this.paginator.pageIndex * this.paginator.pageSize,
      this.paginator.pageSize,
      this._config,
    );
    this.isLoaded = true;
    this.dataSource = new MatTableDataSource<Logbooks>(data);
  }

  async reloadLogbooks(resetSort = true, search?: string) {
    if (search !== null && search !== undefined) this.dataService.searchString = search;
    if (resetSort) {
      this.sort.active = '';
      this.sort.direction = '';
      this.sort.sort({ id: '', start: 'asc', disableClear: false });
      this.paginator.pageIndex = 0;
      this._config = JSON.parse(JSON.stringify(this.config));
    }
    await this.getLogbooks();
  }

  openLogbook(row: string) {
    this.logbookSelected(row);
    this.router.navigateByUrl(`/logbooks/${encodeURIComponent(row)}/dashboard`);
  }

  /** Loaded, and there is nothing to show. */
  get isEmpty() {
    return !!this.isLoaded && !this.dataSource?.data?.length;
  }

  /** Colour of the placeholder shown for a logbook without a cover image. */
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
    await this.reloadLogbooks(false);
  }

  async deleteLogbook(logbookId: string) {
    await this.dataService.deleteLogbook(logbookId);
    await this.reloadLogbooks(false);
  }

  logbookSelected(logbookId: string) {
    this.logbookSelection.emit(logbookId);
  }
}

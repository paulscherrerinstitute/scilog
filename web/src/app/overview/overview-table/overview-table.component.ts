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
  sorted: Sort = { active: '', direction: '' };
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

  onSortChange(sorted: Sort): void {
    this.sorted = sorted;
    this.paginator.pageIndex = 0;
    this._config.view.order = [`${sorted.active || 'defaultOrder'} ${sorted.direction || 'DESC'}`];
    this.getLogbooks();
  }

  onPageChange(): void {
    this.getLogbooks();
  }

  private requests = 0;

  private async itemsCount() {
    this.totalItems = (await this.dataService.getCount(this._config)).count;
  }

  async getLogbooks() {
    const request = ++this.requests;
    this.isLoaded = false;
    const data = await this.dataService.getDataBuffer(
      this.paginator.pageIndex * this.paginator.pageSize,
      this.paginator.pageSize,
      this._config,
    );
    if (request !== this.requests) return;
    this.isLoaded = true;
    this.dataSource = new MatTableDataSource<Logbooks>(data);
  }

  async reloadLogbooks(resetSort = true, search?: string) {
    if (search !== null && search !== undefined) this.dataService.searchString = search;
    if (resetSort) {
      this.sorted = { active: '', direction: '' };
      this.paginator.pageIndex = 0;
      this._config = JSON.parse(JSON.stringify(this.config));
    }
    await this.getLogbooks();
  }

  openLogbook(row: string, event?: MouseEvent) {
    if (event?.ctrlKey || event?.metaKey || event?.shiftKey || event?.altKey) return;
    if (window.getSelection()?.toString()) return;
    this.logbookSelected(row);
    this.router.navigateByUrl(`/logbooks/${encodeURIComponent(row)}/dashboard`);
  }

  get isEmpty() {
    return !!this.isLoaded && !this.dataSource?.data?.length;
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

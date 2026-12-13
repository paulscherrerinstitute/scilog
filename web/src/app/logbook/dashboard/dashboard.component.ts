import { Component, HostListener, OnDestroy, effect, linkedSignal } from '@angular/core';
import {
  CompactType,
  DisplayGrid,
  GridsterConfig,
  GridsterItem,
  GridType,
  Gridster,
} from 'angular-gridster2';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ViewsService } from '@shared/views.service';
import { WidgetConfig } from '@model/config';
import { Hotkeys } from '@shared/hotkeys.service';
import { DashboardEditService } from '@shared/dashboard-edit.service';
import { ComponentCanDeactivate } from '../core/navigation-guard-service';
import { ResizedDirective } from '../../core/directives/resized.directive';
import { MatIconButton, MatButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';
import { DashboardItemComponent } from './dashboard-item/dashboard-item.component';

@Component({
  selector: 'app-dashboard',
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.scss'],
  imports: [
    ResizedDirective,
    MatIconButton,
    MatTooltip,
    MatIcon,
    MatButton,
    Gridster,
    GridsterItem,
    DashboardItemComponent,
  ],
})
export class DashboardComponent implements ComponentCanDeactivate, OnDestroy {
  readonly dashboard = linkedSignal(() => this.views.widgetConfigs());

  readonly optionsEdit: GridsterConfig;
  readonly editMode = this.dashboardEdit.editing;

  readonly options: GridsterConfig = {
    gridType: GridType.Fit,
    compactType: CompactType.None,
    margin: 12,
    outerMargin: true,
    outerMarginTop: 16,
    outerMarginRight: 16,
    outerMarginBottom: 16,
    outerMarginLeft: 16,
    useTransformPositioning: true,
    mobileBreakpoint: 640,
    minCols: 1,
    maxCols: 100,
    minRows: 1,
    maxRows: 100,
    minColWidth: 300,
    maxItemCols: 100,
    minItemCols: 1,
    maxItemRows: 100,
    minItemRows: 1,
    maxItemArea: 2500,
    minItemArea: 1,
    defaultItemCols: 1,
    defaultItemRows: 1,
    // fixedColWidth: 105,
    // fixedRowHeight: 105,
    keepFixedHeightInMobile: false,
    keepFixedWidthInMobile: false,
    scrollSensitivity: 10,
    scrollSpeed: 20,
    enableEmptyCellClick: false,
    enableEmptyCellContextMenu: false,
    enableEmptyCellDrop: false,
    enableEmptyCellDrag: false,
    enableOccupiedCellDrop: false,
    emptyCellDragMaxCols: 50,
    emptyCellDragMaxRows: 50,
    ignoreMarginInRow: false,
    draggable: {
      enabled: false,
    },
    resizable: {
      enabled: false,
    },
    swap: true,
    pushItems: true,
    disablePushOnDrag: false,
    disablePushOnResize: false,
    pushDirections: { north: true, east: true, south: true, west: true },
    pushResizeItems: false,
    displayGrid: DisplayGrid.None,
    disableWindowResize: false,
    disableWarnings: false,
    scrollToNewItems: false,
  };

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private views: ViewsService,
    private hotkeys: Hotkeys,
    private dashboardEdit: DashboardEditService,
  ) {
    this.optionsEdit = structuredClone(this.options);
    this.optionsEdit.draggable = { enabled: true };
    this.optionsEdit.resizable = { enabled: true };
    this.optionsEdit.displayGrid = DisplayGrid.Always;
    this.optionsEdit.outerMarginTop = 4;

    effect(() => {
      if (!this.views.view()) this.editMode.set(false);
    });
    this.dashboardEdit.toggles.pipe(takeUntilDestroyed()).subscribe(() => this.editGrid());
    this.hotkeys
      .addShortcut({
        keys: 'shift.control.d',
        description: { label: 'Add a widget', group: 'Dashboard' },
      })
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.addItemToDashboard('right'));
  }

  /** Commit the full Gridster layout when editing ends. */
  editGrid(): void {
    if (!this.views.view()) return;
    this.editMode.update((editing) => !editing);
    if (this.editMode()) this.dashboard.update((items) => items.map((item) => ({ ...item })));
    else this.views.updateAllWidgets(this.dashboard());
  }

  removeItem($event: MouseEvent | TouchEvent, item: WidgetConfig): void {
    $event.preventDefault();
    $event.stopPropagation();
    this.dashboard.update((items) => items.filter((entry) => entry !== item));
  }

  addItemToDashboard(position?: 'left' | 'right'): void {
    if (!this.views.view()) return;
    this.dashboard.update((items) => {
      const placed = position && items.length;
      const widget: WidgetConfig = {
        x: placed && position === 'right' ? Math.max(...items.map((item) => item.x)) + 1 : 0,
        y: placed && position === 'right' ? Math.max(...items.map((item) => item.y)) : 0,
        cols: placed ? Math.min(...items.map((item) => item.cols)) : 1,
        rows: placed ? Math.min(...items.map((item) => item.rows)) : 1,
        config: { general: { type: '', title: '' }, filter: {}, view: {} },
      };
      return [...items, widget];
    });
    if (!this.editMode()) this.views.stageWidgets(this.dashboard());
  }

  openFullscreen(index: number): void {
    void this.router.navigate(['dashboard-item'], {
      relativeTo: this.route.parent,
      queryParams: { id: index },
    });
  }

  @HostListener('window:resize')
  onResized(): void {
    this.dashboardEdit.available.set(window.innerWidth >= 959);
  }

  ngOnDestroy(): void {
    this.dashboardEdit.available.set(false);
    this.dashboardEdit.editing.set(false);
  }

  @HostListener('window:beforeunload')
  canDeactivate(): boolean {
    return false;
  }
}

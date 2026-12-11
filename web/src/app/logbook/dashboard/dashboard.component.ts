import {
  Component,
  HostListener,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy,
  QueryList,
  ViewChildren,
} from '@angular/core';
import {
  CompactType,
  DisplayGrid,
  GridsterConfig,
  GridsterItem,
  GridType,
  Gridster,
} from 'angular-gridster2';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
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
  changeDetection: ChangeDetectionStrategy.Eager,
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
export class DashboardComponent implements OnInit, ComponentCanDeactivate, OnDestroy {
  urlPath: object;
  dashboard: WidgetConfig[] = [];
  itemToPush: GridsterItem;

  optionsEdit: GridsterConfig;
  renderContent = true;
  editMode = false;
  mobile = false;

  @ViewChildren(DashboardItemComponent) private tiles: QueryList<DashboardItemComponent>;

  options: GridsterConfig = {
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

  viewId: string;
  subscriptions: Subscription[] = [];

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private views: ViewsService,
    private hotkeys: Hotkeys,
    private dashboardEdit: DashboardEditService,
  ) {}

  ngOnInit(): void {
    this.optionsEdit = JSON.parse(JSON.stringify(this.options)); // seriously??? I cannot believe that's the only way to perform a deep copy of an object
    this.optionsEdit.draggable = { enabled: true };
    this.optionsEdit.resizable = { enabled: true };
    this.optionsEdit.displayGrid = DisplayGrid.Always;
    this.optionsEdit.outerMarginTop = 4;

    this.subscriptions.push(this.dashboardEdit.toggles.subscribe(() => this.editGrid()));

    this.subscriptions.push(
      this.hotkeys
        .addShortcut({
          keys: 'shift.control.d',
          description: { label: 'Add a widget', group: 'Dashboard' },
        })
        .subscribe(() => {
          this.addItemToDashboard('right');
        }),
    );
    this.subscriptions.push(
      this.views.currentWidgetConfigs.subscribe((config) => {
        if (config != null) {
          this.dashboard = config;
          this.setEditMode(false);
        }
      }),
    );

    this.subscriptions.push(
      this.views.guardViewChange(
        () =>
          (!this.editMode && !this.hasUnsent()) ||
          confirm('Change the view? What you have not sent or saved yet will be lost.'),
      ),
    );

    if (this.route.parent != null) {
      this.subscriptions.push(
        this.route.parent.url.subscribe((urlPath) => {
          this.urlPath = urlPath;
        }),
      );
    }
  }

  editGrid() {
    if (
      !this.editMode &&
      this.hasUnsent() &&
      !confirm('Rearrange the dashboard? What you have not sent yet will be lost.')
    ) {
      return;
    }
    this.setEditMode(!this.editMode);
    if (this.editMode) {
      this.dashboard = structuredClone(this.dashboard);
    } else {
      this.views.updateAllWidgets(this.dashboard);
    }
  }

  private setEditMode(editMode: boolean) {
    this.editMode = editMode;
    this.renderContent = !editMode;
    this.dashboardEdit.editing.set(editMode);
  }

  removeItem($event: MouseEvent | TouchEvent, item): void {
    $event.preventDefault();
    $event.stopPropagation();
    this.dashboard.splice(this.dashboard.indexOf(item), 1);
  }

  addItemToDashboard(position = null): void {
    if (position == null) {
      this.dashboard.push({
        x: 0,
        y: 0,
        cols: 1,
        rows: 1,
        config: {
          general: {
            type: '',
            title: '',
          },
          filter: {},
          view: {},
        },
      });
    } else {
      let xMax: number = 0;
      let yMax: number = 0;
      let minWidth: number = 999;
      let minHeight: number = 999;
      this.dashboard.forEach((dashboardItem) => {
        if (dashboardItem.x > xMax) {
          xMax = dashboardItem.x;
        }
        if (dashboardItem.y > yMax) {
          yMax = dashboardItem.y;
        }
        if (dashboardItem.cols < minWidth) {
          minWidth = dashboardItem.cols;
        }
        if (dashboardItem.rows < minHeight) {
          minHeight = dashboardItem.rows;
        }
      });
      switch (position) {
        case 'left':
          this.dashboard.push({
            x: 0,
            y: 0,
            cols: minWidth,
            rows: minHeight,
            config: {
              general: {
                type: '',
                title: '',
              },
              filter: {},
              view: {},
            },
          });
          break;

        default:
          this.dashboard.push({
            x: xMax + 1,
            y: yMax,
            cols: minWidth,
            rows: minHeight,
            config: {
              general: {
                type: '',
                title: '',
              },
              filter: {},
              view: {},
            },
          });
          break;
      }
    }
  }

  openFullscreen(index: number) {
    let routerPath = '';
    for (const key in this.urlPath) {
      routerPath += '/' + this.urlPath[key]['path'];
    }
    // console.log("routerPath:", routerPath, $event["type"]);
    this.router.navigate([routerPath, 'dashboard-item'], { queryParams: { id: index } });
  }

  @HostListener('window:resize')
  onResized() {
    this.mobile = window.innerWidth < 959;
    this.dashboardEdit.available.set(!this.mobile);
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach((subscription) => subscription.unsubscribe());
    this.dashboardEdit.available.set(false);
    this.dashboardEdit.editing.set(false);
  }

  private hasUnsent(): boolean {
    return !!this.tiles?.some((tile) => tile.hasDraft());
  }

  @HostListener('window:beforeunload')
  canDeactivate(): boolean {
    return !this.editMode && !this.views.layoutUnsaved && !this.hasUnsent();
  }
}

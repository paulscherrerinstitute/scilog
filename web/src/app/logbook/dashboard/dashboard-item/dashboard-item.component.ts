import {
  Component,
  OnInit,
  Input,
  Output,
  EventEmitter,
  ViewChild,
  HostListener,
  OnDestroy,
  ChangeDetectionStrategy,
} from '@angular/core';
import { MatDialogConfig, MatDialog } from '@angular/material/dialog';
import { WidgetPreferencesComponent } from '../../widgets/widget-preferences/widget-preferences.component';
import { LogbookItemComponent } from '../../widgets/logbook-item/logbook-item.component';
import { ActivatedRoute, ParamMap } from '@angular/router';
import { ViewsService } from '@shared/views.service';
import { Subscription } from 'rxjs';
import { ExportDialogComponent } from './export-dialog/export-dialog.component';
import { WidgetItemConfig } from '@model/config';
import { ComponentCanDeactivate } from '../../core/navigation-guard-service';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';
import { ChatComponent } from '../../widgets/chat/chat.component';
import { TodosComponent } from '../../widgets/todos/todos.component';
import { SnippetViewerComponent } from '../../widgets/snippet-viewer/snippet-viewer.component';
import { ScicatViewerComponent } from '../../widgets/scicat-viewer/scicat-viewer.component';

const hasEntryBox = (config?: WidgetItemConfig) =>
  config?.general.type === 'logbook' && !config.general.readonly;

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-dashboard-item',
  templateUrl: './dashboard-item.component.html',
  styleUrls: ['./dashboard-item.component.scss'],
  host: { '[class.is-page]': '!dashboardView' },
  imports: [
    MatButton,
    MatIconButton,
    MatTooltip,
    MatIcon,
    LogbookItemComponent,
    ChatComponent,
    TodosComponent,
    SnippetViewerComponent,
    ScicatViewerComponent,
  ],
})
export class DashboardItemComponent implements OnInit, ComponentCanDeactivate, OnDestroy {
  @Input()
  configIndex: number;

  config: WidgetItemConfig;

  @Output() openFullscreen = new EventEmitter<any>();

  @Output() openWidgetPreferences = new EventEmitter<any>();

  @ViewChild(LogbookItemComponent) logbookChild: LogbookItemComponent;

  subscriptions: any[] = [];
  dashboardView = true;
  viewSubscription: Subscription = null;

  constructor(
    private dialog: MatDialog,
    private route: ActivatedRoute,
    private views: ViewsService,
  ) {}

  ngOnInit(): void {
    this.subscriptions.push(
      this.route.queryParamMap.subscribe((params) => {
        const index = this.widgetIndex(params);
        if (index !== null) {
          this.configIndex = index;
          this.dashboardView = false;
        }
        if (this.viewSubscription != null) {
          this.viewSubscription.unsubscribe();
        }
        this.viewSubscription = this.views.currentWidgetConfigs.subscribe((config) => {
          if (config != null && config.length > 0 && this.configIndex < config.length) {
            this.config = config[this.configIndex].config;
          }
        });
      }),
    );
    this.subscriptions.push(
      this.views.guardViewChange(
        (next) =>
          this.dashboardView ||
          !this.hasDraft() ||
          hasEntryBox(next.configuration.widgetConfig[this.configIndex]?.config) ||
          confirm('Change the view? What you have not sent yet will be lost.'),
      ),
    );
  }

  private widgetIndex(params: ParamMap): number | null {
    const id = params.get('id');
    // only digits (0-9), at least one: rejects empty, negative, decimal or hex ids
    return id !== null && /^\d+$/.test(id) ? Number(id) : null;
  }

  requestFullscreen() {
    this.openFullscreen.emit(this.configIndex);
  }

  exportLogbook() {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = 'dialog';
    dialogConfig.disableClose = true;
    dialogConfig.data = this.config;
    this.dialog.open(ExportDialogComponent, dialogConfig);
  }

  async openPreferences() {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = false;
    dialogConfig.disableClose = true;
    dialogConfig.data = { config: this.config, hasUnsent: () => this.hasDraft() };
    const dialogRef = this.dialog.open(WidgetPreferencesComponent, dialogConfig);
    let data = await dialogRef.afterClosed().toPromise();
    if (data) {
      this.views.updateWidgetConfig(data, this.configIndex);
      this.config = data;
      switch (this.config.general.type) {
        case 'logbook':
          this.logbookChild.ngOnInit();
          break;
        default:
          break;
      }
    }
  }
  ngOnDestroy(): void {
    this.subscriptions.forEach((subscription) => subscription.unsubscribe());
  }

  hasDraft(): boolean {
    return !!this.logbookChild?.hasUnsent();
  }

  @HostListener('window:beforeunload')
  canDeactivate(onlyNewQuery?: ParamMap): boolean {
    if (!onlyNewQuery) return !this.hasDraft() && !this.views.layoutUnsaved;
    const index = this.widgetIndex(onlyNewQuery);
    return index === null || index === this.configIndex || !this.hasDraft();
  }
}

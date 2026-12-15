import {
  Component,
  OnInit,
  Input,
  Output,
  EventEmitter,
  DestroyRef,
  inject,
  HostListener,
  ChangeDetectionStrategy,
} from '@angular/core';
import { MatDialogConfig, MatDialog } from '@angular/material/dialog';
import { WidgetPreferencesComponent } from '../../widgets/widget-preferences/widget-preferences.component';
import { LogbookItemComponent } from '../../widgets/logbook-item/logbook-item.component';
import { ActivatedRoute } from '@angular/router';
import { ViewsService } from '@shared/views.service';
import { combineLatest } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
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
export class DashboardItemComponent implements OnInit, ComponentCanDeactivate {
  @Input()
  configIndex: number;

  config: WidgetItemConfig;

  @Output() openFullscreen = new EventEmitter<any>();

  @Output() openWidgetPreferences = new EventEmitter<any>();

  private readonly destroyRef = inject(DestroyRef);
  dashboardView = true;

  constructor(
    private dialog: MatDialog,
    private route: ActivatedRoute,
    private views: ViewsService,
  ) {}

  ngOnInit(): void {
    combineLatest([this.route.queryParamMap, this.views.currentWidgetConfigs])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([params, widgets]) => {
        const id = params.get('id');
        if (id !== null && /^\d+$/.test(id)) {
          this.configIndex = Number(id);
          this.dashboardView = false;
        }
        this.config = widgets?.[this.configIndex]?.config;
      });
  }

  requestFullscreen(): void {
    this.openFullscreen.emit(this.configIndex);
  }

  exportLogbook(): void {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = 'dialog';
    dialogConfig.disableClose = true;
    dialogConfig.data = this.config;
    this.dialog.open(ExportDialogComponent, dialogConfig);
  }

  openPreferences(): void {
    const config = this.config;
    const index = this.configIndex;
    if (!config) return;
    this.dialog
      .open(WidgetPreferencesComponent, {
        autoFocus: false,
        disableClose: true,
        data: { config: structuredClone(config) },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((edited: WidgetItemConfig | undefined) => {
        if (edited && this.config === config && this.configIndex === index) {
          this.views.updateWidgetConfig(edited, index);
        }
      });
  }

  @HostListener('window:beforeunload')
  canDeactivate(): boolean {
    if (false) return true;
    return false;
  }
}

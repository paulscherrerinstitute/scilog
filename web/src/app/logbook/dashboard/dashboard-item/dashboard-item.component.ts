import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  TemplateRef,
  ViewChild,
  input,
  viewChild,
  computed,
  output,
  DestroyRef,
  inject,
  HostListener,
} from '@angular/core';
import { MatDialogConfig, MatDialog } from '@angular/material/dialog';
import { WidgetPreferencesComponent } from '../../widgets/widget-preferences/widget-preferences.component';
import { LogbookItemComponent } from '../../widgets/logbook-item/logbook-item.component';
import { ActivatedRoute } from '@angular/router';
import { ViewsService } from '@shared/views.service';

import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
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
  selector: 'app-dashboard-item',
  templateUrl: './dashboard-item.component.html',
  styleUrls: ['./dashboard-item.component.scss'],
  host: { '[class.is-page]': '!dashboardView' },
  imports: [
    NgTemplateOutlet,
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
export class DashboardItemComponent implements ComponentCanDeactivate {
  private readonly composer = viewChild<LogbookItemComponent | TodosComponent | ChatComponent>(
    'composer',
  );
  readonly itemIndex = input<number>();
  private readonly params = toSignal(this.route.queryParamMap);
  private readonly pageIndex = computed(() => {
    const id = this.params()?.get('id');
    return id && /^\d+$/.test(id) ? Number(id) : undefined;
  });

  get dashboardView(): boolean {
    return !this.mobilePage() && this.itemIndex() !== undefined;
  }

  get configIndex(): number | undefined {
    return this.itemIndex() ?? this.pageIndex();
  }

  get config(): WidgetItemConfig | undefined {
    return this.views.widgetConfigs()[this.configIndex]?.config;
  }

  readonly mobilePage = input(false);
  @ViewChild('actions', { static: true }) actions: TemplateRef<unknown>;
  readonly collapse = output<void>();
  readonly remove = output<void>();
  private readonly destroyRef = inject(DestroyRef);

  constructor(
    private dialog: MatDialog,
    private route: ActivatedRoute,
    private views: ViewsService,
  ) {}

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
          if (
            config.general.type === 'logbook' &&
            edited.filter?.targetId !== config.filter?.targetId &&
            this.composer()?.hasDraft() &&
            !confirm('Discard the draft and change this widget?')
          )
            return;
          this.views.updateWidgetConfig(edited, index);
        }
      });
  }

  @HostListener('window:beforeunload')
  canDeactivate(): boolean {
    return !this.composer()?.hasDraft();
  }
}

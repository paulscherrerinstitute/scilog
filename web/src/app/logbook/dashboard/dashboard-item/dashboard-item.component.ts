import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  TemplateRef,
  ViewChild,
  input,
  viewChild,
  output,
  DestroyRef,
  inject,
} from '@angular/core';
import { MatDialogConfig, MatDialog } from '@angular/material/dialog';
import { WidgetPreferencesComponent } from '../../widgets/widget-preferences/widget-preferences.component';
import { LogbookItemComponent } from '../../widgets/logbook-item/logbook-item.component';
import { ViewsService } from '@shared/views.service';

import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ExportDialogComponent } from './export-dialog/export-dialog.component';
import { WidgetItemConfig } from '@model/config';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';
import { ChatComponent } from '../../widgets/chat/chat.component';
import { TasksComponent } from '../../widgets/tasks/tasks.component';
import { SnippetViewerComponent } from '../../widgets/snippet-viewer/snippet-viewer.component';
import { ScicatViewerComponent } from '../../widgets/scicat-viewer/scicat-viewer.component';

@Component({
  selector: 'app-dashboard-item',
  templateUrl: './dashboard-item.component.html',
  styleUrls: ['./dashboard-item.component.scss'],
  host: { '[class.is-page]': 'mobilePage()' },
  imports: [
    NgTemplateOutlet,
    MatButton,
    MatIconButton,
    MatTooltip,
    MatIcon,
    LogbookItemComponent,
    ChatComponent,
    TasksComponent,
    SnippetViewerComponent,
    ScicatViewerComponent,
  ],
})
export class DashboardItemComponent {
  private readonly composer = viewChild<LogbookItemComponent | TasksComponent | ChatComponent>(
    'composer',
  );
  readonly widgetId = input.required<string>();
  readonly config = computed(
    () => this.views.dashboardPanels().find((item) => item.id === this.widgetId())?.config,
  );

  readonly mobilePage = input(false);
  @ViewChild('actions', { static: true }) actions: TemplateRef<unknown>;
  readonly collapse = output<void>();
  readonly remove = output<void>();
  private readonly destroyRef = inject(DestroyRef);

  constructor(
    private dialog: MatDialog,
    private views: ViewsService,
  ) {}

  exportLogbook(): void {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = 'dialog';
    dialogConfig.disableClose = true;
    dialogConfig.data = this.config();
    this.dialog.open(ExportDialogComponent, dialogConfig);
  }

  openPreferences(): void {
    const config = this.config();
    const id = this.widgetId();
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
        if (!edited || this.config() !== config || this.widgetId() !== id) return;
        const removesComposer =
          edited.general.type !== config.general.type ||
          edited.general.readonly ||
          edited.filter?.targetId !== config.filter?.targetId;
        if (
          removesComposer &&
          this.hasDraft() &&
          !confirm('Discard the draft and change this widget?')
        )
          return;
        this.views.updateWidgetConfig(edited, id);
      });
  }

  hasDraft(): boolean {
    return !!this.composer()?.hasDraft();
  }
}

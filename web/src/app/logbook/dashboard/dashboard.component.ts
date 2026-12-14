import { v4 as uuid } from 'uuid';
import { ScrollToElementService } from '../core/scroll-to-element.service';
import {
  Injector,
  afterNextRender,
  ChangeDetectorRef,
  effect,
  untracked,
  Component,
  ElementRef,
  HostListener,
  TemplateRef,
  ViewChild,
  ViewContainerRef,
  viewChildren,
  EmbeddedViewRef,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButton } from '@angular/material/button';
import { NgTemplateOutlet } from '@angular/common';
import type { DockviewGroupPanel, SerializedDockview } from 'dockview';
import { firstValueFrom } from 'rxjs';
import { DockviewLayout } from './dockview-layout';
import { ViewsService } from '@shared/views.service';
import { WidgetConfig } from '@model/config';

import { MatDialog } from '@angular/material/dialog';
import { confirmWith } from '@shared/confirm/confirm-dialog.component';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { WidgetPreferencesComponent } from '../widgets/widget-preferences/widget-preferences.component';
import { DashboardState, WidgetType } from '@shared/dashboard-state';
import { ComponentCanDeactivate } from '../core/navigation-guard-service';
import { DashboardItemComponent } from './dashboard-item/dashboard-item.component';

@Component({
  selector: 'app-dashboard',
  host: { '[class.tasks-open]': 'dashboard.available() && dashboard.activeId() !== null' },
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.scss'],
  imports: [MatButton, NgTemplateOutlet, DashboardItemComponent],
})
export class DashboardComponent implements ComponentCanDeactivate {
  @ViewChild('dock', { static: true }) private dock: ElementRef<HTMLElement>;
  @ViewChild('widget', { static: true }) private widget: TemplateRef<{ $implicit: WidgetConfig }>;
  @ViewChild('header', { static: true }) private header: TemplateRef<{
    $implicit: DockviewGroupPanel;
  }>;
  private readonly items = viewChildren(DashboardItemComponent);

  @ViewChild('phone', { static: true }) private phone: ElementRef<HTMLElement>;
  protected readonly widgets = this.views.widgetConfigs;
  private layout?: DockviewLayout;
  private suspendedLayout?: SerializedDockview;
  private readonly mounted = new Map<string, EmbeddedViewRef<{ $implicit: WidgetConfig }>>();

  constructor(
    private views: ViewsService,
    private injector: Injector,
    private scroll: ScrollToElementService,
    private dialog: MatDialog,
    private logbookInfo: LogbookInfoService,
    private changeDetector: ChangeDetectorRef,
    protected dashboard: DashboardState,
    private container: ViewContainerRef,
  ) {
    this.dashboard.addWidget.pipe(takeUntilDestroyed()).subscribe((type) => this.addWidget(type));

    this.dashboard.toggleTasks.pipe(takeUntilDestroyed()).subscribe(() => {
      if (this.layout) this.setTasksVisible(!this.layout.tasksOpen);
    });

    // Only leaving the view destroys its editors. A breakpoint change just moves their nodes.
    effect((onCleanup) => {
      if (!this.views.selection()) return;
      onCleanup(() => {
        for (const view of this.mounted.values()) view.destroy();
        this.mounted.clear();
      });
    });

    effect((onCleanup) => {
      const selection = this.views.selection();
      const mobile = this.dashboard.mobile();
      if (!selection) return;
      this.dashboard.mounted.set(true);
      untracked(() => this.mount(mobile));
      onCleanup(() => {
        // Keep tab selection local to this visit. Resizing should not save a personal view.
        if (this.views.selection() !== selection) this.suspendedLayout = undefined;
        else if (this.layout && this.dashboard.mobile())
          this.suspendedLayout = this.layout.snapshot();
        this.layout?.dispose();
        this.layout = undefined;
        this.dashboard.activeId.set(null);
        this.dashboard.mounted.set(false);
      });
    });

    effect(() => {
      const widgets = this.widgets();
      const request = this.dashboard.selection();
      untracked(() => {
        for (const widget of widgets) this.layout?.setTitle(widget);
        const target = request && widgets.find((w) => w.id === request.id);
        if (target) {
          this.dashboard.selection.set(null);
          this.show(target);
          if (request.snippetId)
            afterNextRender(
              () =>
                this.scroll.select({
                  widgetId: target.id,
                  config: target.config,
                  event: { id: request.snippetId },
                }),
              { injector: this.injector },
            );
        }
      });
    });
  }

  private mount(mobile: boolean) {
    const widgets = this.widgets();
    if (mobile) {
      const first =
        widgets.find((w) => w.config.general.type === 'logbook') ??
        widgets.find((w) => w.config.general.type !== 'graph');
      if (first) this.show(first);
      return;
    }
    const panels = widgets.filter((w) => w.config.general.type !== 'graph');
    for (const item of panels) this.render(item);
    const layout = new DockviewLayout(
      this.dock.nativeElement,
      (id) => this.mounted.get(id).rootNodes[0],
      (group) => {
        const element = document.createElement('div');
        const view = this.container.createEmbeddedView(this.header, { $implicit: group });
        element.append(...view.rootNodes);
        return { element, init() {}, dispose: () => view.destroy() };
      },
      () => this.changeDetector.markForCheck(),
      (snapshot) => this.views.updateLayout(snapshot),
    );
    this.layout = layout;
    layout.restore(panels, this.suspendedLayout ?? this.views.view().configuration.dockviewLayout);
    this.suspendedLayout = undefined;
    this.syncTasks();
  }

  private render(item: WidgetConfig): HTMLElement {
    if (!this.mounted.has(item.id)) {
      this.mounted.set(
        item.id,
        this.container.createEmbeddedView(this.widget, { $implicit: item }),
      );
    }
    return this.mounted.get(item.id).rootNodes[0];
  }

  protected actionsFor(group: DockviewGroupPanel) {
    return this.items().find((item) => item.widgetId() === group.activePanel?.id)?.actions;
  }

  private syncTasks() {
    this.dashboard.activeId.set(
      this.layout.tasksOpen
        ? this.widgets().find((w) => w.config.general.type === 'tasks')?.id
        : null,
    );
  }

  private show(item: WidgetConfig) {
    if (this.dashboard.mobile()) {
      this.phone.nativeElement.append(this.render(item));
      this.dashboard.activeId.set(item.id);
      return;
    }
    if (item.config.general.type === 'tasks') this.setTasksVisible(true);
    else this.layout.show(item.id);
  }

  protected setTasksVisible(visible: boolean) {
    if (!this.layout || this.layout.tasksOpen === visible) return;
    this.layout.setTasksVisible(visible);
    this.syncTasks();
    this.views.updateLayout(this.layout.snapshot());
  }

  async confirmRemoval(item: WidgetConfig) {
    const confirmed = await confirmWith(this.dialog, {
      title: 'Remove ' + (item.config.general.title || 'this widget') + '?',
      message:
        'This removes the widget from your dashboard. Saved entries and tasks stay in the logbook. Unsent drafts in this widget will be lost.',
      confirmLabel: 'Remove widget',
      danger: true,
    });

    if (!confirmed || !this.layout || !this.widgets().includes(item)) return;
    this.layout.remove(item.id);
    this.mounted.get(item.id)?.destroy();
    this.mounted.delete(item.id);
    this.views.updateAllWidgets(
      this.widgets().filter((w) => w !== item),
      this.layout.snapshot(),
    );
  }

  private async addWidget(type: WidgetType) {
    const view = this.views.selection();
    if (!this.layout || !view) return;
    if (type === 'tasks' && this.widgets().some((w) => w.config.general.type === 'tasks')) return;
    const titles = {
      logbook: 'Logbook',
      tasks: 'Tasks',
      snippetViewer: 'Single entry',
      scicatViewer: 'SciCat datasets',
    };
    const existing = this.widgets().filter((item) => item.config.general.type === type);
    let suffix = existing.length + 1;
    let title = existing.length ? titles[type] + ' ' + suffix : titles[type];
    while (existing.some((item) => item.config.general.title === title)) {
      title = titles[type] + ' ' + ++suffix;
    }
    const item: WidgetConfig = {
      id: uuid(),
      config: { general: { type, title }, filter: {}, view: {} },
    };
    if (type === 'logbook' || type === 'tasks') {
      const defaults = this.views.defaultConfig.find(
        (widget) => widget.config.general.type === type,
      );
      item.config = structuredClone(defaults.config);
      item.config.general.title = title;
      item.config.filter.targetId = this.logbookInfo.logbookInfo.id;
    } else if (type === 'snippetViewer') {
      const dialog = this.dialog.open(WidgetPreferencesComponent, {
        autoFocus: false,
        data: { config: item.config, addingEntry: true },
      });
      const config = await firstValueFrom(dialog.afterClosed());
      if (!config || !this.layout || this.views.selection() !== view) return;
      item.config = config;
    }

    this.render(item);
    this.layout.add(item);
    this.views.updateAllWidgets([...this.widgets(), item], this.layout.snapshot());
    this.syncTasks();
  }

  @HostListener('window:beforeunload')
  canDeactivate(): boolean {
    return false;
  }
}

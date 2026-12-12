import {
  ChangeDetectorRef,
  effect,
  untracked,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  TemplateRef,
  ViewChild,
  ViewContainerRef,
  viewChildren,
} from '@angular/core';
import { MatButton } from '@angular/material/button';
import { NgTemplateOutlet } from '@angular/common';
import {
  createDockview,
  DefaultTab,
  DockviewApi,
  DockviewGroupPanel,
  IContentRenderer,
  themeLight,
} from 'dockview';
import { firstValueFrom, Subscription } from 'rxjs';
import { ViewsService } from '@shared/views.service';
import { WidgetConfig } from '@model/config';
import { Views } from '@model/views';
import { MatDialog } from '@angular/material/dialog';
import { confirmWith } from '@shared/confirm/confirm-dialog.component';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { WidgetPreferencesComponent } from '../widgets/widget-preferences/widget-preferences.component';
import { DashboardEditService, WidgetType } from '@shared/dashboard-edit.service';
import { ComponentCanDeactivate } from '../core/navigation-guard-service';
import { DashboardItemComponent } from './dashboard-item/dashboard-item.component';

@Component({
  selector: 'app-dashboard',
  host: { '[class.tasks-open]': 'dashboardEdit.activeTask() !== null' },
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.scss'],
  imports: [MatButton, NgTemplateOutlet, DashboardItemComponent],
})
export class DashboardComponent implements OnInit, ComponentCanDeactivate, OnDestroy {
  @ViewChild('dock', { static: true }) private dock: ElementRef<HTMLElement>;
  @ViewChild('widget', { static: true }) private widget: TemplateRef<{ $implicit: WidgetConfig }>;
  dashboard: WidgetConfig[] = [];
  @ViewChild('header', { static: true }) private header: TemplateRef<{
    $implicit: DockviewGroupPanel;
  }>;
  private readonly items = viewChildren(DashboardItemComponent);
  private resizing = false;
  private dragFromHandle = false;
  mobile = false;
  private api: DockviewApi;
  private loadedView: Views;
  private readonly subscriptions = new Subscription();
  private nextId = 0;
  // Lazily retain visited phone pages so switching sections preserves unfinished entries.
  protected readonly visited = new Set<number>();

  constructor(
    private views: ViewsService,
    private dialog: MatDialog,
    private logbookInfo: LogbookInfoService,
    private changeDetector: ChangeDetectorRef,
    protected dashboardEdit: DashboardEditService,
    private container: ViewContainerRef,
  ) {
    effect(() => {
      const widgets = this.views.widgetConfigs();
      untracked(() => {
        const view = this.views.view();
        const changed =
          !!view !== !!this.loadedView ||
          widgets.length !== this.dashboard.length ||
          widgets.some((widget, index) => widget !== this.dashboard[index]);
        this.loadedView = view;
        this.dashboard = widgets;
        this.dashboardEdit.available.set(!this.mobile && !!view);
        if (this.mobile) {
          if (changed) this.showMobileWidget();
        } else if (changed) this.loadLayout();
        else this.syncPreferences();
        this.changeDetector.markForCheck();
      });
    });
  }

  ngOnInit(): void {
    this.subscriptions.add(
      this.dashboardEdit.selectWidget.subscribe((index) => this.selectWidget(index)),
    );
    this.subscriptions.add(this.dashboardEdit.addWidget.subscribe((type) => this.addWidget(type)));
    this.onResized();
  }

  private mountDock() {
    this.api = createDockview(this.dock.nativeElement, {
      theme: { ...themeLight, gap: 12 },
      disableFloatingGroups: true,
      keyboardNavigation: true,
      // Dockview uses strict left/right thresholds. Include the exact midpoint.
      dropOverlayModel: ({ location }) =>
        location === 'tab' ? { activationSize: { type: 'percentage', value: 50.01 } } : undefined,
      defaultTabComponent: 'widget',
      createTabComponent: ({ id }) => {
        const tab = new DefaultTab();
        const grip = document.createElement('span');
        grip.className = 'dash__grip';
        grip.title = 'Drag to move or group this widget';
        grip.setAttribute('aria-hidden', 'true');
        tab.element.append(grip);
        // Only the grip needs Dockview's deferred activation for native dragging.
        tab.element.addEventListener('pointerdown', (event) => {
          if (event.button !== 0 || event.target === grip) return;
          const panel = this.api.getPanel(id);
          if (panel && !panel.api.isActive) panel.api.setActive();
        });
        return tab;
      },
      createRightHeaderActionComponent: (group) => {
        const element = document.createElement('div');
        const view = this.container.createEmbeddedView(this.header, { $implicit: group });
        element.append(...view.rootNodes);
        return { element, init: () => {}, dispose: () => view.destroy() };
      },
      defaultRenderer: 'always',
      getTabContextMenuItems: () => [],
      createComponent: () => this.renderWidget(),
      createWatermarkComponent: () => ({ element: document.createElement('div'), init: () => {} }),
    });
    // Dockview also makes the empty strip draggable as a whole group.
    this.api.onWillDragGroup(({ nativeEvent }) => nativeEvent.preventDefault());
    this.api.onWillDragPanel(({ nativeEvent }) => {
      if (!this.dragFromHandle) nativeEvent.preventDefault();
    });
    this.api.onDidActivePanelChange(() => this.changeDetector.markForCheck());
    this.api.onDidMutateLayout(({ kind }) => {
      if (kind === 'move') this.views.updateLayout(this.api.toJSON());
    });
    // Dockview binds Delete on the tab strip. Remove widgets only after confirmation.
    this.dock.nativeElement.addEventListener('keydown', this.onTabKey, true);
    this.loadLayout();
  }

  protected actionsFor(group: DockviewGroupPanel) {
    const index = group.activePanel?.params.index;
    return this.items().find((item) => item.configIndex === index)?.actions;
  }

  @HostListener('pointerdown', ['$event'])
  onPointerDown(event: PointerEvent) {
    const target = event.target as Element;
    this.dragFromHandle = !!target.closest('.dash__grip');
    const divider = target.closest<HTMLElement>('.dv-sash');
    this.resizing = !!divider;
    if (divider) {
      // WebKit can restore the last editable selection as the divider moves.
      event.preventDefault();
      divider.tabIndex = -1;
      divider.focus({ preventScroll: true });
    }
  }

  @HostListener('window:pointerup')
  onResizeEnd() {
    if (this.resizing && this.api) this.views.updateLayout(this.api.toJSON());
    this.resizing = false;
  }

  private showMobileWidget() {
    const log = this.dashboard.findIndex((item) => item.config.general.type === 'logbook');
    const first =
      log >= 0 ? log : this.dashboard.findIndex((item) => item.config.general.type !== 'graph');
    this.visited.clear();
    if (first >= 0) this.visited.add(first);
    this.dashboardEdit.mobileWidget.set(first >= 0 ? first : null);
  }

  protected selectWidget(index: number) {
    if (this.mobile) {
      this.visited.add(index);
      this.dashboardEdit.mobileWidget.set(index);
      return;
    }
    const panel = this.api.panels.find((p) => p.params.index === index);
    if (!panel) return;
    if (panel.api.location.type === 'edge') {
      const open = !this.api.isEdgeGroupVisible('left');
      this.api.setEdgeGroupVisible('left', open);
      this.dashboardEdit.activeTask.set(open ? index : null);
      if (open) panel.api.setActive();
      this.views.updateLayout(this.api.toJSON());
    } else {
      panel.api.setActive();
      panel.focus();
    }
  }

  private readonly onTabKey = (event: KeyboardEvent) => {
    if (
      (event.target as HTMLElement).closest('.dv-tab') &&
      ['Delete', 'Backspace'].includes(event.key)
    ) {
      event.stopPropagation();
      event.preventDefault();
    }
  };

  private renderWidget(): IContentRenderer {
    const element = document.createElement('div');
    element.style.height = '100%';
    let destroy: () => void;
    return {
      element,
      init: ({ params }) => {
        const item = this.dashboard[params.index];
        const view = this.container.createEmbeddedView(this.widget, { $implicit: item });
        element.append(...view.rootNodes);
        destroy = () => view.destroy();
      },
      dispose: () => destroy?.(),
    };
  }

  private clearLayout() {
    this.dashboardEdit.activeTask.set(null);
    this.api.clear();
    if (this.api.getEdgeGroup('left')) this.api.removeEdgeGroup('left');
  }

  private loadLayout() {
    this.clearLayout();
    const layout = this.loadedView?.configuration.dockviewLayout;
    // Older views can reference the same logbook task list more than once.
    const tasks = this.dashboard.find((item) => item.config.general.type === 'tasks');
    const visible = this.dashboard.filter((item) => {
      const type = item.config.general.type;
      return type !== 'graph' && (type !== 'tasks' || item === tasks);
    });
    if (layout) {
      try {
        this.api.fromJSON(layout);
        const items = new Set(this.api.panels.map((panel) => this.dashboard[panel.params.index]));
        const taskPanel = this.api.getGroup('tasks')?.activePanel;
        if (
          (tasks ? taskPanel && this.dashboard[taskPanel.params.index] === tasks : !taskPanel) &&
          items.size === this.api.panels.length &&
          items.size === visible.length &&
          visible.every((item) => items.has(item))
        ) {
          this.configureTasks();
          this.syncPreferences();
          return;
        }
      } catch (error) {
        console.warn('Could not restore dashboard layout', error);
      }
      this.clearLayout();
    }
    // Keep configuration indices stable for full-page links and widget preferences.
    visible.sort((a, b) => a.y - b.y || a.x - b.x);
    for (const item of visible) this.addPanel(item);
    this.syncTaskButton();
  }

  private configureTasks() {
    const side = this.api.groups.find((group) => group.id === 'tasks');
    if (!side) return;
    side.locked = 'no-drop-target';
    side.header.hidden = true;
  }

  private syncTaskButton() {
    const task = this.api.getGroup('tasks')?.activePanel;
    this.dashboardEdit.activeTask.set(
      task && this.api.isEdgeGroupVisible('left') ? task.params.index : null,
    );
  }

  private addPanel(item: WidgetConfig) {
    const tasks = item.config.general.type === 'tasks';
    if (tasks && !this.api.getEdgeGroup('left')) {
      this.api.addEdgeGroup('left', { id: 'tasks', initialSize: 340, minimumSize: 240 });
      this.configureTasks();
    }
    while (this.api.getPanel('widget-' + this.nextId)) this.nextId++;
    this.api.addPanel({
      id: 'widget-' + this.nextId++,
      component: 'widget',
      renderer: tasks ? 'onlyWhenVisible' : 'always',
      title: item.config.general.title || (tasks ? 'Tasks' : 'New widget'),
      params: { index: this.dashboard.indexOf(item) },
      position: tasks ? { referenceGroup: 'tasks', direction: 'within' } : { direction: 'right' },
    });
  }

  private syncPreferences() {
    for (const panel of this.api.panels) {
      const item = this.dashboard[panel.params.index];
      const { type, title } = item.config.general;
      const nextTitle = title || (type === 'tasks' ? 'Tasks' : 'New widget');
      if (panel.title !== nextTitle) panel.api.setTitle(nextTitle);
    }
    this.syncTaskButton();
    if (this.loadedView) this.loadedView.configuration.dockviewLayout = this.api.toJSON();
  }

  private save() {
    this.views.updateAllWidgets(this.dashboard, this.api.toJSON());
  }

  async confirmRemoval(item: WidgetConfig) {
    const confirmed = await confirmWith(this.dialog, {
      title: 'Remove ' + (item.config.general.title || 'this widget') + '?',
      message:
        'This removes the widget from your dashboard. Saved entries and tasks stay in the logbook. Unsent drafts in this widget will be lost.',
      confirmLabel: 'Remove widget',
      danger: true,
    });
    if (!confirmed || !this.dashboard.includes(item) || !this.api) return;
    this.removeWidget(item);
    this.save();
  }

  private removeWidget(item: WidgetConfig) {
    const index = this.dashboard.indexOf(item);
    const panel = this.api.panels.find((p) => p.params.index === index);
    if (panel) this.api.removePanel(panel);
    this.dashboard = this.dashboard.filter((_, i) => i !== index);
    for (const other of this.api.panels) {
      if (other.params.index > index) other.api.updateParameters({ index: other.params.index - 1 });
    }
  }

  private async addWidget(type: WidgetType) {
    const view = this.loadedView;
    if (!this.api || !view) return;
    if (type === 'tasks' && this.api.getEdgeGroup('left')) return;
    const titles = {
      logbook: 'Logbook',
      tasks: 'Tasks',
      snippetViewer: 'Single entry',
      scicatViewer: 'SciCat datasets',
    };
    const existing = this.dashboard.filter((item) => item.config.general.type === type);
    let suffix = existing.length + 1;
    let title = existing.length ? titles[type] + ' ' + suffix : titles[type];
    while (existing.some((item) => item.config.general.title === title)) {
      title = titles[type] + ' ' + ++suffix;
    }
    const item: WidgetConfig = {
      x: 0,
      y: 0,
      cols: 1,
      rows: 1,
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
      if (!config || !this.api || this.loadedView !== view) return;
      item.config = config;
    }
    this.dashboard = [...this.dashboard, item];
    this.addPanel(item);
    this.save();
  }

  @HostListener('window:resize')
  onResized() {
    const mobile = window.innerWidth < 960;
    if (mobile && this.api) {
      this.unmountDock();
    }
    if (mobile && !this.mobile) this.showMobileWidget();
    this.mobile = mobile;
    if (!mobile && !this.api) {
      this.dashboardEdit.mobileWidget.set(null);
      this.mountDock();
    }
    this.dashboardEdit.available.set(!mobile && !!this.loadedView);
  }

  private unmountDock() {
    this.dock.nativeElement.removeEventListener('keydown', this.onTabKey, true);
    this.resizing = false;
    this.api?.dispose();
    this.api = undefined;
    this.dashboardEdit.activeTask.set(null);
  }

  ngOnDestroy() {
    this.subscriptions.unsubscribe();
    this.unmountDock();
    this.dashboardEdit.mobileWidget.set(null);
    this.dashboardEdit.available.set(false);
  }

  @HostListener('window:beforeunload')
  canDeactivate(): boolean {
    return false;
  }
}

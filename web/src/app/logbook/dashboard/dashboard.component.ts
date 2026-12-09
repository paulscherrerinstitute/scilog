import { ScrollToElementService } from '../core/scroll-to-element.service';
import {
  Injector,
  afterNextRender,
  ChangeDetectorRef,
  effect,
  inject,
  linkedSignal,
  untracked,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  TemplateRef,
  ViewChild,
  ViewContainerRef,
  viewChildren,
  EmbeddedViewRef,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatButton } from '@angular/material/button';
import { NgTemplateOutlet } from '@angular/common';
import type { DockviewGroupPanel, SerializedDockview } from 'dockview';
import { firstValueFrom } from 'rxjs';
import { DockviewLayout } from './dockview-layout';
import { ViewsService } from '@shared/views.service';
import { WidgetConfig, WidgetType } from '@model/config';

import { MatDialog } from '@angular/material/dialog';
import { confirmWith } from '@shared/confirm/confirm-dialog.component';
import { WidgetPreferencesComponent } from '../widgets/widget-preferences/widget-preferences.component';
import { DashboardState } from '@shared/dashboard-state';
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
  private readonly query = toSignal(inject(ActivatedRoute).queryParamMap);
  /** From a copied link: the entry to open, until a view shows it. */
  private readonly linkedEntry = linkedSignal(() => this.query()?.get('entry'));
  private readonly snackBar = inject(MatSnackBar);
  private readonly mounted = new Map<string, EmbeddedViewRef<{ $implicit: WidgetConfig }>>();

  constructor(
    private views: ViewsService,
    private injector: Injector,
    private scroll: ScrollToElementService,
    private dialog: MatDialog,
    private changeDetector: ChangeDetectorRef,
    protected dashboard: DashboardState,
    private container: ViewContainerRef,
  ) {
    const anyView = this.dashboard.mayChangeView;
    this.dashboard.mayChangeView = () =>
      !this.hasDraft() || confirm('Change the view? What you have not sent yet will be lost.');
    inject(DestroyRef).onDestroy(() => (this.dashboard.mayChangeView = anyView));

    this.dashboard.addWidget.pipe(takeUntilDestroyed()).subscribe((type) => this.addWidget(type));

    this.dashboard.toggleTasks.pipe(takeUntilDestroyed()).subscribe(() => {
      this.setTasksVisible(!this.dashboard.activeId());
    });

    effect((onCleanup) => {
      const selection = this.views.selection();
      const mobile = this.dashboard.mobile();
      if (!selection) return;
      this.dashboard.mounted.set(true);
      untracked(() => this.mount(mobile));
      onCleanup(() => {
        // Keep editors and tab selection across breakpoints, never across views.
        if (this.views.selection() !== selection) {
          for (const view of this.mounted.values()) view.destroy();
          this.mounted.clear();
          this.suspendedLayout = undefined;
        } else if (this.layout && this.dashboard.mobile()) {
          this.suspendedLayout = this.layout.snapshot();
        }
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

    effect(() => {
      const entry = this.linkedEntry();
      if (entry && this.views.selection()) untracked(() => this.openLinkedEntry(entry));
    });
  }

  private openLinkedEntry(id: string) {
    const feeds = this.widgets().filter((item) => item.config.general.type === 'logbook');
    // Another reader's view can lack the feed the link was copied from.
    const feed = feeds.find((item) => item.id === this.query().get('widget')) ?? feeds[0];
    if (feed) {
      this.dashboard.selection.set({ id: feed.id, snippetId: id });
      this.linkedEntry.set(null);
    } else {
      this.snackBar.open('This view has no logbook widget to show the linked entry.', 'Dismiss', {
        duration: 8000,
        verticalPosition: 'top',
      });
    }
  }

  private mount(mobile: boolean) {
    const panels = this.widgets().filter((w) => w.config.general.type !== 'graph');
    if (mobile) {
      const first = panels.find((w) => w.config.general.type === 'logbook') ?? panels[0];
      if (first) this.show(first);
      return;
    }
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
    this.dashboard.activeId.set(this.layout.visibleTasksId);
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

  private show(item: WidgetConfig) {
    if (this.dashboard.mobile()) {
      const phone = this.phone.nativeElement;
      const widget = this.render(item);
      // Reappending a mounted widget resets its virtual scroll position.
      if (widget.parentElement !== phone) phone.append(widget);
      this.dashboard.activeId.set(item.id);
      return;
    }
    if (item.config.general.type === 'tasks') this.setTasksVisible(true);
    else this.layout.panel(item.id)?.setActive();
  }

  protected setTasksVisible(visible: boolean) {
    if (!this.layout || !!this.dashboard.activeId() === visible) return;
    this.layout.setTasksVisible(visible);
    this.dashboard.activeId.set(this.layout.visibleTasksId);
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
    this.layout.panel(item.id)?.close();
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
    const titles = {
      logbook: 'Logbook',
      tasks: 'Tasks',
      snippetViewer: 'Single entry',
      scicatViewer: 'SciCat datasets',
    };
    const existing = this.widgets().filter((item) => item.config.general.type === type);
    if (type === 'tasks' && existing.length) return;
    let suffix = existing.length + 1;
    let title = existing.length ? titles[type] + ' ' + suffix : titles[type];
    while (existing.some((item) => item.config.general.title === title)) {
      title = titles[type] + ' ' + ++suffix;
    }
    const item = this.views.newWidget(type, title);
    if (type === 'snippetViewer') {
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
    this.dashboard.activeId.set(this.layout.visibleTasksId);
  }

  private hasDraft(): boolean {
    return this.items().some((item) => item.hasDraft());
  }

  /** Closing the page also stops the save of a named view, which another page does not. */
  @HostListener('window:beforeunload')
  protected mayUnload(): boolean {
    return this.canDeactivate() && !this.views.savingView();
  }

  /** Ask only when an entry or a layout save would be lost. */
  canDeactivate(): boolean {
    return !this.hasDraft() && !this.views.dirty();
  }
}

import {
  createDockview,
  DefaultTab,
  DockviewApi,
  DockviewGroupPanel,
  IHeaderActionsRenderer,
  SerializedDockview,
  themeLight,
} from 'dockview';
import { WidgetConfig } from '@model/config';

function panelTitle({ config: { general } }: WidgetConfig) {
  return general.title || (general.type === 'tasks' ? 'Tasks' : 'New widget');
}

/** Desktop layout only. Angular owns the widget nodes and their lifetimes. */
export class DockviewLayout {
  private readonly api: DockviewApi;
  private readonly listeners = new AbortController();

  constructor(
    private readonly host: HTMLElement,
    widget: (id: string) => HTMLElement,
    header: (group: DockviewGroupPanel) => IHeaderActionsRenderer,
    refresh: () => void,
    save: (layout: SerializedDockview) => void,
  ) {
    this.api = createDockview(host, {
      theme: { ...themeLight, gap: 12 },
      disableFloatingGroups: true,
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
        const activate = (event: MouseEvent) => {
          if (event.button !== 0 || event.target === grip) return;
          const panel = this.panel(id);
          if (panel && !panel.isActive) panel.setActive();
        };
        tab.element.addEventListener('pointerdown', activate);
        // WebKit can deliver the first click after a native drag without pointerdown.
        tab.element.addEventListener('click', activate);
        return tab;
      },
      createRightHeaderActionComponent: header,
      defaultRenderer: 'always',
      getTabContextMenuItems: () => [],
      createComponent: ({ id }) => ({ element: widget(id), init() {} }),
      createWatermarkComponent: () => ({ element: document.createElement('div'), init: () => {} }),
    });
    let dragFromHandle = false;
    // Dockview also makes the empty strip draggable as a whole group.
    this.api.onWillDragGroup(({ nativeEvent }) => nativeEvent.preventDefault());
    this.api.onWillDragPanel(({ nativeEvent }) => {
      if (!dragFromHandle) nativeEvent.preventDefault();
    });

    this.api.onDidActivePanelChange(refresh);
    this.api.onDidMutateLayout(({ kind }) => {
      if (kind === 'move') save(this.snapshot());
    });
    const { signal } = this.listeners;
    let resize: { divider: HTMLElement; left: string; top: string } | undefined;
    host.addEventListener('keydown', this.onTabKey, { capture: true, signal });
    host.addEventListener(
      'pointerdown',
      (event) => {
        const target = event.target as Element;
        dragFromHandle = !!target.closest('.dash__grip');
        const divider = target.closest<HTMLElement>('.dv-sash');
        if (divider) {
          const { left, top } = divider.style;
          resize = { divider, left, top };
          // WebKit can restore the last editable selection as the divider moves.
          event.preventDefault();
          divider.tabIndex = -1;
          divider.focus({ preventScroll: true });
        }
      },
      { signal },
    );
    // A click must not copy the current named view over the personal layout.
    const endResize = () => {
      if (!resize) return;
      const { divider, left, top } = resize;
      resize = undefined;
      if (divider.style.left !== left || divider.style.top !== top) save(this.snapshot());
    };
    for (const event of ['pointerup', 'pointercancel', 'contextmenu']) {
      window.addEventListener(event, endResize, { signal });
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

  restore(items: WidgetConfig[], layout?: SerializedDockview) {
    const tasks = items.find((item) => item.config.general.type === 'tasks');
    if (
      layout?.panels &&
      Object.keys(layout.panels).length === items.length &&
      items.every((item) => layout.panels[item.id])
    ) {
      try {
        this.api.fromJSON(structuredClone(layout));
        if (
          this.api.panels.length === items.length &&
          this.api.getGroup('tasks')?.activePanel?.id === tasks?.id
        ) {
          this.configureTasks();
          for (const item of items) this.setTitle(item);
          return;
        }
      } catch (error) {
        console.warn('Could not restore dashboard layout', error);
      }
      this.api.clear();
      if (this.api.getEdgeGroup('left')) this.api.removeEdgeGroup('left');
    }
    for (const item of items) this.add(item);
  }

  private configureTasks() {
    const side = this.api.groups.find((group) => group.id === 'tasks');
    if (!side) return;
    side.locked = 'no-drop-target';
    side.header.hidden = true;
  }

  add(item: WidgetConfig) {
    const tasks = item.config.general.type === 'tasks';
    if (tasks && !this.api.getEdgeGroup('left')) {
      // Keep room for the editor toolbar before expanding Tasks on wider dashboards.
      const initialSize = Math.min(420, Math.max(340, this.host.clientWidth - 850));
      this.api.addEdgeGroup('left', { id: 'tasks', initialSize, minimumSize: 240 });
      this.configureTasks();
    }
    this.api.addPanel({
      id: item.id,
      component: 'widget',
      renderer: tasks ? 'onlyWhenVisible' : 'always',
      title: panelTitle(item),
      position: tasks ? { referenceGroup: 'tasks', direction: 'within' } : { direction: 'right' },
    });
  }

  setTitle(item: WidgetConfig) {
    const panel = this.api.getPanel(item.id);
    const title = panelTitle(item);
    if (panel && panel.title !== title) panel.api.setTitle(title);
  }

  panel(id: string) {
    return this.api.getPanel(id)?.api;
  }

  get visibleTasksId() {
    return this.api.isEdgeGroupVisible('left')
      ? (this.api.getGroup('tasks')?.activePanel?.id ?? null)
      : null;
  }

  setTasksVisible(visible: boolean) {
    this.api.setEdgeGroupVisible('left', visible);
    if (visible) this.api.getGroup('tasks')?.activePanel?.api.setActive();
  }

  snapshot() {
    return this.api.toJSON();
  }

  dispose() {
    this.listeners.abort();
    this.api.dispose();
  }
}

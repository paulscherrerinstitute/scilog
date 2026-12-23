import type {
  ViewConfiguration,
  WidgetConfig,
} from '../models/view-configuration';

type Layout = NonNullable<ViewConfiguration['dockviewLayout']>;
type Sidebar = {id: string; title: string; visible: boolean};
const sidebarWidth = 350;

/** Keep saved splits, tabs and sidebar state. A dashboard without Tasks
 * gains a collapsed edge group without changing the main grid. */
export function dashboardLayout(
  configuration: ViewConfiguration,
  tasks: Sidebar,
): Layout {
  const layout =
    configuration.dockviewLayout ??
    defaultGrid(configuration.widgetConfig, tasks.visible);
  if (layout.edgeGroups?.left) return layout;
  layout.panels[tasks.id] = {
    id: tasks.id,
    contentComponent: 'widget',
    tabComponent: 'widget',
    title: tasks.title,
    renderer: 'onlyWhenVisible',
  };
  layout.edgeGroups = {
    ...layout.edgeGroups,
    left: {
      size: sidebarWidth,
      visible: tasks.visible,
      minimumSize: 240,
      collapsedSize: 35,
      group: {
        id: 'tasks',
        views: [tasks.id],
        activeView: tasks.id,
        locked: 'no-drop-target',
        hideHeader: true,
        headerPosition: 'left',
      },
    },
  };
  if (!layout.activeGroup && tasks.visible) layout.activeGroup = 'tasks';
  return layout;
}

/** Reproduce the client's side-by-side fallback on a reference 1200 x 800
 * desktop. Dockview scales the grid on restore. Graph widgets have no panel. */
function defaultGrid(widgets: WidgetConfig[], visible: boolean): Layout {
  const main = widgets.filter(item => item.config.general.type !== 'graph');
  const width = visible ? 1200 - sidebarWidth - 6 : 1200;
  const height = 800;
  const data = main.map((widget, index) => ({
    type: 'leaf',
    data: {id: String(index + 1), views: [widget.id], activeView: widget.id},
    // Leave space for the dividers between columns.
    size: Math.max(
      1,
      Math.floor((width - 12 * (main.length - 1)) / main.length),
    ),
  }));
  const panels = Object.fromEntries(
    main.map(({id, config}) => [
      id,
      {
        id,
        contentComponent: 'widget',
        tabComponent: 'widget',
        title: config.general.title?.length
          ? config.general.title
          : 'New widget',
        renderer: 'always',
      },
    ]),
  );
  return {
    grid: {
      root: {type: 'branch', data, size: height},
      width,
      height,
      orientation: 'HORIZONTAL',
    },
    panels,
    ...(main.length ? {activeGroup: String(main.length)} : {}),
  };
}

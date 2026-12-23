import type {
  ViewConfiguration,
  WidgetConfig,
} from '../models/view-configuration';

/**
 * Reproduce DockviewLayout.add on a reference 1200 x 800 desktop. Dockview
 * scales the grid on restore. Gridster coordinates never determined the
 * client's fallback order. Graph widgets have no mounted panel.
 */
export function defaultDockviewLayout(
  widgets: WidgetConfig[],
): NonNullable<ViewConfiguration['dockviewLayout']> {
  const mounted = widgets.filter(item => item.config.general.type !== 'graph');
  const tasks = mounted.find(item => item.config.general.type === 'tasks');
  const main = mounted.filter(item => item !== tasks);
  const sidebar = 350;
  const width = tasks ? 1200 - sidebar - 6 : 1200;
  const height = 800;
  const group = (id: string, widget: WidgetConfig) => ({
    id,
    views: [widget.id],
    activeView: widget.id,
  });
  const data = main.map((widget, index) => ({
    type: 'leaf',
    data: group(String(index + 1), widget),
    // Leave space for the dividers between columns.
    size: Math.max(
      1,
      Math.floor((width - 12 * (main.length - 1)) / main.length),
    ),
  }));
  const panels = Object.fromEntries(
    mounted.map(widget => [
      widget.id,
      {
        id: widget.id,
        contentComponent: 'widget',
        tabComponent: 'widget',
        // An empty title uses the same fallback as the web client.
        title:
          // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          widget.config.general.title ||
          (widget === tasks ? 'Tasks' : 'New widget'),
        renderer: widget === tasks ? 'onlyWhenVisible' : 'always',
      },
    ]),
  );
  const layout: NonNullable<ViewConfiguration['dockviewLayout']> = {
    grid: {
      root: {type: 'branch', data, size: height},
      width,
      height,
      orientation: 'HORIZONTAL',
    },
    panels,
  };
  if (tasks) {
    layout.edgeGroups = {
      left: {
        size: sidebar,
        visible: true,
        minimumSize: 240,
        collapsedSize: 35,
        group: {
          ...group('tasks', tasks),
          locked: 'no-drop-target',
          hideHeader: true,
          headerPosition: 'left',
        },
      },
    };
  }
  if (mounted.length)
    layout.activeGroup =
      mounted[mounted.length - 1] === tasks ? 'tasks' : String(main.length);
  return layout;
}

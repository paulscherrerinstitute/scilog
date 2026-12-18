import { Tasks } from '@model/tasks';
import { compareTaskOrder, indexTasks, TaskIndex } from './task-index';

const displayOptions = {
  groupBy: { section: 'Sections', none: 'None', date: 'Date', created: 'Date added', tag: 'Label' },
  sortBy: { manual: 'Manual', name: 'Name', date: 'Date', created: 'Date added' },
  direction: { asc: 'Ascending', desc: 'Descending' },
  due: {
    all: 'All',
    today: 'Today',
    overdue: 'Overdue',
    week: 'This week',
    next7: 'Next 7 days',
    month: 'This month',
    next30: 'Next 30 days',
    none: 'No date',
  },
  created: { all: 'All', today: 'Today', last7: 'Last 7 days', last30: 'Last 30 days' },
};

export type DisplayKey = keyof typeof displayOptions;
export type TaskDisplay = {
  [K in DisplayKey]: keyof (typeof displayOptions)[K];
} & { tags: string[] };

function displayField(key: DisplayKey, label: string, ariaLabel: string) {
  const options = Object.entries(displayOptions[key]).map(([value, text]) => ({ value, text }));
  return { key, label, ariaLabel, options };
}

export const sortFields = [
  displayField('groupBy', 'Group by', 'Group tasks by'),
  displayField('sortBy', 'Sort by', 'Sort tasks by'),
  displayField('direction', 'Direction', 'Task sort direction'),
];
export const filterFields = [
  displayField('due', 'Date', 'Filter task dates'),
  displayField('created', 'Created', 'Filter task creation date'),
];

const displayFields = [...sortFields, ...filterFields];

export interface DisplayRow {
  task: Tasks;
  depth: number;
  children: Tasks[];
  descendantCount: number;
  contextOnly: boolean;
  viewContext?: string;
  expanded?: boolean;
}
export interface TaskGroup {
  id: string;
  title?: string;
  section?: Tasks;
  rows: DisplayRow[];
}
export const defaultTaskDisplay = (): TaskDisplay => ({
  groupBy: 'section',
  sortBy: 'manual',
  direction: 'asc',
  due: 'all',
  created: 'all',
  tags: [],
});
export function restoreTaskDisplay(saved: unknown): TaskDisplay {
  const result = defaultTaskDisplay();
  if (!saved || typeof saved !== 'object') return result;
  const value = saved as Record<string, unknown>;
  for (const { key, options } of displayFields) {
    const savedOption = value[key];
    if (options.some((option) => option.value === savedOption)) {
      Object.assign(result, { [key]: savedOption });
    }
  }
  if (Array.isArray(value['tags']))
    result.tags = [
      ...new Set(value['tags'].filter((item): item is string => typeof item === 'string')),
    ];
  if (result.sortBy === 'manual') result.direction = 'asc';
  return result;
}
export function hasTaskCriteria(view: TaskDisplay): boolean {
  return !!(view.due !== 'all' || view.created !== 'all' || view.tags.length);
}
const stamp = (value?: string | null) =>
  value && Number.isFinite(Date.parse(value)) ? Date.parse(value) : undefined;
const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const days = (date: Date, amount: number) => {
  const result = new Date(date);
  result.setDate(result.getDate() + amount);
  return result;
};
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
function matchesDue(task: Tasks, filter: TaskDisplay['due'], now: Date): boolean {
  if (filter === 'all') return true;
  const due = stamp(task.dueAt);
  if (filter === 'none') return due === undefined;
  if (due === undefined) return false;
  const today = midnight(now);
  const tomorrow = days(today, 1);
  if (filter === 'overdue') return due < (task.dueHasTime ? now.getTime() : today.getTime());
  if (filter === 'today') return due >= +today && due < +tomorrow;
  if (filter === 'week') {
    const start = days(today, -((today.getDay() + 6) % 7));
    return due >= +start && due < +days(start, 7);
  }
  if (filter === 'month')
    return (
      due >= +new Date(now.getFullYear(), now.getMonth(), 1) &&
      due < +new Date(now.getFullYear(), now.getMonth() + 1, 1)
    );
  return due >= +today && due < +days(today, filter === 'next7' ? 7 : 30);
}
function matchesCreated(task: Tasks, filter: TaskDisplay['created'], now: Date): boolean {
  if (filter === 'all') return true;
  const created = stamp(task.createdAt);
  if (created === undefined) return false;
  const today = midnight(now);
  const start = days(today, filter === 'today' ? 0 : filter === 'last7' ? -6 : -29);
  return created >= +start && created < +days(today, 1);
}
const rank = compareTaskOrder;
function taskComparator(view: TaskDisplay): (a: Tasks, b: Tasks) => number {
  return (a, b) => {
    if (view.sortBy === 'manual') return rank(a, b);
    let compared = 0;
    if (view.sortBy === 'name') compared = collator.compare(a.content, b.content);
    else {
      const first = stamp(view.sortBy === 'date' ? a.dueAt : a.createdAt);
      const second = stamp(view.sortBy === 'date' ? b.dueAt : b.createdAt);
      // Missing values stay last in either direction.
      if (first === undefined || second === undefined)
        return first === second ? rank(a, b) : first === undefined ? 1 : -1;
      compared = first - second;
    }
    return compared * (view.direction === 'desc' ? -1 : 1) || rank(a, b);
  };
}

// Build the full tree once so filtering never changes completion or deletion counts.
function taskTree(index: TaskIndex, bookId: string, compare: (a: Tasks, b: Tasks) => number) {
  const children = (id: string) =>
    [...(index.children.get(id) ?? [])].filter((task) => task.id !== bookId && !task.deleted);
  const rows = new Map<string, DisplayRow>();
  function visit(task: Tasks, depth: number) {
    if (rows.has(task.id)) return;
    const branch = children(task.id);
    const row = { task, depth, children: branch, descendantCount: 0, contextOnly: false };
    rows.set(task.id, row);
    const start = rows.size;
    for (const child of branch.sort(compare)) visit(child, task.kind === 'section' ? 0 : depth + 1);
    row.descendantCount = rows.size - start;
  }
  const roots = children(bookId);
  for (const task of roots.filter((t) => t.kind !== 'section').sort(compare)) visit(task, 0);
  for (const section of roots.filter((t) => t.kind === 'section').sort(rank)) visit(section, 0);
  return rows;
}

/** A read-only projection: display preferences never rewrite parents, tags or ranks. */
export function taskDisplayGroups(
  tasks: Tasks[],
  bookId: string,
  view: TaskDisplay,
  showCompleted: boolean,
  expanded: Set<string>,
  collapsed: Set<string>,
  now = new Date(),
  filteredCollapsed = new Set<string>(),
  index = indexTasks(tasks),
): { groups: TaskGroup[]; rows: DisplayRow[]; matchedCount: number } {
  const comparator = taskComparator(view);
  const byId = taskTree(index, bookId, view.groupBy === 'section' ? comparator : rank);
  const matches = new Set(
    [...byId.values()]
      .filter(
        ({ task }) =>
          task.kind !== 'section' &&
          (showCompleted || !task.isDone) &&
          matchesDue(task, view.due, now) &&
          matchesCreated(task, view.created, now) &&
          (!view.tags.length || view.tags.some((tag) => task.tags?.includes(tag))),
      )
      .map((row) => row.task.id),
  );
  const ancestors = (id: string): Tasks[] => {
    const path: Tasks[] = [];
    let parent = byId.get(id)?.task.parentId;
    while (parent && byId.has(parent)) {
      const task = byId.get(parent).task;
      path.unshift(task);
      parent = task.parentId;
    }
    return path;
  };
  if (view.groupBy === 'section') {
    const criteria = hasTaskCriteria(view);
    const keep = new Set(matches);
    const open = new Set(expanded);
    for (const id of matches)
      for (const parent of ancestors(id)) {
        keep.add(parent.id);
        if ((criteria || !matches.has(parent.id)) && !filteredCollapsed.has(parent.id))
          open.add(parent.id);
      }
    const rows: DisplayRow[] = [];
    let group: TaskGroup = { id: bookId, rows: [] };
    const groups = [group];
    const visibleParents = new Set([bookId]);
    for (const row of byId.values()) {
      const { task } = row;
      if (task.kind === 'section') {
        if (criteria && !keep.has(task.id)) continue;
        group = { id: task.id, section: task, rows: [] };
        groups.push(group);
        if (!collapsed.has(task.id)) visibleParents.add(task.id);
      } else {
        if (!keep.has(task.id) || !visibleParents.has(task.parentId)) continue;
        row.contextOnly = !matches.has(task.id);
        row.expanded = open.has(task.id) && row.children.some((child) => keep.has(child.id));
        if (row.expanded) visibleParents.add(task.id);
        group.rows.push(row);
      }
      rows.push(row);
    }
    return { groups, rows, matchedCount: matches.size };
  }
  const buckets = new Map<string, { group: TaskGroup; order: number | string; missing: boolean }>();
  const today = midnight(now);
  for (const id of matches) {
    const source = byId.get(id);
    const task = source.task;
    let values: { key: string; title: string; order: number | string; missing: boolean }[];
    if (view.groupBy === 'none') values = [{ key: 'all', title: '', order: 0, missing: false }];
    else if (view.groupBy === 'tag')
      values = task.tags?.length
        ? [...new Set(task.tags)].map((tag) => ({
            key: tag,
            title: tag,
            order: tag,
            missing: false,
          }))
        : [{ key: '', title: 'No label', order: '', missing: true }];
    else {
      const value = stamp(view.groupBy === 'date' ? task.dueAt : task.createdAt);
      if (value === undefined)
        values = [
          {
            key: '',
            title: view.groupBy === 'date' ? 'No date' : 'No creation date',
            order: 0,
            missing: true,
          },
        ];
      else {
        const date = midnight(new Date(value));
        const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
        const overdue = view.groupBy === 'date' && matchesDue(task, 'overdue', now);
        const title = overdue
          ? 'Overdue'
          : +date === +today
            ? 'Today'
            : +date === +days(today, 1)
              ? 'Tomorrow'
              : new Intl.DateTimeFormat(undefined, {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                }).format(date);
        values = [
          {
            key: overdue ? 'overdue' : key,
            title,
            order: overdue ? -Infinity : +date,
            missing: false,
          },
        ];
      }
    }
    for (const value of values) {
      const key = 'view:' + JSON.stringify([view.groupBy, value.key]);
      if (!buckets.has(key))
        buckets.set(key, {
          group: { id: key, title: value.title, rows: [] },
          order: value.order,
          missing: value.missing,
        });
      const path = ancestors(id).map((item) => item.content);
      buckets.get(key).group.rows.push({
        ...source,
        depth: 0,
        contextOnly: false,
        viewContext: path.length ? path.join(' / ') : 'No section',
      });
    }
  }
  const groups = [...buckets.values()]
    .sort(
      (a, b) =>
        Number(a.missing) - Number(b.missing) ||
        (typeof a.order === 'number' && typeof b.order === 'number'
          ? a.order - b.order
          : collator.compare(String(a.order), String(b.order))),
    )
    .map((bucket) => ({
      ...bucket.group,
      rows: bucket.group.rows.sort((a, b) => comparator(a.task, b.task)),
    }));
  return { groups, rows: groups.flatMap((group) => group.rows), matchedCount: matches.size };
}

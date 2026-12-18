import { Tasks } from '@model/tasks';
import { compareTaskOrder as rank, TaskIndex } from '@shared/task-index';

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

interface TaskDisplayOptions {
  index: TaskIndex;
  bookId: string;
  view: TaskDisplay;
  showCompleted: boolean;
  expanded?: ReadonlySet<string>;
  collapsedSections?: ReadonlySet<string>;
  filteredCollapsed?: ReadonlySet<string>;
  now?: Date;
}

/** Display preferences never rewrite parents, tags or ranks. */
export function taskDisplayGroups(options: TaskDisplayOptions) {
  const { index, bookId, view, showCompleted, now = new Date() } = options;
  const compare = taskComparator(view);
  const byId = taskTree(index, bookId, view.groupBy === 'section' ? compare : rank);

  const matches = new Set<string>();
  for (const { task } of byId.values()) {
    if (task.kind === 'section' || (!showCompleted && task.isDone)) continue;
    if (!matchesDue(task, view.due, now) || !matchesCreated(task, view.created, now)) continue;
    if (view.tags.length && !view.tags.some((tag) => task.tags?.includes(tag))) continue;
    matches.add(task.id);
  }

  const result =
    view.groupBy === 'section'
      ? sectionGroups(byId, matches, options)
      : computedGroups(byId, matches, view.groupBy, now, compare);

  return { ...result, matchedCount: matches.size };
}

function ancestors(byId: Map<string, DisplayRow>, id: string): Tasks[] {
  const path: Tasks[] = [];
  let parent = byId.get(id)?.task.parentId;
  while (parent && byId.has(parent)) {
    const task = byId.get(parent).task;
    path.unshift(task);
    parent = task.parentId;
  }
  return path;
}

function sectionGroups(
  byId: Map<string, DisplayRow>,
  matches: Set<string>,
  { bookId, view, expanded, collapsedSections, filteredCollapsed }: TaskDisplayOptions,
) {
  const filtering = hasTaskCriteria(view);
  const keep = new Set(matches);
  const open = new Set(expanded);

  // Keep the path to a match, respecting branches explicitly collapsed during filtering.
  for (const id of matches) {
    for (const parent of ancestors(byId, id)) {
      keep.add(parent.id);
      if (filteredCollapsed?.has(parent.id)) continue;
      if (filtering || !matches.has(parent.id)) open.add(parent.id);
    }
  }

  const rows: DisplayRow[] = [];
  let group: TaskGroup = { id: bookId, rows: [] };
  const groups = [group];
  const visibleParents = new Set([bookId]);

  for (const row of byId.values()) {
    const { task } = row;
    if (task.kind === 'section') {
      if (filtering && !keep.has(task.id)) continue;
      group = { id: task.id, section: task, rows: [] };
      groups.push(group);
      if (!collapsedSections?.has(task.id)) visibleParents.add(task.id);
    } else {
      if (!keep.has(task.id) || !visibleParents.has(task.parentId)) continue;
      row.contextOnly = !matches.has(task.id);
      row.expanded = open.has(task.id) && row.children.some((child) => keep.has(child.id));
      if (row.expanded) visibleParents.add(task.id);
      group.rows.push(row);
    }
    rows.push(row);
  }

  return { groups, rows };
}

type GroupBy = Exclude<TaskDisplay['groupBy'], 'section'>;

interface GroupLabel {
  key: string;
  title: string;
  order: number | string;
  missing?: boolean;
}

const dateFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

function dateTitle(date: Date, now: Date) {
  const today = midnight(now);
  if (+date === +today) return 'Today';
  if (+date === +days(today, 1)) return 'Tomorrow';
  return dateFormat.format(date);
}

function groupLabels(task: Tasks, groupBy: GroupBy, now: Date): GroupLabel[] {
  if (groupBy === 'none') return [{ key: 'all', title: '', order: 0 }];

  if (groupBy === 'tag') {
    if (!task.tags?.length) return [{ key: '', title: 'No label', order: '', missing: true }];
    return [...new Set(task.tags)].map((tag) => ({ key: tag, title: tag, order: tag }));
  }

  const dueDate = groupBy === 'date';
  const value = stamp(dueDate ? task.dueAt : task.createdAt);
  if (value === undefined) {
    const title = dueDate ? 'No date' : 'No creation date';
    return [{ key: '', title, order: 0, missing: true }];
  }

  if (dueDate && matchesDue(task, 'overdue', now)) {
    return [{ key: 'overdue', title: 'Overdue', order: -Infinity }];
  }

  const date = midnight(new Date(value));
  const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
  return [{ key, title: dateTitle(date, now), order: +date }];
}

function compareLabels(a: GroupLabel, b: GroupLabel) {
  if (a.missing !== b.missing) return a.missing ? 1 : -1;
  if (typeof a.order === 'number' && typeof b.order === 'number') return a.order - b.order;
  return collator.compare(String(a.order), String(b.order));
}

function computedGroups(
  byId: Map<string, DisplayRow>,
  matches: Set<string>,
  groupBy: GroupBy,
  now: Date,
  compare: (a: Tasks, b: Tasks) => number,
) {
  const buckets = new Map<string, { label: GroupLabel; group: TaskGroup }>();

  for (const id of matches) {
    const source = byId.get(id);
    const path = ancestors(byId, id).map((item) => item.content);
    const viewContext = path.length ? path.join(' / ') : 'No section';

    for (const label of groupLabels(source.task, groupBy, now)) {
      const key = 'view:' + JSON.stringify([groupBy, label.key]);
      if (!buckets.has(key)) {
        buckets.set(key, { label, group: { id: key, title: label.title, rows: [] } });
      }
      buckets.get(key).group.rows.push({ ...source, depth: 0, viewContext });
    }
  }

  const groups = [...buckets.values()]
    .sort((a, b) => compareLabels(a.label, b.label))
    .map(({ group }) => group);

  for (const group of groups) group.rows.sort((a, b) => compare(a.task, b.task));
  return { groups, rows: groups.flatMap((group) => group.rows) };
}

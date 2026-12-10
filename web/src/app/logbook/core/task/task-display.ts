import { Tasks } from '@model/tasks';
import { TaskFilter, TaskRow, taskRows } from './task-tree';

export interface TaskDisplay {
  groupBy: 'none' | 'section' | 'date' | 'created' | 'priority' | 'tag';
  sortBy: 'manual' | 'name' | 'date' | 'created' | 'priority';
  direction: 'asc' | 'desc';
  due: 'all' | 'today' | 'week' | 'next7' | 'month' | 'next30' | 'none' | 'overdue';
  created: 'all' | 'today' | 'last7' | 'last30';
  priorities: number[];
  tags: string[];
  text: string;
}
export interface DisplayRow extends TaskRow {
  viewContext?: string;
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
  priorities: [],
  tags: [],
  text: '',
});
export function restoreTaskDisplay(saved: unknown): TaskDisplay {
  const result = defaultTaskDisplay();
  if (!saved || typeof saved !== 'object') return result;
  const value = saved as Record<string, unknown>;
  const enums = {
    groupBy: ['none', 'section', 'date', 'created', 'priority', 'tag'],
    sortBy: ['manual', 'name', 'date', 'created', 'priority'],
    direction: ['asc', 'desc'],
    due: ['all', 'today', 'week', 'next7', 'month', 'next30', 'none', 'overdue'],
    created: ['all', 'today', 'last7', 'last30'],
  } as const;
  for (const key of Object.keys(enums) as (keyof typeof enums)[]) {
    if ((enums[key] as readonly unknown[]).includes(value[key]))
      Object.assign(result, { [key]: value[key] });
  }
  if (Array.isArray(value['priorities']))
    result.priorities = [
      ...new Set(value['priorities'].filter((item): item is number => [1, 2, 3, 4].includes(item))),
    ];
  if (Array.isArray(value['tags']))
    result.tags = [
      ...new Set(value['tags'].filter((item): item is string => typeof item === 'string')),
    ];
  if (typeof value['text'] === 'string') result.text = value['text'];
  if (result.sortBy === 'manual') result.direction = 'asc';
  return result;
}
export function hasTaskCriteria(view: TaskDisplay): boolean {
  return !!(
    view.text.trim() ||
    view.due !== 'all' ||
    view.created !== 'all' ||
    view.priorities.length ||
    view.tags.length
  );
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
const rank = (a: Tasks, b: Tasks) =>
  (a.defaultOrder ?? 0) - (b.defaultOrder ?? 0) || a.id.localeCompare(b.id);
function taskComparator(view: TaskDisplay): (a: Tasks, b: Tasks) => number {
  return (a, b) => {
    if (view.sortBy === 'manual') return rank(a, b);
    let compared = 0;
    if (view.sortBy === 'name') compared = collator.compare(a.content, b.content);
    else if (view.sortBy === 'priority') compared = (a.priority ?? 4) - (b.priority ?? 4);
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

/** A read-only projection: display preferences never rewrite parents, tags or ranks. */
export function taskDisplayGroups(
  tasks: Tasks[],
  bookId: string,
  view: TaskDisplay,
  status: TaskFilter,
  expanded: Set<string>,
  collapsed: Set<string>,
  now = new Date(),
  filteredCollapsed = new Set<string>(),
): { groups: TaskGroup[]; rows: DisplayRow[]; matchedCount: number } {
  const all = taskRows(tasks, bookId, 'all', new Set(tasks.map((task) => task.id)));
  const byId = new Map(all.map((row) => [row.task.id, row]));
  const matches = new Set(
    all
      .filter(
        ({ task }) =>
          task.kind !== 'section' &&
          (status === 'all' || (status === 'done' ? task.isDone : !task.isDone)) &&
          matchesDue(task, view.due, now) &&
          matchesCreated(task, view.created, now) &&
          (!view.priorities.length || view.priorities.includes(task.priority ?? 4)) &&
          (!view.tags.length || view.tags.some((tag) => task.tags?.includes(tag))) &&
          (!view.text.trim() ||
            (task.content + ' ' + (task.tags ?? []).join(' '))
              .toLocaleLowerCase()
              .includes(view.text.trim().toLocaleLowerCase())),
      )
      .map((row) => row.task.id),
  );
  const comparator = taskComparator(view);
  const ancestors = (id: string): Tasks[] => {
    const path: Tasks[] = [];
    const seen = new Set([id]);
    let parent = byId.get(id)?.task.parentId;
    while (parent && byId.has(parent) && !seen.has(parent)) {
      seen.add(parent);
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
    const sections = all
      .filter((row) => row.task.kind === 'section' && (!criteria || keep.has(row.task.id)))
      .map((row) => row.task)
      .sort(rank);
    for (const section of sections) {
      keep.add(section.id);
      if (!collapsed.has(section.id)) open.add(section.id);
      else open.delete(section.id);
    }
    const input = [
      ...tasks.filter((task) => task.kind !== 'section' && keep.has(task.id)).sort(comparator),
      ...sections,
    ];
    const rows = taskRows(input, bookId, 'all', open).map((row) => ({
      ...row,
      children: byId.get(row.task.id).children,
      descendantCount: byId.get(row.task.id).descendantCount,
      contextOnly: row.task.kind !== 'section' && !matches.has(row.task.id),
    }));
    const groups: TaskGroup[] = [
      { id: bookId, rows: [] },
      ...sections.map((section) => ({ id: section.id, section, rows: [] as DisplayRow[] })),
    ];
    for (const row of rows.filter((item) => item.task.kind !== 'section')) {
      const section = ancestors(row.task.id).find((task) => task.kind === 'section');
      (groups.find((group) => group.id === section?.id) ?? groups[0]).rows.push(row);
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
    else if (view.groupBy === 'priority') {
      const priority = task.priority ?? 4;
      values = [
        {
          key: String(priority),
          title: priority === 4 ? 'No priority' : `Priority ${priority}`,
          order: priority,
          missing: false,
        },
      ];
    } else {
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

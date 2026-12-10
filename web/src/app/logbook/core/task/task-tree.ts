import { Tasks } from '@model/tasks';

export type TaskFilter = 'all' | 'open' | 'done';
export interface TaskRow {
  task: Tasks;
  depth: number;
  children: Tasks[];
  descendantCount: number;
  contextOnly: boolean;
}

/** Filter whole branches before flattening, retaining ancestors of matches. */
export function taskRows(
  tasks: Tasks[],
  parentId: string,
  filter: TaskFilter,
  expanded: Set<string>,
  filteredCollapsed = new Set<string>(),
  autoExpandMatches = true,
): TaskRow[] {
  const children = new Map<string, Tasks[]>();
  for (const task of tasks) {
    if (!task.id || task.deleted) continue;
    const siblings = children.get(task.parentId) ?? [];
    siblings.push(task);
    children.set(task.parentId, siblings);
  }
  const visited = new Set<string>();
  function walk(parent: string, depth: number): { rows: TaskRow[]; count: number } {
    const rows: TaskRow[] = [];
    let count = 0;
    for (const task of children.get(parent) ?? []) {
      if (visited.has(task.id)) continue;
      visited.add(task.id);
      const branch = walk(task.id, depth + (task.kind === 'section' ? 0 : 1));
      count += 1 + branch.count;
      const matches =
        task.kind === 'section' ||
        filter === 'all' ||
        (filter === 'done' ? task.isDone : !task.isDone);
      if (!matches && !branch.rows.length) continue;
      rows.push({
        task,
        depth,
        children: children.get(task.id) ?? [],
        descendantCount: branch.count,
        contextOnly: !matches,
      });
      // Filtered results always expose matching descendants, even in collapsed branches.
      if (
        filter === 'all' || !autoExpandMatches
          ? expanded.has(task.id)
          : !filteredCollapsed.has(task.id)
      )
        rows.push(...branch.rows);
    }
    return { rows, count };
  }
  return walk(parentId, 0).rows;
}

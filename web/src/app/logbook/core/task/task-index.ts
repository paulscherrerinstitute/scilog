import { Tasks } from '@model/tasks';

export interface TaskIndex {
  readonly byId: ReadonlyMap<string, Tasks>;
  readonly children: ReadonlyMap<string, readonly Tasks[]>;
  readonly order: ReadonlyMap<string, number>;
}

export const compareTaskOrder = (a: Tasks, b: Tasks) =>
  (a.defaultOrder ?? 0) - (b.defaultOrder ?? 0) || a.id.localeCompare(b.id);

/** Index one immutable server snapshot; view-specific sorting always uses copies. */
export function indexTasks(tasks: readonly Tasks[]): TaskIndex {
  const byId = new Map<string, Tasks>();
  const children = new Map<string, Tasks[]>();
  const order = new Map<string, number>();
  tasks.forEach((task, position) => {
    if (!task.id) return;
    if (!byId.has(task.id)) {
      byId.set(task.id, task);
      order.set(task.id, position);
    }
    const siblings = children.get(task.parentId) ?? [];
    siblings.push(task);
    children.set(task.parentId, siblings);
  });
  return { byId, children, order };
}

export function taskDescendants(index: TaskIndex, id: string): Tasks[] {
  const seen = new Set([id]);
  const found: Tasks[] = [];
  let level = [id];
  while (level.length) {
    const next: Tasks[] = [];
    for (const parent of level) {
      for (const child of index.children.get(parent) ?? []) {
        if (seen.has(child.id)) continue;
        seen.add(child.id);
        next.push(child);
      }
    }
    // Children of different parents can be interleaved in the server snapshot.
    next.sort((a, b) => index.order.get(a.id) - index.order.get(b.id));
    found.push(...next);
    level = next.map((task) => task.id);
  }
  return found;
}

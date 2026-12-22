import { Tasks } from '@model/tasks';
import { TaskIndex } from '@shared/task-index';

export interface TaskDropHint {
  parentId: string;
  beforeId?: string;
  targetId: string;
  mode: 'before' | 'after' | 'inside';
  text: string;
}

export interface DropBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
  height: number;
}

export interface DropTarget {
  id: string;
  bounds: DropBounds;
  height: number;
}

/** Resolve geometry without mutating the tree or depending on a live DOM. */
export function taskDropHint(
  source: Tasks,
  point: { x: number; y: number },
  bounds: DropBounds,
  footers: { parentId: string; bounds: DropBounds }[],
  rows: DropTarget[],
  index: TaskIndex,
  dragging: ReadonlySet<string>,
): TaskDropHint | null {
  if (
    point.x < bounds.left ||
    point.x > bounds.right ||
    point.y < bounds.top ||
    point.y > bounds.bottom
  )
    return null;
  const footer = footers.find(
    (item) => point.y >= item.bounds.top && point.y <= item.bounds.bottom,
  );
  if (footer && source.kind !== 'section') {
    if (dragging.has(footer.parentId)) return null;
    const name = index.byId.get(footer.parentId)?.content ?? 'No section';
    return {
      parentId: footer.parentId,
      targetId: footer.parentId,
      mode: 'inside',
      text: `Move to ${name}`,
    };
  }

  let target: DropTarget | undefined;
  let distance = Infinity;
  for (const row of rows) {
    if (
      dragging.has(row.id) ||
      row.height <= 0 ||
      (source.kind === 'section' && index.byId.get(row.id)?.kind !== 'section')
    )
      continue;
    const next = Math.abs(point.y - (row.bounds.top + row.height / 2));
    if (next < distance) {
      target = row;
      distance = next;
    }
  }

  const task = target && index.byId.get(target.id);
  if (!task) return null;
  const after = point.y > target.bounds.top + target.bounds.height / 2;
  let parentId = task.parentId;
  let beforeId = task.id;
  if (after) {
    const siblings = (index.children.get(parentId) ?? []).filter(
      (item) => (item.kind === 'section') === (task.kind === 'section') && !dragging.has(item.id),
    );
    beforeId = siblings[siblings.findIndex((item) => item.id === task.id) + 1]?.id;
  }

  let mode: TaskDropHint['mode'] = after ? 'after' : 'before';
  let text = `Move ${after ? 'after' : 'before'} ${task.content}`;
  if (source.kind !== 'section' && (task.kind === 'section' || point.x > target.bounds.left + 44)) {
    if (task.isDone) return null;
    parentId = task.id;
    beforeId =
      task.kind === 'section'
        ? index.children.get(task.id)?.find((item) => !dragging.has(item.id))?.id
        : undefined;
    mode = 'inside';
    text = task.kind === 'section' ? `Move to ${task.content}` : `Make subtask of ${task.content}`;
  }

  return dragging.has(parentId) ? null : { parentId, beforeId, targetId: task.id, mode, text };
}

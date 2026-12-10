import { Tasks } from '@model/tasks';
import { taskRows } from './task-tree';

describe('Nested task rows', () => {
  const task = (id: string, parentId: string, isDone = false) =>
    ({ id, parentId, isDone, content: id }) as Tasks;
  const tasks = [
    task('root', 'book', true),
    task('child', 'root'),
    task('leaf', 'child', true),
    task('other', 'book'),
    task('foreign', 'other-book'),
  ];
  it('only shows roots until expanded, counts the full subtree and ignores other logbooks', () => {
    const rows = taskRows(tasks, 'book', 'all', new Set());
    expect(rows.map((row) => row.task.id)).toEqual(['root', 'other']);
    expect(rows[0].descendantCount).toBe(2);
  });
  it('preserves tree ordering and depth when expanded', () => {
    const rows = taskRows(tasks, 'book', 'all', new Set(['root', 'child']));
    expect(rows.map((row) => [row.task.id, row.depth])).toEqual([
      ['root', 0],
      ['child', 1],
      ['leaf', 2],
      ['other', 0],
    ]);
  });
  it('retains a completed ancestor of an open match', () => {
    const rows = taskRows(tasks, 'book', 'open', new Set());
    expect(rows.map((row) => row.task.id)).toEqual(['root', 'child', 'other']);
    expect(rows[0].contextOnly).toBe(true);
  });
  it('retains open ancestors of completed matches even when collapsed', () => {
    const rows = taskRows(tasks, 'book', 'done', new Set());
    expect(rows.map((row) => row.task.id)).toEqual(['root', 'child', 'leaf']);
    expect(rows[1].contextOnly).toBe(true);
  });
  it('lets filtered branches collapse without changing the normal expansion state', () => {
    const rows = taskRows(tasks, 'book', 'done', new Set(), new Set(['root']));
    expect(rows.map((row) => row.task.id)).toEqual(['root']);
  });
  it('does not hang on corrupt cycles, duplicate IDs or deleted branches', () => {
    const rows = taskRows(
      [
        ...tasks,
        task('root', 'leaf'),
        { ...task('deleted', 'book'), deleted: true },
        task('hidden', 'deleted'),
      ],
      'book',
      'all',
      new Set(['root', 'child', 'leaf']),
    );
    expect(rows.map((row) => row.task.id)).toEqual(['root', 'child', 'leaf', 'other']);
  });
});

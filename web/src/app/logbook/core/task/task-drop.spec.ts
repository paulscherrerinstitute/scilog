import { Tasks } from '@model/tasks';
import { taskDropHint, DropBounds } from './task-drop';
import { indexTasks, taskDescendants } from './task-index';
import { defaultTaskDisplay, taskDisplayGroups } from './task-display';

const task = (id: string, parentId = 'book', extra = {}) =>
  ({ id, parentId, content: id, ...extra }) as Tasks;
const box = (top: number, height = 40): DropBounds => ({
  left: 0,
  right: 400,
  top,
  bottom: top + height,
  height,
});
const source = task('source');
const items = [
  source,
  task('first', 'book', { defaultOrder: 1 }),
  task('second', 'book', { defaultOrder: 2 }),
  task('section', 'book', { kind: 'section' }),
];
const rows = [
  { id: 'first', bounds: box(40), height: 40 },
  { id: 'second', bounds: box(80), height: 40 },
];
const drop = (x: number, y: number, tasks = items) =>
  taskDropHint(source, { x, y }, box(0, 300), [], rows, indexTasks(tasks), new Set(['source']));

describe('Task drop projection', () => {
  it('places before and after the nearest row using sibling ranks', () => {
    expect(drop(10, 45)).toMatchObject({ parentId: 'book', beforeId: 'first', mode: 'before' });
    expect(drop(10, 75)).toMatchObject({ parentId: 'book', beforeId: 'second', mode: 'after' });
    expect(drop(10, 115)).toMatchObject({ parentId: 'book', beforeId: undefined, mode: 'after' });
  });
  it('nests horizontally but refuses completed destinations and outside drops', () => {
    expect(drop(65, 60)).toMatchObject({ parentId: 'first', mode: 'inside' });
    expect(
      drop(
        65,
        60,
        items.map((item) => (item.id === 'first' ? { ...item, isDone: true } : item)),
      ),
    ).toBeNull();
    expect(drop(-1, 60)).toBeNull();
  });
  it('uses section footers while excluding the dragged subtree', () => {
    const footers = [{ parentId: 'section', bounds: box(120) }];
    const hint = taskDropHint(
      source,
      { x: 10, y: 130 },
      box(0, 300),
      footers,
      rows,
      indexTasks(items),
      new Set(['source']),
    );
    expect(hint).toEqual({
      parentId: 'section',
      targetId: 'section',
      mode: 'inside',
      text: 'Move to section',
    });
    expect(
      taskDropHint(
        source,
        { x: 10, y: 130 },
        box(0, 300),
        footers,
        rows,
        indexTasks(items),
        new Set(['source', 'section']),
      ),
    ).toBeNull();
  });
  it('only reorders sections against other visible sections', () => {
    const targets = [...rows, { id: 'section', bounds: box(160), height: 40 }];
    const hint = taskDropHint(
      task('moving', 'book', { kind: 'section' }),
      { x: 100, y: 50 },
      box(0, 300),
      [],
      targets,
      indexTasks(items),
      new Set(['moving']),
    );
    expect(hint).toMatchObject({ parentId: 'book', beforeId: 'section', mode: 'before' });
    expect(
      taskDropHint(
        source,
        { x: 0, y: 10 },
        box(0, 300),
        [],
        [{ id: 'first', bounds: box(40), height: 0 }],
        indexTasks(items),
        new Set(),
      ),
    ).toBeNull();
  });
});

describe('Task snapshot index', () => {
  it('preserves breadth-first snapshot ordering and terminates duplicate/cyclic branches', () => {
    const tasks = [
      task('root'),
      task('b', 'root'),
      task('a', 'root'),
      task('a1', 'a'),
      task('b1', 'b'),
      task('root', 'a1'),
    ];
    expect(taskDescendants(indexTasks(tasks), 'root').map((item) => item.id)).toEqual([
      'b',
      'a',
      'a1',
      'b1',
    ]);
  });
  it('does not let view sorting mutate a shared sibling index', () => {
    const tasks = [task('z'), task('a')];
    const index = indexTasks(tasks);
    const projected = taskDisplayGroups(
      tasks,
      'book',
      { ...defaultTaskDisplay(), sortBy: 'name' },
      true,
      new Set(),
      new Set(),
      new Date(),
      new Set(),
      index,
    );
    expect(projected.groups[0].rows.map((row) => row.task.id)).toEqual(['a', 'z']);
    expect(index.children.get('book').map((item) => item.id)).toEqual(['z', 'a']);
  });
});

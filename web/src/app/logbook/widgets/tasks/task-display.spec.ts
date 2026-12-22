import { indexTasks } from '@shared/task-index';
import { Tasks } from '@model/tasks';
import {
  defaultTaskDisplay,
  restoreTaskDisplay,
  taskDisplayGroups,
  TaskDisplay,
} from './task-display';

const now = new Date(2026, 11, 9, 14);
const iso = (day: number, hour = 0) => new Date(2026, 11, day, hour).toISOString();
const tasks = [
  { id: 'section', parentId: 'book', kind: 'section', content: 'Preparation' },
  {
    id: 'parent',
    parentId: 'section',
    content: 'Z parent',
    defaultOrder: 1,
    tags: ['beam'],
    dueAt: iso(9),
    createdAt: iso(8),
  },
  {
    id: 'child',
    parentId: 'parent',
    content: 'A child',
    defaultOrder: 2,
    tags: ['beam', 'calibration'],
    createdAt: iso(9),
  },
  {
    id: 'other',
    parentId: 'section',
    content: 'B other',
    defaultOrder: 3,
    tags: ['calibration'],
    dueAt: iso(10),
    createdAt: iso(1),
  },
  { id: 'done', parentId: 'parent', content: 'Done', isDone: true, dueAt: iso(8) },
] as Tasks[];

function project(view: Partial<TaskDisplay> = {}) {
  return taskDisplayGroups({
    index: indexTasks(tasks),
    bookId: 'book',
    view: { ...defaultTaskDisplay(), ...view },
    showCompleted: false,
    expanded: new Set(['parent']),
    now,
  });
}

describe('task display projection', () => {
  it('combines dimensions with AND and values within a filter with OR', () => {
    const result = project({
      groupBy: 'tag',
      tags: ['beam', 'calibration'],
      due: 'none',
      created: 'last7',
    });
    expect(result.matchedCount).toBe(1);
    expect(result.groups.map((group) => group.title)).toEqual(['beam', 'calibration']);
    expect(result.groups.every((group) => group.rows[0].task.id === 'child')).toBe(true);
    expect(result.rows[0].viewContext).toBe('Preparation / Z parent');
    // Each single-tag task must match the union too; requiring both tags loses them.
    const union = project({ tags: ['beam', 'calibration'] });
    expect(union.matchedCount).toBe(3);
    expect(union.groups[1].rows.map((row) => row.task.id)).toEqual(['parent', 'child', 'other']);
  });

  it('sorts siblings independently without changing hierarchy or stored ranks', () => {
    const original = JSON.stringify(tasks);
    const result = project({ sortBy: 'name' });
    expect(result.groups[1].rows.map((row) => row.task.id)).toEqual(['other', 'parent', 'child']);
    expect(result.groups[1].rows.map((row) => row.depth)).toEqual([0, 0, 1]);
    expect(JSON.stringify(tasks)).toBe(original);
    expect(project().groups[1].rows.map((row) => row.task.id)).toEqual([
      'parent',
      'child',
      'other',
    ]);
  });

  it('keeps filtered ancestor context and full descendant counts for deletion', () => {
    const result = taskDisplayGroups({
      index: indexTasks(tasks),
      bookId: 'book',
      view: { ...defaultTaskDisplay(), due: 'none', tags: ['calibration'] },
      showCompleted: false,
      now,
    });
    expect(result.groups[1].rows.map((row) => row.task.id)).toEqual(['parent', 'child']);
    expect(result.groups[1].rows[0]).toMatchObject({
      contextOnly: true,
      expanded: true,
      descendantCount: 2,
    });
    expect(result.matchedCount).toBe(1);
  });

  it('groups independently of sorting and keeps missing dates last in both directions', () => {
    for (const direction of ['asc', 'desc'] as const) {
      const result = project({ groupBy: 'tag', sortBy: 'date', direction });
      expect(
        result.groups.find((group) => group.title === 'beam').rows.map((row) => row.task.id),
      ).toEqual(['parent', 'child']);
    }
  });

  it('uses local day boundaries and distinguishes dates from timed overdue tasks', () => {
    expect(project({ due: 'today' }).matchedCount).toBe(1);
    expect(project({ due: 'overdue' }).matchedCount).toBe(0);
    const timed = tasks.map((task) =>
      task.id === 'parent' ? { ...task, dueHasTime: true } : task,
    );
    expect(
      taskDisplayGroups({
        index: indexTasks(timed),
        bookId: 'book',
        view: { ...defaultTaskDisplay(), due: 'overdue' },
        showCompleted: false,
        now,
      }).matchedCount,
    ).toBe(1);
    expect(project({ due: 'next7' }).matchedCount).toBe(2);
    expect(project({ created: 'today' }).matchedCount).toBe(1);
    expect(project({ created: 'last7' }).matchedCount).toBe(2);
  });

  it('groups overdue dates together and puts undated tasks last', () => {
    const dated = [iso(10), undefined, iso(7), iso(9), iso(8), iso(9, 13)].map((dueAt, i) => ({
      id: String(i),
      parentId: 'book',
      content: String(i),
      dueAt,
      dueHasTime: i === 5,
    })) as Tasks[];

    const result = taskDisplayGroups({
      index: indexTasks(dated),
      bookId: 'book',
      view: { ...defaultTaskDisplay(), groupBy: 'date' },
      showCompleted: true,
      now,
    });

    expect(result.groups.map((group) => group.title)).toEqual([
      'Overdue',
      'Today',
      'Tomorrow',
      'No date',
    ]);
    expect(result.groups[0].rows.map((row) => row.task.id)).toEqual(['2', '4', '5']);
    expect(result.matchedCount).toBe(6);
  });

  it('groups by creation date without treating older tasks as overdue', () => {
    const result = project({ groupBy: 'created' });
    expect(result.groups.map((group) => group.id)).toEqual([
      'view:["created","2026-12-1"]',
      'view:["created","2026-12-8"]',
      'view:["created","2026-12-9"]',
    ]);
    expect(result.groups[2].title).toBe('Today');
  });

  it('keeps a filtered branch collapsed without losing its matching child count', () => {
    const result = taskDisplayGroups({
      index: indexTasks(tasks),
      bookId: 'book',
      view: { ...defaultTaskDisplay(), due: 'none' },
      showCompleted: false,
      filteredCollapsed: new Set(['parent']),
      now,
    });

    expect(result.groups[1].rows.map((row) => row.task.id)).toEqual(['parent']);
    expect(result.groups[1].rows[0]).toMatchObject({ contextOnly: true, expanded: false });
    expect(result.matchedCount).toBe(1);
  });

  it('validates persisted preferences and restores defaults for corrupt fields', () => {
    expect(
      restoreTaskDisplay({
        groupBy: 'priority',
        sortBy: 'priority',
        priorities: [1, 1, 9, '2'],
        tags: ['beam', 'beam', null],
        direction: 'desc',
      }),
    ).toEqual({ ...defaultTaskDisplay(), tags: ['beam'] });
    expect(restoreTaskDisplay(null)).toEqual(defaultTaskDisplay());
  });
});

describe('Nested task rows', () => {
  const task = (id: string, parentId: string, isDone = false) =>
    ({ id, parentId, isDone, content: id }) as Tasks;
  const tasks = [
    task('root', 'book', true),
    task('child', 'root'),
    task('leaf', 'child', true),
    { ...task('other', 'book'), defaultOrder: 1 },
    task('foreign', 'other-book'),
  ];

  function rowsFor(input: Tasks[], expanded: string[] = [], showCompleted = true) {
    return taskDisplayGroups({
      index: indexTasks(input),
      bookId: 'book',
      view: defaultTaskDisplay(),
      showCompleted,
      expanded: new Set(expanded),
    }).rows;
  }

  it('only shows roots until expanded, counts the full subtree and ignores other logbooks', () => {
    const rows = rowsFor(tasks);
    expect(rows.map((row) => row.task.id)).toEqual(['root', 'other']);
    expect(rows[0].descendantCount).toBe(2);
  });

  it('preserves tree ordering and depth when expanded', () => {
    const rows = rowsFor(tasks, ['root', 'child']);
    expect(rows.map((row) => [row.task.id, row.depth])).toEqual([
      ['root', 0],
      ['child', 1],
      ['leaf', 2],
      ['other', 0],
    ]);
  });

  it('retains a completed ancestor of an open match', () => {
    const rows = rowsFor(tasks, [], false);
    expect(rows.map((row) => row.task.id)).toEqual(['root', 'child', 'other']);
    expect(rows[0].contextOnly).toBe(true);
  });

  it('does not hang on corrupt cycles, duplicate IDs or deleted branches', () => {
    const rows = rowsFor(
      [
        ...tasks,
        task('root', 'leaf'),
        { ...task('deleted', 'book'), deleted: true },
        task('hidden', 'deleted'),
      ],
      ['root', 'child', 'leaf'],
    );
    expect(rows.map((row) => row.task.id)).toEqual(['root', 'child', 'leaf', 'other']);
  });
});

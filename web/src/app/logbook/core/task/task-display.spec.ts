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
    priority: 2,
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
    priority: 1,
    tags: ['calibration'],
    dueAt: iso(10),
    createdAt: iso(1),
  },
  { id: 'done', parentId: 'parent', content: 'Done', isDone: true, dueAt: iso(8) },
] as Tasks[];
function project(view: Partial<TaskDisplay> = {}) {
  return taskDisplayGroups(
    tasks,
    'book',
    { ...defaultTaskDisplay(), ...view },
    'open',
    new Set(['parent']),
    new Set(),
    now,
  );
}
describe('task display projection', () => {
  it('combines dimensions with AND and values within a filter with OR', () => {
    const result = project({
      groupBy: 'tag',
      tags: ['beam', 'calibration'],
      priorities: [2, 4],
      due: 'none',
      created: 'last7',
    });
    expect(result.matchedCount).toBe(1);
    expect(result.groups.map((group) => group.title)).toEqual(['beam', 'calibration']);
    expect(result.groups.every((group) => group.rows[0].task.id === 'child')).toBe(true);
    expect(result.rows[0].viewContext).toBe('Preparation / Z parent');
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
    const result = taskDisplayGroups(
      tasks,
      'book',
      { ...defaultTaskDisplay(), text: 'A child' },
      'open',
      new Set(),
      new Set(),
      now,
    );
    expect(result.groups[1].rows.map((row) => row.task.id)).toEqual(['parent', 'child']);
    expect(result.groups[1].rows[0]).toMatchObject({ contextOnly: true, descendantCount: 2 });
    expect(result.matchedCount).toBe(1);
  });
  it('groups independently of sorting and keeps missing dates last in both directions', () => {
    for (const direction of ['asc', 'desc'] as const) {
      const result = project({ groupBy: 'tag', sortBy: 'date', direction });
      expect(
        result.groups.find((group) => group.title === 'beam').rows.map((row) => row.task.id),
      ).toEqual(['parent', 'child']);
    }
    expect(
      project({ groupBy: 'priority', sortBy: 'name' }).groups.map((group) => group.title),
    ).toEqual(['Priority 1', 'Priority 2', 'No priority']);
  });
  it('uses local day boundaries and distinguishes dates from timed overdue tasks', () => {
    expect(project({ due: 'today' }).matchedCount).toBe(1);
    expect(project({ due: 'overdue' }).matchedCount).toBe(0);
    const timed = tasks.map((task) =>
      task.id === 'parent' ? { ...task, dueHasTime: true } : task,
    );
    expect(
      taskDisplayGroups(
        timed,
        'book',
        { ...defaultTaskDisplay(), due: 'overdue' },
        'open',
        new Set(),
        new Set(),
        now,
      ).matchedCount,
    ).toBe(1);
    expect(project({ due: 'next7' }).matchedCount).toBe(2);
    expect(project({ created: 'today' }).matchedCount).toBe(1);
    expect(project({ created: 'last7' }).matchedCount).toBe(2);
  });
  it('validates persisted preferences and restores defaults for corrupt fields', () => {
    expect(
      restoreTaskDisplay({
        groupBy: 'unknown',
        priorities: [1, 1, 9, '2'],
        tags: ['beam', 'beam', null],
        direction: 'desc',
      }),
    ).toEqual({ ...defaultTaskDisplay(), priorities: [1], tags: ['beam'] });
    expect(restoreTaskDisplay(null)).toEqual(defaultTaskDisplay());
  });
});

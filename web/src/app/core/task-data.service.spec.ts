import { firstValueFrom, of } from 'rxjs';
import { TaskDataService } from './remote-data.service';
import { Tasks } from '@model/tasks';

describe('TaskDataService nested loading', () => {
  it('batches sibling parents, keeps ACL-filtered branches and terminates cycles', async () => {
    const service = new TaskDataService(null, null);
    const filters: any[] = [];
    vi.spyOn(service as any, 'getSnippets').mockImplementation((_path: string, options: any) => {
      const filter = JSON.parse(options.params.get('filter'));
      filters.push(filter);
      const parents = filter.where.parentId.inq;
      const task = (id: string, parentId: string) => ({ id, parentId }) as Tasks;
      if (parents.includes('book')) return of([task('a', 'book'), task('b', 'book')]);
      if (parents.includes('a')) return of([task('c', 'a')]);
      return of([task('a', 'c')]);
    });
    expect((await firstValueFrom(service.getTaskTree$('book'))).map((task) => task.id)).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect(filters.map((filter) => filter.where.parentId.inq)).toEqual([
      ['book'],
      ['a', 'b'],
      ['c'],
    ]);
    expect(filters[0].where.deleted).toEqual({ neq: true });
  });
  it('bounds each parent batch when a logbook has many root tasks', async () => {
    const service = new TaskDataService(null, null);
    const batches: string[][] = [];
    vi.spyOn(service as any, 'getSnippets').mockImplementation((_path: string, options: any) => {
      const parents = JSON.parse(options.params.get('filter')).where.parentId.inq;
      batches.push(parents);
      return of(
        parents.includes('book')
          ? Array.from({ length: 101 }, (_, index) => ({ id: `task-${index}`, parentId: 'book' }))
          : [],
      );
    });
    expect(await firstValueFrom(service.getTaskTree$('book'))).toHaveLength(101);
    expect(batches.map((batch) => batch.length)).toEqual([1, 100, 1]);
  });
});

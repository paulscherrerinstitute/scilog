import { Subject } from 'rxjs';
import { paginatedResource } from './paginated-resource';

describe('paginatedResource', () => {
  it('shares an outstanding range while independent ranges finish in either order', async () => {
    const first = new Subject<number[]>(),
      second = new Subject<number[]>();
    const load = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const pages = paginatedResource<number>(load);
    const a = pages.read(0, 2);
    const b = pages.read(2, 2);
    expect(pages.read(0, 2)).toBe(a);
    expect(load.mock.calls).toEqual([
      [0, 2],
      [2, 2],
    ]);
    second.next([3, 4]);
    expect(await b).toEqual([3, 4]);
    expect(pages.loaded()).toBe(false);
    first.next([1, 2]);
    expect(await a).toEqual([1, 2]);
    expect(pages.loaded()).toBe(true);
  });
  it('keeps the replacement range pending when its cancelled predecessor settles', async () => {
    const rows = new Subject<number[]>();
    const pages = paginatedResource<number>(() => rows);
    const previous = pages.read(0, 1);
    pages.reset();
    const replacement = pages.read(0, 1);
    expect(await previous).toEqual([]);
    expect(pages.loaded()).toBe(false);
    expect(pages.read(0, 1)).toBe(replacement);
    rows.next([3]);
    expect(await replacement).toEqual([3]);
  });

  it('cancels all ranges without publishing the previous query or clearing a newer error', async () => {
    const one = new Subject<number[]>(),
      two = new Subject<number[]>(),
      three = new Subject<number[]>();
    const pages = paginatedResource<number>(
      vi.fn().mockReturnValueOnce(one).mockReturnValueOnce(two).mockReturnValueOnce(three),
    );
    const a = pages.read(0, 1);
    const b = pages.read(1, 1);
    pages.reset();
    const c = pages.read(0, 1);
    expect(one.observed || two.observed).toBe(false);
    expect(pages.loaded()).toBe(false);
    expect(pages.read(0, 1)).toBe(c);
    const error = new Error('offline');
    three.error(error);
    expect(await Promise.all([a, b, c])).toEqual([[], [], []]);
    expect(pages.loaded()).toBe(true);
    expect(pages.error()).toBe(error);
    pages.reset();
    expect(pages.error()).toBeNull();
  });

  it('discards rows and errors settled in the same turn as a reset', async () => {
    const rows = new Subject<number[]>();
    const failed = new Subject<number[]>();
    const pages = paginatedResource<number>((index) => (index === 0 ? rows : failed));
    const first = pages.read(0, 1);
    const second = pages.read(1, 1);
    rows.next([9]);
    failed.error(new Error('obsolete'));
    pages.reset();
    expect(await Promise.all([first, second])).toEqual([[], []]);
    expect(pages.error()).toBeNull();
    expect(pages.loaded()).toBe(false);
  });
});

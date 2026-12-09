import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { ScrollBaseService } from './scroll-base.service';
import { IDatasource } from 'ngx-ui-scroll';
import { of, Subject, throwError } from 'rxjs';
import { WidgetItemConfig } from '@model/config';

class StartsAt extends ScrollBaseService {
  constructor(private readonly start: number) {
    super();
  }

  protected override async initialPosition() {
    return { index: this.start };
  }

  override loadRange() {
    return of([]);
  }
}

class StartsLater extends ScrollBaseService {
  readonly fetched: number[] = [];
  know: () => void = () => {};
  fail: (error: Error) => void;
  private readonly known = new Promise<void>((resolve, reject) => {
    this.know = resolve;
    this.fail = reject;
  });

  constructor(private readonly start: number) {
    super();
  }

  protected override async initialPosition() {
    await this.known;
    return { index: this.start };
  }

  override loadRange(index: number) {
    this.fetched.push(index);
    return of([{ id: `entry ${index}` }]);
  }
}

const LIST_START_WAIT = 2000;

const page = (list: ScrollBaseService, index: number) =>
  (list.datasource.get as (index: number, count: number) => Promise<unknown[]>)(index, 50);

describe('ScrollBaseService', () => {
  let service: ScrollBaseService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [ScrollBaseService],
    });
    service = TestBed.inject(ScrollBaseService);
  });

  describe('an item that is announced', () => {
    type Held = { id?: string };
    let held: Held[];
    let calls: string[];
    let adapter: {
      init: boolean;
      relax: Mock;
      fix: Mock;
      replace: Mock;
      append: Mock;
      prepend: Mock;
      reset: Mock;
      reload: Mock;
    };

    const listWith = (items: Held[], arriving: Held[] = []) => {
      held = items;
      calls = [];
      adapter = {
        init: true,
        relax: vi.fn().mockImplementation(async () => {
          calls.push('relax');
          held = [...held, ...arriving];
        }),
        replace: vi.fn(),
        fix: vi.fn().mockImplementation(async ({ updater }) => {
          calls.push('fix');
          held.forEach((data, $index) => updater({ $index, data, element: null }));
        }),
        append: vi.fn().mockImplementation(async () => calls.push('append')),
        prepend: vi.fn().mockImplementation(async () => calls.push('prepend')),
        reset: vi.fn(),
        reload: vi.fn(),
      };
      service.datasource = { adapter } as unknown as IDatasource;
    };

    beforeEach(() => vi.spyOn(console, 'log').mockReturnValue(undefined));

    it('is added at the end, once the list has come to rest', async () => {
      listWith([{ id: 'a' }]);
      await service.appendToEOF({ id: 'b' });
      expect(calls).toEqual(['relax', 'fix', 'append']);
      expect(adapter.append).toHaveBeenCalledExactlyOnceWith({ items: [{ id: 'b' }], eof: true });
    });

    it('is added at the start, once the list has come to rest', async () => {
      listWith([{ id: 'a' }]);
      await service.prependToBOF({ id: 'b' });
      expect(calls).toEqual(['relax', 'fix', 'prepend']);
      expect(adapter.prepend).toHaveBeenCalledExactlyOnceWith({
        items: [{ id: 'b' }],
        bof: true,
        increase: true,
      });
    });

    it('is added to a list that holds nothing', async () => {
      listWith([]);
      await service.appendToEOF({ id: 'b' });
      expect(adapter.append).toHaveBeenCalledTimes(1);
    });

    it('restarts a refreshed range at the current visible index', async () => {
      listWith([{ id: 'a' }]);
      Object.assign(adapter, { firstVisible: { $index: 500 } });
      await service.reload();
      expect(adapter.reload).toHaveBeenCalledExactlyOnceWith(500);
    });

    function pendingJump(previous?: number) {
      Object.defineProperty(service, 'preserveItemSizesOnJump', { value: true });
      listWith([{ id: 'a' }]);
      Object.assign(adapter, { firstVisible: { $index: 500 } });
      const earlier = previous === undefined ? undefined : service.goToSnippetIndex(previous);
      let finish!: () => void;
      adapter.reload.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
      const jump = service.goToSnippetIndex(3);
      return { earlier, jump, finish };
    }

    it.each([undefined, 3, 7])(
      'keeps the active jump during a refresh (prior target %s)',
      async (previous) => {
        const { earlier, jump, finish } = pendingJump(previous);
        await earlier;
        adapter.reload.mockClear();
        await service.reload();
        expect(adapter.reload).toHaveBeenCalledExactlyOnceWith(3);
        finish();
        await jump;
        await service.reload();
        expect(adapter.reload).toHaveBeenLastCalledWith(500);
      },
    );

    it('drops a pending jump target when the query resets', async () => {
      const { jump, finish } = pendingJump();
      service.reset();
      await service.reload();
      expect(adapter.reload).toHaveBeenLastCalledWith(500);
      finish();
      await jump;
    });

    it('is not added at the end again when the list holds it', async () => {
      listWith([{ id: 'a' }, { id: 'b' }]);
      await service.appendToEOF({ id: 'b' });
      expect(adapter.append).not.toHaveBeenCalled();
    });

    it('is not added at the start again when the list holds it', async () => {
      listWith([{ id: 'b' }, { id: 'c' }]);
      await service.prependToBOF({ id: 'b' });
      expect(adapter.prepend).not.toHaveBeenCalled();
    });

    it('is not added again when the list read it from the server while it was awaited', async () => {
      listWith([], [{ id: 'b' }]);
      await service.appendToEOF({ id: 'b' });
      expect(adapter.append).not.toHaveBeenCalled();

      listWith([{ id: 'c' }], [{ id: 'b' }]);
      await service.prependToBOF({ id: 'b' });
      expect(adapter.prepend).not.toHaveBeenCalled();
    });

    it('is looked for only once the list has come to rest', async () => {
      listWith([{ id: 'a' }]);
      let rest!: () => void;
      adapter.relax.mockReturnValue(new Promise<void>((resolve) => (rest = resolve)));
      const adding = service.appendToEOF({ id: 'b' });
      await Promise.resolve();
      expect(adapter.fix).not.toHaveBeenCalled();
      rest();
      await adding;
      expect(adapter.fix).toHaveBeenCalledTimes(1);
      expect(adapter.append).toHaveBeenCalledTimes(1);
    });

    it('is left out when the list starts over while it waits', async () => {
      for (const add of [
        () => service.appendToEOF({ id: 'b' }),
        () => service.prependToBOF({ id: 'b' }),
      ]) {
        listWith([{ id: 'a' }]);
        adapter.relax.mockImplementation(async () => service.reset());
        await add();
        expect(adapter.fix).not.toHaveBeenCalled();
        expect(adapter.append).not.toHaveBeenCalled();
        expect(adapter.prepend).not.toHaveBeenCalled();
      }
    });

    it('is left out when the reader jumps elsewhere in the list while it waits', async () => {
      Object.defineProperty(service, 'preserveItemSizesOnJump', { value: true });
      for (const add of [
        () => service.appendToEOF({ id: 'b' }),
        () => service.prependToBOF({ id: 'b' }),
      ]) {
        listWith([{ id: 'a' }]);
        adapter.relax.mockImplementationOnce(async () => {
          adapter.relax.mockResolvedValue(undefined);
          await service.goToSnippetIndex(40);
        });
        await add();
        expect(adapter.reload).toHaveBeenCalledWith(40);
        expect(adapter.append).not.toHaveBeenCalled();
        expect(adapter.prepend).not.toHaveBeenCalled();
      }
    });

    it('is left out when the list starts over while it is looked for', async () => {
      for (const add of [
        () => service.appendToEOF({ id: 'b' }),
        () => service.prependToBOF({ id: 'b' }),
      ]) {
        listWith([{ id: 'a' }]);
        adapter.fix.mockImplementation(async () => service.reset());
        await add();
        expect(adapter.append).not.toHaveBeenCalled();
        expect(adapter.prepend).not.toHaveBeenCalled();
      }
    });

    it('brings the replies that arrived before it to the copy the list holds', async () => {
      const entry: Held & { subsnippets?: Held[] } = { id: 'b', subsnippets: [{ id: 'r1' }] };
      listWith([entry, { id: 'other' }]);
      adapter.replace.mockImplementation(({ predicate, items }) => {
        held = held.flatMap((data) => (predicate({ data }) ? items : [data]));
      });
      await service.appendToEOF({ id: 'b', subsnippets: [{ id: 'r1' }, { id: 'r2' }] });
      expect(adapter.append).not.toHaveBeenCalled();
      expect(entry.subsnippets).toEqual([{ id: 'r1' }]);
      expect(held).toEqual([
        { id: 'b', subsnippets: [{ id: 'r1' }, { id: 'r2' }] },
        { id: 'other' },
      ]);
    });

    it('is added when it cannot be told apart, for want of an id', async () => {
      listWith([{}, { id: 'a' }]);
      await service.appendToEOF({});
      expect(adapter.append).toHaveBeenCalledTimes(1);
      expect(adapter.fix).not.toHaveBeenCalled();
    });
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('clears loaded state on reset after a completed range', async () => {
    const list = new StartsAt(0);
    await list.initialize(null);
    await page(list, 0);
    expect(list.isLoaded).toBe(true);
    list.reset();
    expect(list.isLoaded).toBe(false);
  });

  it('reports a page that did not load, so that a list with items asks for it again', async () => {
    const list = new StartsAt(0);
    const load = vi.spyOn(list, 'loadRange');
    load.mockReturnValue(throwError(() => new Error('offline')));
    list['setupDatasource']();
    const adapter = { itemsCount: 50 };
    Object.assign(list.datasource, { adapter });
    await expect(page(list, 50)).rejects.toThrow('did not load');
    adapter.itemsCount = 0;
    await expect(page(list, 0)).resolves.toEqual([]);
    adapter.itemsCount = 50;
    load.mockReturnValue(of([]));
    await expect(page(list, 50), 'an empty page is where the list ends').resolves.toEqual([]);
    expect(list.pageError()).toBeNull();
  });

  describe('the place a list starts at', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    let init$: Subject<boolean>;
    let adapter: {
      init: boolean;
      init$: Subject<boolean>;
      reload: Mock;
      reset: Mock;
      relax?: Mock;
    };

    const listOn = (list: ScrollBaseService, running = false) => {
      init$ = new Subject();
      const tell = init$.next.bind(init$);
      init$.next = (started: boolean) => {
        adapter.init = started;
        tell(started);
      };
      adapter = {
        init: running,
        init$,
        reload: vi.fn().mockResolvedValue(undefined),
        reset: vi.fn().mockImplementation(async (to: IDatasource) => {
          if (adapter.init && to)
            Object.assign(list.datasource, { get: to.get, settings: to.settings });
        }),
      };
      list.datasource = { adapter } as unknown as IDatasource;
      list['shown'] = { config: null, startIndex: 0 };
    };
    const lastStart = () => adapter.reset.mock.lastCall[0].settings.startIndex;

    it('is not kept by a view that was replaced while the list was starting', async () => {
      const list = new StartsAt(451);
      listOn(list);
      let current = true;
      void list.initialize(null, () => current);
      await vi.advanceTimersByTimeAsync(0);
      current = false;
      init$.next(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(list.startIndex).toBe(0);
      expect(lastStart()).toBe(0);
    });

    it('is handed over once the list runs, when it was found out before that', async () => {
      const list = new StartsAt(451);
      listOn(list);
      let ready = false;
      void list.initialize(null).then(() => (ready = true));
      await vi.advanceTimersByTimeAsync(0);
      expect(adapter.reset.mock.calls.length).toBe(1);
      expect(lastStart()).toBe(0);
      expect(ready).toBe(false);

      init$.next(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(adapter.reset.mock.calls.length).toBe(1);

      init$.next(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(adapter.reset.mock.calls.length).toBe(2);
      expect(lastStart()).toBe(451);
      expect(adapter.reload.mock.calls.length).toBe(2);
      expect(ready).toBe(true);
      expect(init$.observed).toBe(false);
    });

    it('is not waited with when it is the one that was assumed', async () => {
      const list = new StartsAt(0);
      listOn(list);
      let ready = false;
      void list.initialize(null).then(() => (ready = true));
      await vi.advanceTimersByTimeAsync(0);
      expect(adapter.reset.mock.calls.length).toBe(2);
      expect(ready).toBe(true);
      expect(init$.observed).toBe(false);
    });

    it('is handed to a list that already runs right away', async () => {
      const list = new StartsAt(451);
      listOn(list, true);
      let ready = false;
      void list.initialize(null).then(() => (ready = true));
      await vi.advanceTimersByTimeAsync(0);
      expect(lastStart()).toBe(451);
      expect(ready).toBe(true);
      expect(init$.observed).toBe(false);
    });

    it('is not kept back for good by a list that never starts', async () => {
      const list = new StartsAt(451);
      listOn(list);
      let ready = false;
      void list.initialize(null).then(() => (ready = true));
      await vi.advanceTimersByTimeAsync(1999);
      expect(ready).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(ready).toBe(true);
    });

    it('is handed over when the list starts after it stopped waiting', async () => {
      const list = new StartsAt(451);
      listOn(list);
      void list.initialize(null);
      await vi.advanceTimersByTimeAsync(LIST_START_WAIT);
      const resets = adapter.reset.mock.calls.length;
      const reloads = adapter.reload.mock.calls.length;

      init$.next(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(adapter.reset.mock.calls.length).toBe(resets + 1);
      expect(lastStart()).toBe(451);
      expect(adapter.reload.mock.calls.length).toBe(reloads + 1);
      expect(init$.observed).toBe(false);
    });

    it('is not handed over late once the list was started over meanwhile', async () => {
      const list = new StartsAt(451);
      listOn(list);
      void list.initialize(null);
      await vi.advanceTimersByTimeAsync(LIST_START_WAIT);
      list.reset();
      expect(init$.observed).toBe(false);
      const resets = adapter.reset.mock.calls.length;

      init$.next(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(adapter.reset.mock.calls.length).toBe(resets);
    });

    it('is handed over when the list starts, for a view that replaced another at the same place', async () => {
      const list = new StartsAt(0);
      listOn(list);
      const first = { general: { title: 'first' } } as unknown as WidgetItemConfig;
      const second = { general: { title: 'second' } } as unknown as WidgetItemConfig;
      await list.initialize(first);
      await list.initialize(second);
      const resets = adapter.reset.mock.calls.length;

      init$.next(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(adapter.reset.mock.calls.length).toBe(resets + 1);
      const asked = vi.spyOn(list, 'loadRange');
      await page(list, 0);
      expect(asked).toHaveBeenCalledWith(0, 50, second);
      expect(init$.observed).toBe(false);
    });

    it('is not handed over late by a view that was replaced meanwhile', async () => {
      const list = new StartsAt(451);
      listOn(list);
      let current = true;
      void list.initialize(null, () => current);
      await vi.advanceTimersByTimeAsync(LIST_START_WAIT);
      current = false;
      const resets = adapter.reset.mock.calls.length;

      init$.next(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(adapter.reset.mock.calls.length).toBe(resets);
    });

    const runningListOn = (list: ScrollBaseService) => {
      listOn(list, true);
      adapter.reset.mockImplementation(async (to: IDatasource) => {
        Object.assign(list.datasource, { get: to.get, settings: to.settings });
      });
    };

    it('is known before a list that runs already fetches a page', async () => {
      const list = new StartsLater(451);
      runningListOn(list);
      void list.initialize(null);
      await vi.advanceTimersByTimeAsync(0);
      let first: unknown[] | undefined;
      void page(list, 0).then((items) => (first = items));
      await vi.advanceTimersByTimeAsync(0);
      expect(list.fetched).toEqual([]);
      expect(first).toBeUndefined();

      list.know();
      await vi.advanceTimersByTimeAsync(0);
      expect(first).toEqual([]);
      expect(list.fetched).toEqual([]);
      void page(list, 451);
      await vi.advanceTimersByTimeAsync(0);
      expect(list.fetched).toEqual([451]);
    });

    it('does not cost a list that starts later its first page', async () => {
      const list = new StartsLater(0);
      void list.initialize(null);
      await vi.advanceTimersByTimeAsync(0);
      void page(list, 0);
      await vi.advanceTimersByTimeAsync(0);
      expect(list.fetched).toEqual([]);

      list.know();
      await vi.advanceTimersByTimeAsync(0);
      expect(list.fetched).toEqual([0]);
    });

    it('releases queued pages without fetching when the initial count fails and permits retry', async () => {
      const list = new StartsLater(0);
      const error = new Error('no count');
      const failed = expect(list.initialize(null)).rejects.toBe(error);
      await vi.advanceTimersByTimeAsync(0);
      const waiting = page(list, 0);
      list.fail(error);
      await failed;
      expect(await waiting).toEqual([]);
      expect(list.fetched).toEqual([]);

      await page(list, 0);
      expect(list.fetched).toEqual([0]);
    });

    it('does not keep a view that replaces another waiting for the first one', async () => {
      class FirstNeverKnown extends StartsLater {
        private asked = 0;
        protected override async initialPosition(): Promise<{ index: number }> {
          if (this.asked++ === 0) return new Promise<{ index: number }>(() => {});
          return { index: 451 };
        }
      }
      const list = new FirstNeverKnown(0);
      runningListOn(list);
      adapter.reload.mockImplementation(async () => {
        await page(list, list.datasource.settings.startIndex);
      });
      void list.initialize(null);
      await vi.advanceTimersByTimeAsync(0);

      let ready = false;
      void list.initialize(null).then(() => (ready = true));
      await vi.advanceTimersByTimeAsync(0);
      expect(ready).toBe(true);
      expect(lastStart()).toBe(451);
      expect(list.fetched.at(-1)).toBe(451);
    });

    describe('when the reader asks for another one', () => {
      class KeepsSizes extends StartsAt {
        protected override readonly preserveItemSizesOnJump = true;
      }

      it('is gone to once the list runs', async () => {
        const list = new KeepsSizes(0);
        listOn(list);
        await list.initialize(null);
        adapter.reload.mockClear();
        adapter.relax = vi.fn().mockResolvedValue(undefined);
        const arrived = vi.fn();
        void list.goToSnippetIndex(40).then(arrived);
        await vi.advanceTimersByTimeAsync(1000);
        expect(adapter.reload).not.toHaveBeenCalled();
        expect(arrived).not.toHaveBeenCalled();

        init$.next(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(adapter.reload.mock.calls).toEqual([[40]]);
        expect(arrived).toHaveBeenCalledTimes(1);
        expect(init$.observed).toBe(false);
      });

      it('is forgotten when another view takes the list before it runs', async () => {
        const list = new KeepsSizes(0);
        listOn(list);
        await list.initialize(null);
        void list.goToSnippetIndex(40);
        void list.initialize(null);
        await vi.advanceTimersByTimeAsync(0);

        init$.next(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(lastStart()).toBe(0);
        expect(adapter.reload).not.toHaveBeenCalledWith(40);
      });
    });

    it('is not kept back by a list that went away before it started', async () => {
      const list = new StartsAt(451);
      listOn(list);
      let ready = false;
      void list.initialize(null).then(() => (ready = true));
      await vi.advanceTimersByTimeAsync(0);
      init$.complete();
      await vi.advanceTimersByTimeAsync(0);
      expect(ready).toBe(true);
    });
  });
});

import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { ScrollBaseService } from './scroll-base.service';
import { IDatasource } from 'ngx-ui-scroll';
import { Subject } from 'rxjs';
import { WidgetItemConfig } from '@model/config';

class StartsAt extends ScrollBaseService {
  constructor(private readonly start: number) {
    super();
  }

  protected override async calculateStartIndex() {
    return this.start;
  }

  override getDataBuffer() {
    return Promise.resolve([]) as never;
  }
}

class StartsLater extends ScrollBaseService {
  readonly fetched: number[] = [];
  know: () => void = () => {};
  private readonly known = new Promise<void>((resolve) => (this.know = resolve));

  constructor(private readonly start: number) {
    super();
  }

  protected override async calculateStartIndex() {
    await this.known;
    return this.start;
  }

  override getDataBuffer(index: number) {
    this.fetched.push(index);
    return Promise.resolve([{ id: `entry ${index}` }]) as never;
  }
}

class NeverLoads extends ScrollBaseService {
  override getDataBuffer() {
    return Promise.reject(new Error('Service Unavailable')) as never;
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
      relax: Mock;
      fix: Mock;
      append: Mock;
      prepend: Mock;
      insert: Mock;
      reset: Mock;
      reload: Mock;
    };

    const listWith = (items: Held[], arriving: Held[] = []) => {
      held = items;
      calls = [];
      adapter = {
        relax: vi.fn().mockImplementation(async () => {
          calls.push('relax');
          held = [...held, ...arriving];
        }),
        fix: vi.fn().mockImplementation(async ({ updater }) => {
          calls.push('fix');
          held.forEach((data, $index) => updater({ $index, data, element: null }));
        }),
        append: vi.fn().mockImplementation(async () => calls.push('append')),
        prepend: vi.fn().mockImplementation(async () => calls.push('prepend')),
        insert: vi.fn().mockImplementation(async ({ before }) => {
          calls.push('insert');
          held.some((data, $index) => before({ $index, data, element: null }));
        }),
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
      expect(adapter.prepend).toHaveBeenCalledExactlyOnceWith({ items: [{ id: 'b' }], bof: true });
    });

    it('is put in front of the first one that comes next', async () => {
      listWith([{ id: 'a' }, { id: 'c' }, { id: 'd' }]);
      await service.insertBefore({ id: 'b' }, ({ id }) => id > 'b', true);
      expect(calls).toEqual(['relax', 'fix', 'insert']);
      const { before, ...rest } = adapter.insert.mock.lastCall[0];
      expect(held.find((data) => before({ data }))).toEqual({ id: 'c' });
      expect(rest).toEqual({ items: [{ id: 'b' }], decrease: true });
    });

    it('is added at the end when the one that comes next is not loaded any more', async () => {
      listWith([{ id: 'a' }]);
      await service.insertBefore({ id: 'b' }, ({ id }) => id > 'b', true);
      expect(adapter.append).toHaveBeenCalledExactlyOnceWith({ items: [{ id: 'b' }], eof: true });
    });

    it('is added to a list that holds nothing', async () => {
      listWith([]);
      await service.appendToEOF({ id: 'b' });
      expect(adapter.append).toHaveBeenCalledTimes(1);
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

    it('is not put between the others again when the list holds it', async () => {
      listWith([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
      await service.insertBefore({ id: 'b' }, ({ id }) => id > 'b', true);
      expect(adapter.insert).not.toHaveBeenCalled();
      expect(adapter.append).not.toHaveBeenCalled();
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
        () => service.insertBefore({ id: 'b' }, () => true, false),
      ]) {
        listWith([{ id: 'a' }]);
        adapter.relax.mockImplementation(async () => service.reset());
        await add();
        expect(adapter.fix).not.toHaveBeenCalled();
        expect(adapter.append).not.toHaveBeenCalled();
        expect(adapter.prepend).not.toHaveBeenCalled();
        expect(adapter.insert).not.toHaveBeenCalled();
      }
    });

    it('is left out when the reader jumps elsewhere in the list while it waits', async () => {
      Object.defineProperty(service, 'preserveItemSizesOnJump', { value: true });
      for (const add of [
        () => service.appendToEOF({ id: 'b' }),
        () => service.prependToBOF({ id: 'b' }),
        () => service.insertBefore({ id: 'b' }, () => true, false),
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
        expect(adapter.insert).not.toHaveBeenCalled();
      }
    });

    it('is left out when the list starts over while it is looked for', async () => {
      for (const add of [
        () => service.appendToEOF({ id: 'b' }),
        () => service.prependToBOF({ id: 'b' }),
        () => service.insertBefore({ id: 'b' }, () => true, false),
      ]) {
        listWith([{ id: 'a' }]);
        adapter.fix.mockImplementation(async () => service.reset());
        await add();
        expect(adapter.append).not.toHaveBeenCalled();
        expect(adapter.prepend).not.toHaveBeenCalled();
        expect(adapter.insert).not.toHaveBeenCalled();
      }
    });

    it('brings the replies that arrived before it to the copy the list holds', async () => {
      const entry: Held & { subsnippets?: Held[] } = { id: 'b', subsnippets: [{ id: 'r1' }] };
      listWith([entry]);
      await service.appendToEOF({ id: 'b', subsnippets: [{ id: 'r1' }, { id: 'r2' }] });
      expect(adapter.append).not.toHaveBeenCalled();
      expect(entry.subsnippets).toEqual([{ id: 'r1' }, { id: 'r2' }]);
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

  it('should decorate with isLoadedDecorator', async () => {
    const toDecorate = async (index, count, config) => index + count + config;
    const decorated = await service.isLoadedDecorator(toDecorate)(1, 2, 3);
    expect(decorated).toEqual(6);
  });

  it('should reset isLoaded flag after reset', async () => {
    service.datasource = { adapter: { reset: async () => ({}) } } as IDatasource;
    service.isLoaded = true;
    service.reset();
    expect(service.isLoaded).toEqual(false);
  });

  it('asks for a page where the server has it, also after items were added on top', async () => {
    const list = new StartsLater(0);
    list['setupDatasource']();
    const bufferInfo = { absMinIndex: 0 };
    Object.assign(list.datasource, { adapter: { bufferInfo } });
    await page(list, 50);
    bufferInfo.absMinIndex = -3;
    await page(list, 50);
    await page(list, -3);
    expect(list.fetched).toEqual([50, 53, 0]);
  });

  it('asks for a page where the server has it, also when the list begins further down', async () => {
    const list = new StartsLater(0);
    list['setupDatasource']();
    Object.assign(list.datasource, { adapter: { bufferInfo: { absMinIndex: 79 } } });
    await page(list, 130);
    expect(list.fetched).toEqual([130]);
  });

  it('reports a page that did not load, so that a list with items asks for it again', async () => {
    const logged = vi.spyOn(console, 'error').mockReturnValue(undefined);
    const list = new NeverLoads();
    list['setupDatasource']();
    const adapter = { itemsCount: 50 };
    Object.assign(list.datasource, { adapter });
    await expect(page(list, 50)).rejects.toThrow('did not load');
    adapter.itemsCount = 0;
    await expect(page(list, 0)).resolves.toBeUndefined();
    expect(logged).toHaveBeenCalledTimes(2);
    expect(list.isLoaded).toBe(true);
  });

  it('passes an empty page on, because that is where the list ends', async () => {
    const list = new StartsAt(0);
    list['setupDatasource']();
    Object.assign(list.datasource, { adapter: { itemsCount: 50 } });
    await expect(page(list, 50)).resolves.toEqual([]);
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
      const asked = vi.spyOn(list, 'getDataBuffer');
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

    it('does not keep pages back when it cannot be found out', async () => {
      class Fails extends StartsLater {
        protected override async calculateStartIndex(): Promise<number> {
          throw new Error('no count');
        }
      }
      const list = new Fails(0);
      let failed = false;
      void list.initialize(null).catch(() => (failed = true));
      await vi.advanceTimersByTimeAsync(0);
      expect(failed).toBe(true);
      void page(list, 0);
      await vi.advanceTimersByTimeAsync(0);
      expect(list.fetched).toEqual([0]);
    });

    it('does not keep a view that replaces another waiting for the first one', async () => {
      class FirstNeverKnown extends StartsLater {
        private asked = 0;
        protected override async calculateStartIndex(): Promise<number> {
          if (this.asked++ === 0) return new Promise<number>(() => {});
          return 451;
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

import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { ScrollBaseService } from './scroll-base.service';
import { IDatasource } from 'ngx-ui-scroll';
import { Subject } from 'rxjs';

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
      adapter = {
        init: running,
        init$,
        reload: vi.fn().mockResolvedValue(undefined),
        reset: vi.fn().mockResolvedValue(undefined),
      };
      list.datasource = { adapter } as unknown as IDatasource;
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
      expect(lastStart()).toBe(451);
      expect(ready).toBe(true);
      expect(init$.observed).toBe(false);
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

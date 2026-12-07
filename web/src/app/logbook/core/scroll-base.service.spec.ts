import { TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';

import { ScrollBaseService } from './scroll-base.service';
import { IDatasource } from 'ngx-ui-scroll';
import { Subject } from 'rxjs';

/** A list whose place to start at is found out while it is set up, as a logbook's is. */
class StartsAt extends ScrollBaseService {
  constructor(private readonly start: number) {
    super();
  }

  override async setupStart() {
    this.startIndex = this.start;
  }

  override getDataBuffer() {
    return Promise.resolve([]) as never;
  }
}

/** A list whose place to start at comes late, and which notes every page it fetches. */
class StartsLater extends ScrollBaseService {
  readonly fetched: number[] = [];
  /** Lets the place to start at be known. */
  know: () => void = () => {};
  private readonly known = new Promise<void>((resolve) => (this.know = resolve));

  constructor(private readonly start: number) {
    super();
  }

  override async setupStart() {
    await this.known;
    this.startIndex = this.start;
  }

  override getDataBuffer(index: number) {
    this.fetched.push(index);
    return Promise.resolve([{ id: `entry ${index}` }]) as never;
  }
}

/** The list's own way of asking for a page. */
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
    let init$: Subject<boolean>;
    let adapter: {
      init: boolean;
      init$: Subject<boolean>;
      reload: jasmine.Spy;
      reset: jasmine.Spy;
    };

    /** The list as it is while the page still draws it: there, but deaf to resets and reloads. */
    const listOn = (list: ScrollBaseService, running = false) => {
      init$ = new Subject();
      adapter = {
        init: running,
        init$,
        reload: jasmine.createSpy('reload').and.resolveTo(),
        reset: jasmine.createSpy('reset').and.resolveTo(),
      };
      list.datasource = { adapter } as unknown as IDatasource;
    };
    const lastStart = () => adapter.reset.calls.mostRecent().args[0].settings.startIndex;

    it('is handed over once the list runs, when it was found out before that', fakeAsync(() => {
      const list = new StartsAt(451);
      listOn(list);
      let ready = false;
      void list.initialize(null).then(() => (ready = true));
      flushMicrotasks();
      // the first set-up assumed the start of the logbook; the list has not heard of the newest yet
      expect(adapter.reset.calls.count()).toBe(1);
      expect(lastStart()).toBe(0);
      expect(ready).toBeFalse();

      init$.next(false);
      flushMicrotasks();
      expect(adapter.reset.calls.count()).toBe(1);

      init$.next(true);
      flushMicrotasks();
      expect(adapter.reset.calls.count()).toBe(2);
      expect(lastStart()).toBe(451);
      expect(adapter.reload.calls.count()).toBe(2);
      expect(ready).toBeTrue();
      expect(init$.observed).toBeFalse();
    }));

    it('is not waited with when it is the one that was assumed', fakeAsync(() => {
      const list = new StartsAt(0);
      listOn(list);
      let ready = false;
      void list.initialize(null).then(() => (ready = true));
      flushMicrotasks();
      expect(adapter.reset.calls.count()).toBe(2);
      expect(ready).toBeTrue();
      expect(init$.observed).toBeFalse();
    }));

    it('is handed to a list that already runs right away', fakeAsync(() => {
      const list = new StartsAt(451);
      listOn(list, true);
      let ready = false;
      void list.initialize(null).then(() => (ready = true));
      flushMicrotasks();
      expect(lastStart()).toBe(451);
      expect(ready).toBeTrue();
      expect(init$.observed).toBeFalse();
    }));

    it('is not kept back for good by a list that never starts', fakeAsync(() => {
      const list = new StartsAt(451);
      listOn(list);
      let ready = false;
      void list.initialize(null).then(() => (ready = true));
      tick(1999);
      expect(ready).toBeFalse();
      tick(1);
      expect(lastStart()).toBe(451);
      expect(ready).toBeTrue();
      expect(init$.observed).toBeFalse();
    }));

    /** A list that runs: it takes the settings it is reset with, as the library does. */
    const runningListOn = (list: ScrollBaseService) => {
      listOn(list, true);
      adapter.reset.and.callFake(async (to: IDatasource) => {
        Object.assign(list.datasource, { get: to.get, settings: to.settings });
      });
    };

    it('is known before a list that runs already fetches a page', fakeAsync(() => {
      const list = new StartsLater(451);
      runningListOn(list);
      void list.initialize(null);
      flushMicrotasks();
      // the list runs and asks for its first page, from the start it was drawn with
      let first: unknown[] | undefined;
      void page(list, 0).then((items) => (first = items));
      flushMicrotasks();
      expect(list.fetched).toEqual([]);
      expect(first).toBeUndefined();

      list.know();
      flushMicrotasks();
      // the list was set up for the newest entry: the page from the start is not fetched
      expect(first).toEqual([]);
      expect(list.fetched).toEqual([]);
      // the page it asks for with its new settings is
      void page(list, 451);
      flushMicrotasks();
      expect(list.fetched).toEqual([451]);
    }));

    it('does not cost a list that starts later its first page', fakeAsync(() => {
      const list = new StartsLater(0);
      void list.initialize(null);
      flushMicrotasks();
      void page(list, 0);
      flushMicrotasks();
      expect(list.fetched).toEqual([]);

      list.know();
      flushMicrotasks();
      // the list has not started and never heard of other settings: the page is its first
      expect(list.fetched).toEqual([0]);
    }));

    it('does not keep pages back when it cannot be found out', fakeAsync(() => {
      class Fails extends StartsLater {
        override async setupStart() {
          throw new Error('no count');
        }
      }
      const list = new Fails(0);
      let failed = false;
      void list.initialize(null).catch(() => (failed = true));
      flushMicrotasks();
      expect(failed).toBeTrue();
      void page(list, 0);
      flushMicrotasks();
      expect(list.fetched).toEqual([0]);
    }));

    it('is not kept back by a list that went away before it started', fakeAsync(() => {
      const list = new StartsAt(451);
      listOn(list);
      let ready = false;
      void list.initialize(null).then(() => (ready = true));
      flushMicrotasks();
      init$.complete();
      flushMicrotasks();
      expect(ready).toBeTrue();
    }));
  });
});

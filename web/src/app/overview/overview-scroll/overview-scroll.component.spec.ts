import { from, of } from 'rxjs';
import { ResizedStubDirective } from 'src/testing/resized-stub.directive';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LogbookDataService } from 'src/app/core/remote-data.service';
import { UserPreferencesService } from 'src/app/core/user-preferences.service';
import { Logbooks } from 'src/app/core/model/logbooks';
import { OverviewScrollComponent } from './overview-scroll.component';
import { ResizedDirective, ResizedEvent } from 'src/app/core/directives/resized.directive';
import { Component, Input } from '@angular/core';
import { LogbookWidgetComponent } from '../logbook-cover/logbook-cover.component';
import { ScrollingModule } from '@angular/cdk/scrolling';

@Component({ selector: 'app-logbook-cover', template: '{{logbook.id}}' })
class CoverStub {
  @Input() logbook: Logbooks;
}

class UserPreferencesMock {
  userInfo = { roles: ['roles'] };
}

describe('OverviewScrollComponent', () => {
  let component: OverviewScrollComponent;
  let fixture: ComponentFixture<OverviewScrollComponent>;
  const logbookDataSpy = {
    getCount$: vi.fn(() => of({ count: 0 })),
    getDataBuffer$: ({ index, count }: { index: number; count: number }) =>
      from(Promise.resolve(logbookDataSpy.getDataBuffer(index, count))),
    getDataBuffer: vi.fn().mockName('LogbookDataService.getDataBuffer'),
    deleteLogbook: vi
      .fn()
      .mockName('LogbookDataService.deleteLogbook')
      .mockResolvedValue(undefined),
  };
  logbookDataSpy.getDataBuffer.mockReturnValue([{ abc: 1 }, { def: 2 }, { ghi: 3 }, { jkl: 4 }]);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        { provide: LogbookDataService, useValue: logbookDataSpy },
        { provide: UserPreferencesService, useClass: UserPreferencesMock },
      ],
      imports: [ScrollingModule, OverviewScrollComponent],
    })
      .overrideComponent(OverviewScrollComponent, {
        remove: { imports: [ResizedDirective, LogbookWidgetComponent] },
        add: { imports: [ResizedStubDirective, CoverStub] },
      })
      .compileComponents();
  });

  beforeEach(async () => {
    logbookDataSpy.getDataBuffer.mockReturnValue([{ abc: 1 }, { def: 2 }, { ghi: 3 }, { jkl: 4 }]);
    fixture = TestBed.createComponent(OverviewScrollComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    component.config = { general: {}, filter: {}, view: {} };
    component.logbooks.set([]);
    component['groupSize'] = 3;
    component['pageSize'] = 20;
    component['endOfData'] = false;
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('requests the current search when switching back to cards', async () => {
    const request = vi.spyOn(logbookDataSpy, 'getDataBuffer$');
    const cards = TestBed.createComponent(OverviewScrollComponent);
    cards.componentRef.setInput('initialSearch', 'active');
    cards.detectChanges();
    await cards.whenStable();
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ search: 'active' }));
  });

  it('should test itemsCount', () => {
    expect(component.itemSize).toEqual(176);
  });

  it('should test setPageSize', () => {
    component['setPageSize'](2);
    expect(component['pageSize']).toEqual(21);
    component['setPageSize'](3);
    expect(component['pageSize']).toEqual(21);
  });

  it('should test setGroupSize', () => {
    component['groupSize'] = 3;
    component['setGroupSize']({ width: 332 * 2.6, height: 432 * 6 });
    expect(component['groupSize']).toEqual(2);
    expect(component['pageSize']).toEqual(20);
  });

  it('should test elementSize', () => {
    fixture.detectChanges();
    expect(
      component['elementSize']({
        nativeElement: { getBoundingClientRect: () => ({ width: 10, height: 20 }) },
      }),
    ).toEqual({ width: 10, height: 20 });
  });

  it('should test splitIntoGroups', () => {
    const groups = component['splitIntoGroups']([0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as Logbooks[]);
    expect(groups).toEqual([[0, 1, 2], [3, 4, 5], [6, 7, 8], [9]]);
  });

  it('should test regroupLogbooks', () => {
    component.logbooks.set([[0, 1, 2], [3, 4, 5], [6, 7, 8], [9]] as Logbooks[][]);
    component['groupSize'] = 4;
    expect(component['regroupLogbooks']()).toEqual([
      [0, 1, 2, 3],
      [4, 5, 6, 7],
      [8, 9],
    ]);
  });

  const page = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: `${from + i}` })) as Logbooks[];
  const shown = () =>
    component
      .logbooks()
      .flat()
      .map((logbook) => logbook.id);
  const ids = (count: number) => page(0, count).map((logbook) => logbook.id);

  describe('loading', () => {
    let answers: ((logbooks: Logbooks[]) => void)[];
    const requests = () => logbookDataSpy.getDataBuffer.mock.calls.map((a) => a.slice(0, 2));

    beforeEach(() => {
      answers = [];
      component.logbooks.set([]);
      vi.spyOn(component.viewPort, 'scrollToOffset').mockReturnValue(undefined);
      logbookDataSpy.getDataBuffer.mockClear();
      logbookDataSpy.getDataBuffer.mockImplementation(
        () => new Promise((resolve) => answers.push(resolve)),
      );
    });

    afterEach(() => logbookDataSpy.getDataBuffer.mockReturnValue([]));

    const load = async (logbooks: Logbooks[], start: () => Promise<void>) => {
      const loading = start();
      answers.shift()(logbooks);
      await loading;
    };

    it('reads the list page by page until a page is not full', async () => {
      await load(page(0, 20), () => component.reloadLogbooks());
      await load(page(20, 5), () => component.onScroll(component.logbooks().length));
      await component.onScroll(component.logbooks().length);
      expect(requests()).toEqual([
        [0, 20],
        [20, 20],
      ]);
      expect(shown()).toEqual(ids(25));
      expect(component.isLoaded).toBe(true);
    });

    it('asks for a page once, however often the end of the list is reached meanwhile', async () => {
      await load(page(0, 20), () => component.reloadLogbooks());
      const loading = component.onScroll(component.logbooks().length);
      await component.onScroll(component.logbooks().length);
      answers.shift()(page(20, 20));
      await loading;
      expect(requests().length).toBe(2);
      expect(shown()).toEqual(ids(40));
    });

    it('leaves no logbook out when the number of columns changes between two pages', async () => {
      await load(page(0, 20), () => component.reloadLogbooks());
      component.onResized({ newRect: { width: 2000, height: 900 } } as ResizedEvent);
      const size = component['pageSize'];
      expect(size).not.toBe(20);
      await load(page(20, size), () => component.onScroll(component.logbooks().length));
      expect(requests()).toEqual([
        [0, 20],
        [20, size],
      ]);
      expect(shown()).toEqual(ids(20 + size));
      expect(component.logbooks()[0].length).toBe(component['groupSize']);
    });

    it('drops a page of the list that a search has replaced', async () => {
      await load(page(0, 20), () => component.reloadLogbooks());
      const late = component.onScroll(component.logbooks().length);
      const search = component.reloadLogbooks(true, 'abc');
      const [answerLate, answerSearch] = answers;
      answerSearch(page(100, 2));
      await search;
      answerLate(page(20, 20));
      await late;
      expect(shown()).toEqual(['100', '101']);
    });

    it('shows a logbook that comes with two pages once', async () => {
      await load(page(0, 20), () => component.reloadLogbooks());
      await load(page(19, 20), () => component.onScroll(component.logbooks().length));
      expect(shown()).toEqual(ids(39));
    });

    it('distinguishes a failed first page from an empty result', async () => {
      fixture.autoDetectChanges();
      logbookDataSpy.getDataBuffer.mockRejectedValueOnce(new Error('offline'));
      await component.reloadLogbooks();
      await fixture.whenStable();
      expect(component.isEmpty).toBe(false);
      expect(component.failed()).toBe(true);
    });

    it('can load again after a request that failed', async () => {
      await load(page(0, 20), () => component.reloadLogbooks());
      logbookDataSpy.getDataBuffer.mockRejectedValue(new Error('offline'));
      await component.onScroll(component.logbooks().length);
      expect(component.failed()).toBe(true);
      expect(component.isLoaded).toBe(true);
      logbookDataSpy.getDataBuffer.mockResolvedValue(page(0, 3));
      fixture.detectChanges();
      await component.reloadLogbooks();
      await fixture.whenStable();
      expect(requests().at(-1)[0]).toBe(0);
      expect(shown()).toEqual(ids(3));
      expect(component.failed()).toBe(false);
    });

    it('fills the place of a deleted logbook', async () => {
      await load(page(0, 20), () => component.reloadLogbooks());
      const deleting = component.deleteLogbook('3');
      await new Promise((resolve) => setTimeout(resolve));
      answers.shift()(page(20, 1));
      await deleting;
      expect(requests()[1]).toEqual([19, 1]);
      expect(shown()).toEqual(ids(21).filter((id) => id !== '3'));
    });
  });

  describe('with logbooks deleted while a page is on its way', () => {
    let server: Logbooks[];
    let waiting: { skip: number; count: number; resolve: (l: Logbooks[]) => void }[];
    const answer = () =>
      waiting
        .splice(0)
        .forEach(({ skip, count, resolve }) => resolve(server.slice(skip, skip + count)));
    const settle = async () => {
      for (let i = 0; i < 20; i++) {
        answer();
        await new Promise((resolve) => setTimeout(resolve));
      }
    };

    beforeEach(() => {
      server = page(0, 45);
      waiting = [];
      component.logbooks.set([]);
      vi.spyOn(component.viewPort, 'scrollToOffset').mockReturnValue(undefined);
      logbookDataSpy.getDataBuffer.mockImplementation(
        (skip: number, count: number) =>
          new Promise((resolve) => waiting.push({ skip, count, resolve })),
      );
      logbookDataSpy.deleteLogbook.mockImplementation(async (id: string) => {
        server = server.filter((logbook) => logbook.id !== id);
      });
    });

    afterEach(() => {
      logbookDataSpy.getDataBuffer.mockReturnValue([]);
      logbookDataSpy.deleteLogbook.mockReset().mockResolvedValue(undefined);
    });

    it('waits for a second deletion that starts while paging waits for the first', async () => {
      const first = component.reloadLogbooks();
      await settle();
      await first;
      const commits: (() => void)[] = [];
      logbookDataSpy.deleteLogbook.mockImplementation(
        (id: string) =>
          new Promise<void>((resolve) =>
            commits.push(() => {
              server = server.filter((row) => row.id !== id);
              resolve();
            }),
          ),
      );

      const deleting = component.deleteLogbook('3');
      const firstRemoval = component['deleting'];
      const nextPage = component.onScroll(component.logbooks().length);
      const another = component.deleteLogbook('5');
      commits[0]();
      await firstRemoval;
      expect(waiting).toHaveLength(0);
      commits[1]();
      await settle();
      await Promise.all([deleting, another, nextPage]);
      expect(shown().length).toBeGreaterThan(20);
      expect(shown()).toEqual(server.slice(0, shown().length).map((row) => row.id));
    });

    it('leaves no logbook out', async () => {
      const first = component.reloadLogbooks();
      await settle();
      await first;
      const scrolled = component.onScroll(component.logbooks().length);
      await component.deleteLogbook('3');
      await settle();
      await scrolled;
      expect(shown()).toEqual(server.slice(0, shown().length).map((logbook) => logbook.id));
      expect(shown().length).toBeGreaterThanOrEqual(39);
    });

    it('leaves no logbook out when the next page is asked for while a deletion is on its way', async () => {
      const first = component.reloadLogbooks();
      await settle();
      await first;
      let commit!: () => void;
      logbookDataSpy.deleteLogbook.mockImplementation(
        (id: string) =>
          new Promise<void>(
            (resolve) =>
              (commit = () => {
                server = server.filter((logbook) => logbook.id !== id);
                resolve();
              }),
          ),
      );
      const deleting = component.deleteLogbook('3');
      const scrolled = component.onScroll(component.logbooks().length);
      await Promise.resolve();
      commit();
      await settle();
      await deleting;
      await scrolled;
      expect(shown()).toEqual(server.slice(0, shown().length).map((logbook) => logbook.id));
      expect(shown().length).toBeGreaterThanOrEqual(39);
    });

    it('asks for no page before the start when a logbook of the previous search is deleted', async () => {
      const first = component.reloadLogbooks();
      await settle();
      await first;
      const searching = component.reloadLogbooks(true, 'abc');
      await component.deleteLogbook('3');
      await settle();
      await searching;
      const skips = logbookDataSpy.getDataBuffer.mock.calls.map(([skip]) => skip);
      expect(Math.min(...skips)).toBe(0);
      expect(shown()).toEqual(server.slice(0, 20).map((logbook) => logbook.id));
    });
  });

  [
    { old: 4, calls: 1 },
    { old: 3, calls: 0 },
  ].forEach((t) => {
    it(`regroups when the columns change from ${t.old} to 3`, () => {
      component['groupSize'] = t.old;
      vi.spyOn<any, any>(component, 'setGroupSize')
        .mockReturnValue(undefined)
        .mockImplementation(() => (component['groupSize'] = 3));
      const before = [[{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]];
      const regrouped = [[{ id: 'a' }, { id: 'b' }, { id: 'c' }], [{ id: 'd' }]];
      component.logbooks.set(before);
      const regroup = vi.spyOn<any, any>(component, 'regroupLogbooks').mockReturnValue(regrouped);
      component['compareAndRefreshSizes']({ width: 10, height: 20 });
      expect(regroup).toHaveBeenCalledTimes(t.calls);
      expect(component.logbooks()).toBe(t.calls ? regrouped : before);
    });
  });

  it('should test onResized', () => {
    const compareAndRefreshSizesSpy = vi
      .spyOn<any, any>(component, 'compareAndRefreshSizes')
      .mockReturnValue(undefined)
      .mockReturnValue(undefined);
    component.onResized({ newRect: { width: 1, height: 2 } } as ResizedEvent);
    expect(compareAndRefreshSizesSpy).toHaveBeenCalledExactlyOnceWith({ width: 1, height: 2 });
  });

  it('should test trackByGroupId', () => {
    const _id = component.trackByGroupId(1, [{ id: '123' }, { id: '456' }, { id: '789' }]);
    expect(_id).toEqual('123456789');
  });

  it('should test afterNextRender', async () => {
    fixture.destroy();
    fixture = TestBed.createComponent(OverviewScrollComponent);
    component = fixture.componentInstance;
    const compareAndRefreshSizes = vi
      .spyOn(component as any, 'compareAndRefreshSizes')
      .mockResolvedValue(undefined);
    expect(component['updateSizes']).toBe(true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component['updateSizes']).toBe(false);
    expect(compareAndRefreshSizes).toHaveBeenCalledOnce();
  });

  [true, false, 'abc'].forEach((t, i) => {
    it(`should test reloadLogbooks ${i}`, async () => {
      vi.spyOn<any, any>(component, 'startOver')
        .mockReturnValue(undefined)
        .mockReturnValue(undefined);
      const scrollToOffset = vi
        .spyOn(component.viewPort, 'scrollToOffset')
        .mockReturnValue(undefined);
      component['search'] = 'before';
      await component.reloadLogbooks(t && true, typeof t === 'string' ? t : undefined);
      expect(component['search']).toBe(typeof t === 'string' ? t : 'before');
      expect(scrollToOffset).toHaveBeenCalledTimes(1);
    });
  });

  it('continues across an empty range of nested matches', async () => {
    vi.spyOn(component.viewPort, 'scrollToOffset').mockReturnValue(undefined);
    logbookDataSpy.getCount$.mockReturnValueOnce(of({ count: 21 }));
    logbookDataSpy.getDataBuffer
      .mockClear()
      .mockReturnValueOnce([])
      .mockReturnValueOnce([{ id: 'last' }]);
    await component.reloadLogbooks(true, 'beam');
    expect(logbookDataSpy.getDataBuffer.mock.calls.map(([skip]) => skip)).toEqual([0, 20]);
    expect(component.logbooks().flat()).toEqual([{ id: 'last' }]);
  });

  it('keeps paging across empty results when resizing adds a row during a request', async () => {
    vi.spyOn(component.viewPort, 'scrollToOffset').mockReturnValue(undefined);
    logbookDataSpy.getCount$.mockReturnValue(of({ count: 60 }));
    logbookDataSpy.getDataBuffer
      .mockClear()
      .mockReturnValueOnce([{ id: '1' }, { id: '2' }, { id: '3' }])
      .mockReturnValueOnce([])
      .mockReturnValueOnce([{ id: '4' }]);
    await component.reloadLogbooks(true, 'beam');
    expect(component.logbooks()).toHaveLength(1);
    const pending = component.onScroll(1);
    component.onResized({ newRect: { width: 660, height: 420 } } as ResizedEvent);
    expect(component.logbooks()).toHaveLength(2);
    await pending;
    expect(logbookDataSpy.getDataBuffer.mock.calls.map(([skip]) => skip)).toEqual([0, 20, 40]);
    expect(
      component
        .logbooks()
        .flat()
        .map((book) => book.id),
    ).toEqual(['1', '2', '3', '4']);
  });

  it('keeps paging when a wider layout and new matches leave the rendered range unchanged', async () => {
    vi.spyOn(component.viewPort, 'scrollToOffset').mockReturnValue(undefined);
    component['groupSize'] = 2;
    logbookDataSpy.getCount$.mockReturnValue(of({ count: 60 }));
    logbookDataSpy.getDataBuffer
      .mockClear()
      .mockReturnValueOnce([{ id: '1' }, { id: '2' }, { id: '3' }])
      .mockReturnValueOnce([{ id: '4' }])
      .mockReturnValueOnce([{ id: '5' }]);
    await component.reloadLogbooks(true, 'beam');
    expect(component.logbooks()).toHaveLength(2);
    const pending = component.onScroll(2);
    component.onResized({ newRect: { width: 960, height: 420 } } as ResizedEvent);
    expect(component.logbooks()).toHaveLength(1);
    await pending;
    expect(logbookDataSpy.getDataBuffer.mock.calls.map(([skip]) => skip)).toEqual([0, 20, 40]);
    expect(component.logbooks().flat().at(-1)?.id).toBe('5');
  });

  it('keeps paging when a sparse match only fills the current row', async () => {
    vi.spyOn(component.viewPort, 'scrollToOffset').mockReturnValue(undefined);
    logbookDataSpy.getCount$.mockReturnValue(of({ count: 60 }));
    logbookDataSpy.getDataBuffer
      .mockClear()
      .mockReturnValueOnce([{ id: 'first' }])
      .mockReturnValueOnce([{ id: 'middle' }])
      .mockReturnValueOnce([{ id: 'last' }]);
    await component.reloadLogbooks(true, 'beam');
    await component.onScroll(1);
    expect(logbookDataSpy.getDataBuffer.mock.calls.map(([skip]) => skip)).toEqual([0, 20, 40]);
    expect(
      component
        .logbooks()
        .flat()
        .map((book) => book.id),
    ).toEqual(['first', 'middle', 'last']);
    logbookDataSpy.getCount$.mockReturnValue(of({ count: 0 }));
  });

  it('should test afterLogbookEdit', async () => {
    component.logbooks.set([
      [{ id: '1' }, { id: '2' }, { id: '3' }],
      [{ id: '4', updateACL: ['owner'] }, { id: '5' }, { id: '6' }],
    ]);
    component.afterLogbookEdit({ id: '4', name: '9' } as unknown as Logbooks);
    expect(component.logbooks()).toEqual([
      [{ id: '1' }, { id: '2' }, { id: '3' }],
      [{ id: '4', name: '9', updateACL: ['owner'] }, { id: '5' }, { id: '6' }],
    ]);
  });
});

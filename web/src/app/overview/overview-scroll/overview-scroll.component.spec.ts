import { ComponentFixture, fakeAsync, flush, TestBed, waitForAsync } from '@angular/core/testing';
import { LogbookDataService } from 'src/app/core/remote-data.service';
import { UserPreferencesService } from 'src/app/core/user-preferences.service';
import { Logbooks } from 'src/app/core/model/logbooks';
import { OverviewScrollComponent } from './overview-scroll.component';
import { ResizedEvent } from 'src/app/core/directives/resized.directive';
import { ElementRef, QueryList } from '@angular/core';
import { ScrollingModule } from '@angular/cdk/scrolling';

class UserPreferencesMock {
  userInfo = { roles: ['roles'] };
}

describe('OverviewScrollComponent', () => {
  let component: OverviewScrollComponent;
  let fixture: ComponentFixture<OverviewScrollComponent>;
  const logbookDataSpy = jasmine.createSpyObj('LogbookDataService', [
    'getDataBuffer',
    'deleteLogbook',
  ]);
  logbookDataSpy.getDataBuffer.and.returnValue([{ abc: 1 }, { def: 2 }, { ghi: 3 }, { jkl: 4 }]);

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: LogbookDataService, useValue: logbookDataSpy },
        { provide: UserPreferencesService, useClass: UserPreferencesMock },
      ],
      imports: [ScrollingModule, OverviewScrollComponent],
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(OverviewScrollComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    component.config = { general: {}, filter: {}, view: {} };
    component['groupSize'] = 3;
    component['pageSize'] = 20;
    component['endOfData'] = false;
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should test itemsCount', () => {
    expect(component.itemSize).toEqual(400);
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
    component.logbooks = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [9]] as Logbooks[][];
    component['groupSize'] = 4;
    expect(component['regroupLogbooks']()).toEqual([
      [0, 1, 2, 3],
      [4, 5, 6, 7],
      [8, 9],
    ]);
  });

  const page = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: `${from + i}` })) as Logbooks[];
  const shown = () => component.logbooks.flat().map((logbook) => logbook.id);
  const ids = (count: number) => page(0, count).map((logbook) => logbook.id);

  describe('loading', () => {
    /** Answers the requests for pages one by one, when told to. */
    let answers: ((logbooks: Logbooks[]) => void)[];
    const requests = () => logbookDataSpy.getDataBuffer.calls.allArgs().map((a) => a.slice(0, 2));

    beforeEach(() => {
      answers = [];
      component.logbooks = [];
      // the list is what is tested here, not its cards
      spyOn(component['changeRef'], 'detectChanges');
      logbookDataSpy.getDataBuffer.calls.reset();
      logbookDataSpy.getDataBuffer.and.callFake(
        () => new Promise((resolve) => answers.push(resolve)),
      );
    });

    afterEach(() => logbookDataSpy.getDataBuffer.and.returnValue([]));

    const load = async (logbooks: Logbooks[], start: () => Promise<void>) => {
      const loading = start();
      answers.shift()(logbooks);
      await loading;
    };

    it('reads the list page by page until a page is not full', async () => {
      await load(page(0, 20), () => component.reloadLogbooks());
      await load(page(20, 5), () => component.onScroll(component.logbooks.length));
      await component.onScroll(component.logbooks.length);
      expect(requests()).toEqual([
        [0, 20],
        [20, 20],
      ]);
      expect(shown()).toEqual(ids(25));
      expect(component.isLoaded).toBeTrue();
    });

    it('asks for a page once, however often the end of the list is reached meanwhile', async () => {
      await load(page(0, 20), () => component.reloadLogbooks());
      const loading = component.onScroll(component.logbooks.length);
      await component.onScroll(component.logbooks.length);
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
      await load(page(20, size), () => component.onScroll(component.logbooks.length));
      expect(requests()).toEqual([
        [0, 20],
        [20, size],
      ]);
      expect(shown()).toEqual(ids(20 + size));
      expect(component.logbooks[0].length).toBe(component['groupSize']);
    });

    it('drops a page of the list that a search has replaced', async () => {
      await load(page(0, 20), () => component.reloadLogbooks());
      const late = component.onScroll(component.logbooks.length);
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
      await load(page(19, 20), () => component.onScroll(component.logbooks.length));
      expect(shown()).toEqual(ids(39));
    });

    it('can load again after a request that failed', async () => {
      await load(page(0, 20), () => component.reloadLogbooks());
      logbookDataSpy.getDataBuffer.and.rejectWith(new Error('offline'));
      await expectAsync(component.onScroll(component.logbooks.length)).toBeRejected();
      expect(component.isLoaded).toBeTrue();
      logbookDataSpy.getDataBuffer.and.resolveTo(page(20, 3));
      await component.onScroll(component.logbooks.length);
      expect(shown()).toEqual(ids(23));
    });

    it('fills the place of a deleted logbook', async () => {
      await load(page(0, 20), () => component.reloadLogbooks());
      const deleting = component.deleteLogbook('3');
      await Promise.resolve();
      answers.shift()(page(20, 1));
      await deleting;
      expect(requests()[1]).toEqual([19, 1]);
      expect(shown()).toEqual(ids(21).filter((id) => id !== '3'));
    });
  });

  [
    { old: 4, calls: 1 },
    { old: 3, calls: 0 },
  ].forEach((t) => {
    it(`regroups when the columns change from ${t.old} to 3`, () => {
      component['groupSize'] = t.old;
      spyOn<any>(component, 'setGroupSize').and.callFake(() => (component['groupSize'] = 3));
      const regroup = spyOn<any>(component, 'regroupLogbooks').and.returnValue([]);
      component['compareAndRefreshSizes']({ width: 10, height: 20 });
      expect(regroup).toHaveBeenCalledTimes(t.calls);
    });
  });

  it('should test onResized', () => {
    const compareAndRefreshSizesSpy = spyOn<any>(component, 'compareAndRefreshSizes');
    component.onResized({ newRect: { width: 1, height: 2 } } as ResizedEvent);
    expect(compareAndRefreshSizesSpy).toHaveBeenCalledOnceWith({ width: 1, height: 2 });
  });

  it('should test trackByGroupId', () => {
    const _id = component.trackByGroupId(1, [{ id: '123' }, { id: '456' }, { id: '789' }]);
    expect(_id).toEqual('123456789');
  });

  it('should test afterNextRender', waitForAsync(async () => {
    spyOn<any>(component, 'elementSize');
    const compareAndRefreshSizesSpy = spyOn<any>(component, 'compareAndRefreshSizes');
    component.logbookWidgetComponent = [1, 2, 3] as unknown as QueryList<ElementRef>;
    expect(component.logbookWidgetComponent.length).toEqual(3);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component['updateSizes']).toEqual(false);
    expect(compareAndRefreshSizesSpy).toHaveBeenCalledTimes(1);
  }));

  [true, false, 'abc'].forEach((t, i) => {
    it(`should test reloadLogbooks ${i}`, fakeAsync(async () => {
      spyOn<any>(component, 'startOver');
      const scrollToOffset = spyOn(component.viewPort, 'scrollToOffset');
      await component.reloadLogbooks(t && true);
      if (typeof t === 'string') component['dataService'].searchString === 'abc';
      expect(scrollToOffset).toHaveBeenCalledTimes(1);
    }));
  });

  it('should test afterLogbookEdit', async () => {
    component.logbooks = [
      [{ id: '1' }, { id: '2' }, { id: '3' }],
      [{ id: '4' }, { id: '5' }, { id: '6' }],
    ];
    component.afterLogbookEdit({ id: '4', name: '9' } as unknown as Logbooks);
    expect(component.logbooks).toEqual([
      [{ id: '1' }, { id: '2' }, { id: '3' }],
      [{ id: '4', name: '9' }, { id: '5' }, { id: '6' }],
    ]);
  });
});

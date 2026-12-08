import { ResizedStubDirective } from 'src/testing/resized-stub.directive';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LogbookDataService } from 'src/app/core/remote-data.service';
import { UserPreferencesService } from 'src/app/core/user-preferences.service';
import { Logbooks } from 'src/app/core/model/logbooks';
import { OverviewScrollComponent } from './overview-scroll.component';
import { ResizedDirective, ResizedEvent } from 'src/app/core/directives/resized.directive';
import { ElementRef, QueryList } from '@angular/core';
import { ScrollingModule } from '@angular/cdk/scrolling';

class UserPreferencesMock {
  userInfo = { roles: ['roles'] };
}

describe('OverviewScrollComponent', () => {
  let component: OverviewScrollComponent;
  let fixture: ComponentFixture<OverviewScrollComponent>;
  const logbookDataSpy = {
    getDataBuffer: vi.fn().mockName('LogbookDataService.getDataBuffer'),
    deleteLogbook: vi.fn().mockName('LogbookDataService.deleteLogbook'),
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
        remove: { imports: [ResizedDirective] },
        add: { imports: [ResizedStubDirective] },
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
    component.logbooks = [];
    component['currentPage'] = 0;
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

  it('should test getLogbooks', async () => {
    logbookDataSpy.getDataBuffer.mockClear();
    await component['getLogbooks']();
    expect(logbookDataSpy.getDataBuffer).toHaveBeenCalledTimes(1);
    expect(logbookDataSpy.getDataBuffer).toHaveBeenCalledWith(0, 20, {
      general: {},
      filter: {},
      view: {},
    });
  });

  it('should test getAndGroupLogbooks', async () => {
    logbookDataSpy.getDataBuffer.mockReturnValue([{ abc: 1 }, { def: 2 }, { ghi: 3 }, { jkl: 4 }]);
    const logbooks = await component['getAndGroupLogbooks']();
    expect(component['currentPage']).toEqual(1);
    expect(logbooks).toEqual([[{ abc: 1 }, { def: 2 }, { ghi: 3 }], [{ jkl: 4 }]]);
    expect(component['endOfData']).toEqual(true);
    expect(component.isLoaded).toEqual(true);
  });

  [
    { sizes: [3, 19], spy: 'reshapeOnResize' },
    { sizes: [7, 20], spy: 'reshapeOnResize' },
    { sizes: [5, 21], spy: 'regroupLogbooks' },
  ].forEach((t, i) => {
    it(`should test refreshLogbooks ${i}`, async () => {
      const spy = vi.spyOn<any, any>(component, t.spy).mockReturnValue(undefined);
      await component['refreshLogbooks'](t.sizes[0], t.sizes[1]);
      expect(spy).toHaveBeenCalledTimes(1);
    });
  });

  it('should test compareAndRefreshSizes', async () => {
    const setGroupSizeSpy = vi
      .spyOn<any, any>(component, 'setGroupSize')
      .mockReturnValue(undefined);
    const refreshLogbooksSpy = vi
      .spyOn<any, any>(component, 'refreshLogbooks')
      .mockReturnValue(undefined);
    await component['compareAndRefreshSizes']({ width: 10, height: 20 });
    expect(setGroupSizeSpy).toHaveBeenCalledTimes(1);
    expect(refreshLogbooksSpy).toHaveBeenCalledTimes(1);
  });

  it('should test onScroll', async () => {
    const getLogbooksSpy = vi.spyOn<any, any>(component, 'getLogbooks').mockResolvedValue([]);
    await component.onScroll(0);
    await component.onScroll(1);
    expect(getLogbooksSpy).toHaveBeenCalledTimes(1);
  });

  it('should test onResized', async () => {
    const compareAndRefreshSizesSpy = vi
      .spyOn<any, any>(component, 'compareAndRefreshSizes')
      .mockReturnValue(undefined);
    await component.onResized({ newRect: { width: 1, height: 2 } } as ResizedEvent);
    expect(compareAndRefreshSizesSpy).toHaveBeenCalledTimes(1);
    expect(compareAndRefreshSizesSpy).toHaveBeenCalledWith({ width: 1, height: 2 });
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

  [
    {
      pageSize: 18,
      spyCalls: 1,
      logbooks: [
        [1, 2, 3],
        [4, 5, 6],
        [7, 8, 9],
      ],
    },
    {
      pageSize: 22,
      logbooks: [
        [1, 2, 3],
        [4, 5],
      ],
    },
    { endOfData: true, logbooks: [[1, 2, 3], [4, 5, 6], [7]] },
  ].forEach((t, i) => {
    it(`should test reshapeOnResize ${i}`, async () => {
      const getLogbooksSpy = vi.spyOn<any, any>(component, 'getLogbooks').mockResolvedValue([8, 9]);
      component.logbooks = [[1, 2, 3], [4, 5, 6], [7]] as Logbooks[][];
      await component['reshapeOnResize'](t.pageSize);
      expect(getLogbooksSpy).toHaveBeenCalledTimes(t.spyCalls ?? 0);
      if (t.spyCalls) {
        expect(getLogbooksSpy).toHaveBeenCalledTimes(1);
        expect(getLogbooksSpy).toHaveBeenCalledWith(t.pageSize, 2);
      }
      expect(component.logbooks).toEqual(t.logbooks as Logbooks[][]);
    });
  });

  [true, false, 'abc'].forEach((t, i) => {
    it(`should test reloadLogbooks ${i}`, async () => {
      vi.spyOn<any, any>(component, 'getAndGroupLogbooks').mockReturnValue(undefined);
      const scrollToOffset = vi
        .spyOn(component.viewPort, 'scrollToOffset')
        .mockReturnValue(undefined);
      await component.reloadLogbooks(t && true);
      if (typeof t === 'string') component['dataService'].searchString === 'abc';
      expect(scrollToOffset).toHaveBeenCalledTimes(1);
    });
  });

  it('should test deleteLogbook', async () => {
    const reshapeOnResizeSpy = vi.spyOn<any, any>(component, 'reshapeOnResize');
    vi.spyOn<any, any>(component, 'getLogbooks').mockReturnValue([{ id: '5' }]);
    component.logbooks = [[{ id: '1' }, { id: '2' }, { id: '3' }], [{ id: '4' }]];
    component['pageSize'] = 3;
    component['endOfData'] = false;
    await component.deleteLogbook('3');
    expect(reshapeOnResizeSpy).toHaveBeenCalledTimes(1);
    expect(reshapeOnResizeSpy).toHaveBeenCalledWith(2, [{ id: '1' }, { id: '2' }, { id: '4' }]);
    expect(component.logbooks).toEqual([[{ id: '1' }, { id: '2' }, { id: '4' }], [{ id: '5' }]]);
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

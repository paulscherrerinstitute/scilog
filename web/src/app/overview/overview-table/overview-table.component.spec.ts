import { of, Subject } from 'rxjs';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OverviewTableComponent } from './overview-table.component';
import { LogbookDataService } from 'src/app/core/remote-data.service';
import { UserPreferencesService } from 'src/app/core/user-preferences.service';
import { Logbooks } from 'src/app/core/model/logbooks';
import { CdkDragDrop } from '@angular/cdk/drag-drop';
import { MatPaginatorModule } from '@angular/material/paginator';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';

class UserPreferencesMock {
  userInfo = { roles: ['roles'] };
}

describe('OverviewTableComponent', () => {
  let component: OverviewTableComponent;
  let fixture: ComponentFixture<OverviewTableComponent>;
  const logbookDataSpy = {
    getDataBuffer$: vi.fn().mockName('LogbookDataService.getDataBuffer$'),
    getCount$: vi.fn().mockName('LogbookDataService.getCount$'),
    deleteLogbook: vi.fn().mockName('LogbookDataService.deleteLogbook'),
    imagesLocation: 'server/images',
  };
  logbookDataSpy.getCount$.mockReturnValue(of({ count: 23 }));
  logbookDataSpy.getDataBuffer$.mockReturnValue(of([{ abc: 1 }]));
  const paginatorSpy = {
    pageIndex: 0,
    pageSize: 5,
    hasNextPage: () => false,
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MatPaginatorModule, NoopAnimationsModule, OverviewTableComponent],
      providers: [
        { provide: LogbookDataService, useValue: logbookDataSpy },
        { provide: UserPreferencesService, useClass: UserPreferencesMock },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(OverviewTableComponent);
    component = fixture.componentInstance;
    component.config = { general: {}, filter: {}, view: {} };
    fixture.detectChanges();
    component.sort.active = 'name';
    component.sort.direction = 'asc';
    component.paginator = { ...paginatorSpy } as OverviewTableComponent['paginator'];
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('uses the server count even when the page contains one row', () => {
    TestBed.tick();
    expect(component.totalItems).toEqual(23);
  });

  it('should test getLogbooks', async () => {
    logbookDataSpy.getDataBuffer$.mockClear();
    component.getLogbooks();
    TestBed.tick();
    expect(logbookDataSpy.getDataBuffer$).toHaveBeenCalledTimes(1);
    expect(logbookDataSpy.getDataBuffer$).toHaveBeenCalledWith({
      index: 0,
      count: 5,
      config: component.config,
      search: '',
    });
    expect(component.dataSource.data).toEqual([{ abc: 1 } as Logbooks]);
    expect(component.isLoaded).toEqual(true);
  });

  it('should test openLogbook', () => {
    const routerSpy = vi.spyOn(component['router'], 'navigateByUrl').mockReturnValue(undefined);
    component.openLogbook('123');
    expect(routerSpy).toHaveBeenCalledTimes(1);
    expect(routerSpy).toHaveBeenCalledWith('/logbooks/123/dashboard');
  });

  it('should test drop', () => {
    expect(component.displayedColumns).toEqual([
      'thumbnail',
      'name',
      'description',
      'ownerGroup',
      'touchedAt',
      'createdAt',
      'actions',
    ]);
    component.drop({ previousIndex: 1, currentIndex: 2 } as CdkDragDrop<string[]>);
    expect(component.displayedColumns).toEqual([
      'thumbnail',
      'description',
      'name',
      'ownerGroup',
      'touchedAt',
      'createdAt',
      'actions',
    ]);
  });

  [undefined, '123'].forEach((t) => {
    it(`should test getImage ${t}`, () => {
      expect(component.getImage(t)).toEqual(t ? 'server/images/123' : t);
    });
  });

  it('should test onPageChange', () => {
    const getLogbooks = vi.spyOn(component, 'getLogbooks').mockReturnValue(undefined);
    component.onPageChange();
    expect(getLogbooks).toHaveBeenCalledTimes(1);
  });

  it('should test onSortChange', () => {
    const getDatasetsSpy = vi.spyOn(component, 'getLogbooks').mockReturnValue(undefined);
    component.onSortChange();
    expect(component['_config'].view.order).toEqual(['name asc']);
    expect(getDatasetsSpy).toHaveBeenCalledTimes(1);
  });

  it('cancels the old page and keeps the new result when responses reverse', async () => {
    const first = new Subject<Logbooks[]>();
    const second = new Subject<Logbooks[]>();
    logbookDataSpy.getDataBuffer$.mockReturnValueOnce(first).mockReturnValueOnce(second);
    component.paginator.pageIndex = 0;
    component.paginator.pageSize = 10;
    component.getLogbooks();
    TestBed.tick();
    expect(first.observed).toBe(true);
    component.paginator.pageIndex = 1;
    component.onPageChange();
    TestBed.tick();
    expect(first.observed).toBe(false);
    second.next([{ id: 'new' }]);
    first.next([{ id: 'old' }]);
    await fixture.whenStable();
    expect(component.dataSource.data[0].id).toBe('new');
    expect(component.isLoaded).toBe(true);
    expect(component.paginator.pageIndex).toBe(1);
    component.paginator.pageIndex = 0;
    component.paginator.pageSize = 5;
  });

  it('requests the active search when switching to the table', () => {
    const table = TestBed.createComponent(OverviewTableComponent);
    table.componentRef.setInput('config', component.config);
    table.componentRef.setInput('initialSearch', ' active ');
    table.detectChanges();
    TestBed.tick();
    expect(logbookDataSpy.getDataBuffer$).toHaveBeenLastCalledWith(
      expect.objectContaining({ index: 0, count: 10, search: 'active' }),
    );
  });

  it('resets the sort when a search starts', () => {
    component.reloadLogbooks(true, ' abc ');
    expect(component.sort.active).toBe('');
    TestBed.tick();
    expect(logbookDataSpy.getDataBuffer$).toHaveBeenLastCalledWith(
      expect.objectContaining({ config: component.config, search: 'abc', index: 0 }),
    );
  });

  it('keeps merged matches and advances past empty search pages', async () => {
    const table = TestBed.createComponent(OverviewTableComponent);
    table.componentRef.setInput('config', component.config);
    table.componentRef.setInput('initialSearch', ' abc ');
    const merged = Array.from({ length: 11 }, (_, i) => ({ id: String(i) }));
    logbookDataSpy.getDataBuffer$.mockReturnValueOnce(of(merged)).mockReturnValueOnce(of([]));
    table.detectChanges();
    await table.whenStable();
    table.detectChanges();
    expect(logbookDataSpy.getDataBuffer$).toHaveBeenLastCalledWith(
      expect.objectContaining({ index: 0, count: 10, search: 'abc' }),
    );
    expect(table.componentInstance.dataSource.data).toEqual(merged);
    expect(table.nativeElement.textContent).not.toContain('No matches on this page.');
    const pager = table.componentInstance.paginator;
    expect(pager.hasNextPage()).toBe(true);
    pager.nextPage();
    await table.whenStable();
    table.detectChanges();
    expect(logbookDataSpy.getDataBuffer$).toHaveBeenLastCalledWith(
      expect.objectContaining({ index: 10, count: 10, search: 'abc' }),
    );
    expect(table.componentInstance.totalItems).toBe(23);
    expect(table.componentInstance.isEmpty).toBe(false);
    expect(table.nativeElement.textContent).toContain('No matches on this page.');
    expect(pager.hasNextPage()).toBe(true);
  });

  it('should test deleteLogbook', async () => {
    const reloadSpy = vi.spyOn(component, 'reloadLogbooks').mockReturnValue(undefined);
    await component.deleteLogbook('123');
    expect(logbookDataSpy.deleteLogbook).toHaveBeenCalledTimes(1);
    expect(logbookDataSpy.deleteLogbook).toHaveBeenCalledWith('123');
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(reloadSpy).toHaveBeenCalledWith(false);
  });

  it('should test afterLogbookEdit', async () => {
    const reloadSpy = vi.spyOn(component, 'reloadLogbooks').mockReturnValue(undefined);
    await component.afterLogbookEdit();
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(reloadSpy).toHaveBeenCalledWith(false);
  });
});

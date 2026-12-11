import { of, Subject } from 'rxjs';
import type { MockInstance } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { MatPaginator } from '@angular/material/paginator';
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
        provideRouter([]),
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(OverviewTableComponent);
    component = fixture.componentInstance;
    component.config = { general: {}, filter: {}, view: {} };
    fixture.detectChanges();
    component.sorted = { active: 'name', direction: 'asc' };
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

  it('asks once for a search, in the usual order and from the first page', async () => {
    const table = TestBed.createComponent(OverviewTableComponent);
    table.componentInstance.config = {
      general: {},
      filter: {},
      view: { order: ['touchedAt DESC'] },
    };
    table.detectChanges();
    const titles = table.nativeElement.querySelector('th.col-name') as HTMLElement;
    const requests = logbookDataSpy.getDataBuffer$;
    const answered = async () => {
      table.detectChanges();
      await table.whenStable();
      return requests.mock.calls
        .splice(0)
        .map(([{ index, count, config }]) => [index, count, config.view.order]);
    };
    await answered();
    (titles.querySelector('.mat-sort-header-container') as HTMLElement).click();
    expect(await answered()).toEqual([[0, 20, ['name asc']]]);
    expect(titles.getAttribute('aria-sort')).toBe('ascending');
    table.componentInstance.paginator.pageIndex = 2;
    table.componentInstance.onPageChange();
    expect(await answered()).toEqual([[40, 20, ['name asc']]]);

    table.componentInstance.reloadLogbooks(true, 'beam');
    expect(await answered()).toEqual([[0, 20, ['touchedAt DESC']]]);
    expect(titles.getAttribute('aria-sort')).toBe('none');
    (titles.querySelector('.mat-sort-header-container') as HTMLElement).click();
    expect(await answered()).toEqual([[0, 20, ['name asc']]]);
  });

  it('should test openLogbook', () => {
    const routerSpy = vi.spyOn(component['router'], 'navigateByUrl').mockReturnValue(undefined);
    component.openLogbook('123');
    expect(routerSpy).toHaveBeenCalledTimes(1);
    expect(routerSpy).toHaveBeenCalledWith('/logbooks/123/dashboard');
  });

  it('shows 20 logbooks a page', () => {
    const pager = fixture.debugElement.query(By.directive(MatPaginator));
    expect((pager.componentInstance as MatPaginator).pageSize).toBe(20);
  });

  describe('a row of the table', () => {
    let navigate: MockInstance;
    let selected: string[];
    const row = (): HTMLElement => fixture.nativeElement.querySelector('tr.logbooks');

    beforeEach(() => {
      navigate = vi.spyOn(component['router'], 'navigateByUrl').mockResolvedValue(true);
      selected = [];
      component.logbookSelection.subscribe((id) => selected.push(id));
      logbookDataSpy.getDataBuffer$.mockReturnValue(of([{ id: 'lb1', name: 'Beamtime' }]));
      component.getLogbooks();
      TestBed.tick();
      fixture.detectChanges();
    });

    it('opens its logbook with one click', () => {
      row().click();
      expect(navigate).toHaveBeenCalledWith('/logbooks/lb1/dashboard');
      expect(selected).toEqual(['lb1']);
    });

    it('has a title that links to its logbook and opens it only once', () => {
      const open = vi.spyOn(component, 'openLogbook');
      const title = row().querySelector<HTMLAnchorElement>('a.title');
      expect(title.getAttribute('href')).toBe('/logbooks/lb1/dashboard');
      title.click();
      expect(open).not.toHaveBeenCalled();
      expect(selected).toEqual(['lb1']);
    });

    it('stays put when the click ends a text selection in it', () => {
      vi.spyOn(window, 'getSelection').mockReturnValue({
        toString: () => 'Beamtime',
      } as Selection);
      row().click();
      expect(navigate).not.toHaveBeenCalled();
      expect(selected).toEqual([]);
    });

    it('leaves a click with a modifier key to the browser', () => {
      for (const key of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey']) {
        row().dispatchEvent(new MouseEvent('click', { bubbles: true, [key]: true }));
      }
      expect(navigate).not.toHaveBeenCalled();
      expect(selected).toEqual([]);
    });

    it('stays put when its actions cell is clicked', () => {
      const open = vi.spyOn(component, 'openLogbook');
      row().querySelector<HTMLElement>('td.col-actions').click();
      expect(open).not.toHaveBeenCalled();
    });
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
    component.onSortChange({ active: 'name', direction: 'asc' });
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
      expect.objectContaining({ index: 0, count: 20, search: 'active' }),
    );
  });

  it('resets the sort when a search starts', () => {
    component.reloadLogbooks(true, ' abc ');
    expect(component.sorted.active).toBe('');
    TestBed.tick();
    expect(logbookDataSpy.getDataBuffer$).toHaveBeenLastCalledWith(
      expect.objectContaining({ config: component.config, search: 'abc', index: 0 }),
    );
  });

  it('keeps merged matches and advances past empty search pages', async () => {
    const table = TestBed.createComponent(OverviewTableComponent);
    table.componentRef.setInput('config', component.config);
    table.componentRef.setInput('initialSearch', ' abc ');
    logbookDataSpy.getCount$.mockReturnValueOnce(of({ count: 53 }));
    const merged = Array.from({ length: 21 }, (_, i) => ({ id: String(i) }));
    logbookDataSpy.getDataBuffer$.mockReturnValueOnce(of(merged)).mockReturnValueOnce(of([]));
    table.detectChanges();
    await table.whenStable();
    table.detectChanges();
    expect(logbookDataSpy.getDataBuffer$).toHaveBeenLastCalledWith(
      expect.objectContaining({ index: 0, count: 20, search: 'abc' }),
    );
    expect(table.componentInstance.dataSource.data).toEqual(merged);
    expect(table.nativeElement.textContent).not.toContain('No matches on this page.');
    const pager = table.componentInstance.paginator;
    expect(pager.hasNextPage()).toBe(true);
    pager.nextPage();
    await table.whenStable();
    table.detectChanges();
    expect(logbookDataSpy.getDataBuffer$).toHaveBeenLastCalledWith(
      expect.objectContaining({ index: 20, count: 20, search: 'abc' }),
    );
    expect(table.componentInstance.totalItems).toBe(53);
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

import type { MockInstance } from 'vitest';
import { ResizedDirective } from '@shared/directives/resized.directive';
import { ResizedStubDirective } from 'src/testing/resized-stub.directive';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { DashboardComponent } from './dashboard.component';
import { DashboardItemComponent } from './dashboard-item/dashboard-item.component';
import { By } from '@angular/platform-browser';
import { RouterTestingModule } from '@angular/router/testing';
import { AppConfigService } from 'src/app/app-config.service';
import { DashboardEditService } from '@shared/dashboard-edit.service';
import { ViewsService } from '@shared/views.service';
import { MatDialog } from '@angular/material/dialog';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

const getConfig = () => ({});

describe('DashboardComponent', () => {
  const originalWidth = window.innerWidth;
  afterEach(() => {
    window.innerWidth = originalWidth;
  });

  let component: DashboardComponent;
  let fixture: ComponentFixture<DashboardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RouterTestingModule, DashboardComponent],
      providers: [
        { provide: AppConfigService, useValue: { getConfig } },
        { provide: MatDialog, useValue: {} },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })
      .overrideComponent(DashboardComponent, {
        remove: { imports: [ResizedDirective] },
        add: { imports: [ResizedStubDirective] },
      })
      .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(DashboardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('hides legacy graph tiles without changing other widget indices and keeps them removable', () => {
    component.dashboard = ['', 'graph', ''].map((type, index) => ({
      cols: 1,
      rows: 1,
      x: index,
      y: 0,
      config: { general: { type }, filter: {}, view: {} },
    }));
    fixture.detectChanges();
    const visibleIndices = fixture.debugElement
      .queryAll(By.directive(DashboardItemComponent))
      .map((item) => item.componentInstance.configIndex);
    expect(visibleIndices).toEqual([0, 2]);
    component.editMode = true;
    fixture.detectChanges();
    expect(fixture.debugElement.queryAll(By.css('gridster-item')).length).toBe(3);
  });

  it('should set mobile', () => {
    window.innerWidth = 10;
    component.onResized();
    expect(component.mobile).toEqual(true);
    expect(TestBed.inject(DashboardEditService).available()).toBe(false);
  });

  it('is rearranged from the app bar, with a bar of its own only meanwhile', () => {
    const edit = TestBed.inject(DashboardEditService);
    vi.spyOn(TestBed.inject(ViewsService), 'updateAllWidgets').mockReturnValue(undefined);
    const bar = () => fixture.nativeElement.querySelector('.dash__bar');
    expect(bar()).toBeNull();

    edit.toggle();
    fixture.detectChanges();
    expect(edit.editing()).toBe(true);
    expect(bar()).not.toBeNull();

    edit.toggle();
    fixture.detectChanges();
    expect(edit.editing()).toBe(false);
    expect(bar()).toBeNull();
    expect(TestBed.inject(ViewsService).updateAllWidgets).toHaveBeenCalledTimes(1);
  });

  it('asks before rearranging while a feed has something unsent', () => {
    const feeds = [{ hasDraft: () => false }];
    component['tiles'] = feeds as any;
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    component.editGrid();
    expect(ask).not.toHaveBeenCalled();
    expect(component.editMode).toBe(true);
    component.editMode = false;

    feeds[0].hasDraft = () => true;
    component.editGrid();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(component.editMode).toBe(false);
    ask.mockReturnValue(true);
    component.editGrid();
    expect(component.editMode).toBe(true);
    ask.mockRestore();
  });

  describe('and another view', () => {
    const tile = (title: string) => ({
      cols: 1,
      rows: 1,
      x: 0,
      y: 0,
      config: { general: { type: '', title }, filter: {}, view: {} },
    });
    const view = (id: string, titles: string[]) => ({
      id,
      name: id,
      configuration: { widgetConfig: titles.map(tile), isTemplate: false },
    });
    const shown = () => component.dashboard.map((item) => item.config.general.title);
    let views: ViewsService;
    let ask: MockInstance;

    beforeEach(() => {
      ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
      views = TestBed.inject(ViewsService);
      views.views = [view('mine', ['Tasks', 'Feed']), view('shared', ['Shift'])];
      views.setView(0);
      fixture.detectChanges();
    });

    it('opens it without a question while nothing would be lost', () => {
      views.openView(1);
      expect(ask).not.toHaveBeenCalled();
      expect(shown()).toEqual(['Shift']);
    });

    it('asks before something unsent goes', () => {
      component['tiles'] = [{ hasDraft: () => true }] as any;
      views.openView(1);
      expect(ask).toHaveBeenCalledTimes(1);
      expect(shown()).toEqual(['Tasks', 'Feed']);

      ask.mockReturnValue(true);
      views.openView(1);
      expect(shown()).toEqual(['Shift']);
    });

    it('asks before an unfinished edit goes, and then forgets the edit', () => {
      component.editGrid();
      component.removeItem(new MouseEvent('mousedown'), component.dashboard[0]);
      views.openView(1);
      expect(ask).toHaveBeenCalledTimes(1);
      expect(component.editMode).toBe(true);
      expect(shown()).toEqual(['Feed']);

      ask.mockReturnValue(true);
      views.openView(1);
      expect(component.editMode).toBe(false);
      expect(TestBed.inject(DashboardEditService).editing()).toBe(false);
      expect(shown()).toEqual(['Shift']);

      views.openView(0);
      expect(shown()).toEqual(['Tasks', 'Feed']);
    });

    it('keeps a finished edit', () => {
      component.editGrid();
      component.removeItem(new MouseEvent('mousedown'), component.dashboard[0]);
      component.editGrid();
      expect(component.editMode).toBe(false);
      views.openView(1);
      views.openView(0);
      expect(ask).not.toHaveBeenCalled();
      expect(shown()).toEqual(['Feed']);
    });
  });

  it('warns on leaving while the layout is not saved yet', () => {
    const views = TestBed.inject(ViewsService);
    const unsaved = vi.spyOn(views, 'layoutUnsaved', 'get').mockReturnValue(true);
    expect(component.canDeactivate()).toBe(false);
    unsaved.mockReturnValue(false);
    expect(component.canDeactivate()).toBe(true);
  });

  it('takes its button out of the app bar when it goes', () => {
    const edit = TestBed.inject(DashboardEditService);
    window.innerWidth = 1400;
    component.onResized();
    edit.toggle();
    expect(edit.available()).toBe(true);

    fixture.destroy();

    expect(edit.available()).toBe(false);
    expect(edit.editing()).toBe(false);
  });
});

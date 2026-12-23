import type { viewConfig } from '@model/views';
import { ViewDataService } from '@shared/remote-data.service';
import { of } from 'rxjs';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { DashboardComponent } from './dashboard.component';
import { DashboardItemComponent } from './dashboard-item/dashboard-item.component';
import { By } from '@angular/platform-browser';
import { RouterTestingModule } from '@angular/router/testing';
import { AppConfigService } from 'src/app/app-config.service';
import { DashboardState } from '@shared/dashboard-state';
import { ViewsService } from '@shared/views.service';
import { MatDialog } from '@angular/material/dialog';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

const getConfig = () => ({});

describe('DashboardComponent', () => {
  const originalWidth = window.innerWidth;
  afterEach(() => {
    window.innerWidth = originalWidth;
    vi.unstubAllGlobals();
  });

  let component: DashboardComponent;
  let fixture: ComponentFixture<DashboardComponent>;

  beforeEach(async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    await TestBed.configureTestingModule({
      imports: [RouterTestingModule, DashboardComponent],
      providers: [
        DashboardState,
        { provide: AppConfigService, useValue: { getConfig } },
        { provide: MatDialog, useValue: {} },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(DashboardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('hides legacy graph tiles without changing other widget IDs and keeps them removable', async () => {
    const views = TestBed.inject(ViewsService);
    const widgetConfig = ['', 'graph', ''].map((type, index) => ({
      id: String(index),
      config: { general: { type }, filter: {}, view: {} },
    }));
    fixture.detectChanges();
    vi.spyOn(TestBed.inject(ViewDataService), 'getViews$').mockReturnValueOnce(
      of([{ name: 'legacy', configuration: { isTemplate: false, widgetConfig } }]),
    );
    views.setLogbook({ id: 'A' });
    await fixture.whenStable();
    fixture.detectChanges();
    const visibleIds = fixture.debugElement
      .queryAll(By.directive(DashboardItemComponent))
      .map((item) => item.componentInstance.widgetId());
    expect(visibleIds).toEqual([views.dashboardPanels()[3].id, '0', '2']);
    const remove = fixture.nativeElement.querySelector('button[mat-button]');
    expect(remove.textContent).toContain('Remove graph');
    expect(fixture.nativeElement.querySelectorAll('[role="tab"]')).toHaveLength(3);
  });

  for (const width of [390, 1400]) {
    it(`opens Tasks at ${width}px with no regular panels even if the sidebar was collapsed`, async () => {
      window.innerWidth = width;
      window.dispatchEvent(new Event('resize'));
      const views = TestBed.inject(ViewsService);
      const saved = vi.spyOn(views, 'updateLayout');
      const configuration = {
        isTemplate: false,
        widgetConfig: [],
        dockviewLayout: {
          grid: {
            root: { type: 'branch', data: [], size: 800 },
            width: 1200,
            height: 800,
            orientation: 'HORIZONTAL',
          },
          panels: {
            sidebar: {
              id: 'sidebar',
              contentComponent: 'widget',
              tabComponent: 'widget',
              title: 'Tasks',
              renderer: 'onlyWhenVisible',
            },
          },
          edgeGroups: {
            left: {
              size: 350,
              visible: false,
              group: { id: 'tasks', activeView: 'sidebar', views: ['sidebar'] },
            },
          },
        },
      } as viewConfig;
      vi.spyOn(TestBed.inject(ViewDataService), 'getViews$').mockReturnValue(
        of([{ id: 'view', name: 'Empty', configuration }]),
      );
      views.setLogbook({ id: 'A' });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(TestBed.inject(DashboardState).activeId()).toBe('sidebar');
      expect(fixture.nativeElement.querySelector('app-tasks')).toBeTruthy();
      expect(saved).not.toHaveBeenCalled();
    });
  }

  it('disables desktop sidebar actions on mobile and on teardown', async () => {
    const edit = TestBed.inject(DashboardState);
    window.innerWidth = 1400;
    window.dispatchEvent(new Event('resize'));
    expect(edit.available()).toBe(false);
    const views = TestBed.inject(ViewsService);
    vi.spyOn(TestBed.inject(ViewDataService), 'getViews$').mockReturnValueOnce(
      of([{ name: 'ready', configuration: { isTemplate: false, widgetConfig: [] } }]),
    );
    views.setLogbook({ id: 'A' });
    await fixture.whenStable();
    expect(edit.available()).toBe(true);
    window.innerWidth = 390;
    window.dispatchEvent(new Event('resize'));
    await fixture.whenStable();
    expect(edit.mounted()).toBe(true);
    expect(edit.available()).toBe(false);
    window.innerWidth = 1400;
    window.dispatchEvent(new Event('resize'));
    await fixture.whenStable();
    expect(edit.available()).toBe(true);
    fixture.destroy();
    expect(edit.available()).toBe(false);
  });

  it('asks before a draft goes with its view, and asks nothing once it is closed', () => {
    const state = TestBed.inject(DashboardState);
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    expect(state.mayChangeView()).toBe(true);
    expect(component.canDeactivate()).toBe(true);
    Object.assign(component, { items: () => [{ hasDraft: () => true }] });
    expect(component.canDeactivate()).toBe(false);
    expect(state.mayChangeView()).toBe(false);
    expect(ask).toHaveBeenCalledTimes(1);
    fixture.destroy();
    expect(state.mayChangeView()).toBe(true);
  });

  it('asks before the page is closed with a draft or while a view is being saved', () => {
    const views = TestBed.inject(ViewsService);
    const close = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(close()).toBe(false);
    Object.assign(component, { items: () => [{ hasDraft: () => true }] });
    expect(close()).toBe(true);
    Object.assign(component, { items: () => [] });
    Object.assign(views, { savingView: () => true });
    expect(close()).toBe(true);
    // Another page does not stop that save.
    expect(component.canDeactivate()).toBe(true);
  });

  it('removes previous tiles before the next logbook resolves', async () => {
    vi.spyOn(TestBed.inject(ViewDataService), 'getViews$').mockReturnValueOnce(
      of([
        {
          name: 'Shared',
          configuration: {
            isTemplate: false,
            widgetConfig: [
              {
                config: { general: { type: '' }, filter: {}, view: {} },
              },
            ],
          },
        },
      ]),
    );
    const views = TestBed.inject(ViewsService);
    fixture.autoDetectChanges();
    views.setLogbook({ id: 'A' });
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelectorAll('app-dashboard-item')).toHaveLength(2);
    views.setLogbook({ id: 'B' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('app-dashboard-item')).toHaveLength(0);
  });
});

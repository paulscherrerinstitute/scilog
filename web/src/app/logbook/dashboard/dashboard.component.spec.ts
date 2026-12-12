import { ViewDataService } from '@shared/remote-data.service';
import { of } from 'rxjs';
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

  it('hides legacy graph tiles without changing other widget indices and keeps them removable', async () => {
    const views = TestBed.inject(ViewsService);
    const widgetConfig = ['', 'graph', ''].map((type, index) => ({
      cols: 1,
      rows: 1,
      x: index,
      y: 0,
      config: { general: { type }, filter: {}, view: {} },
    }));
    fixture.detectChanges();
    vi.spyOn(TestBed.inject(ViewDataService), 'getViews$').mockReturnValueOnce(
      of([{ name: 'legacy', configuration: { isTemplate: false, widgetConfig } }]),
    );
    views.setLogbook({ id: 'A' });
    await fixture.whenStable();
    fixture.detectChanges();
    const visibleIndices = fixture.debugElement
      .queryAll(By.directive(DashboardItemComponent))
      .map((item) => item.componentInstance.configIndex);
    expect(visibleIndices).toEqual([0, 2]);
    const remove = fixture.nativeElement.querySelector('button[mat-button]');
    expect(remove.textContent).toContain('Remove graph');
    expect(fixture.nativeElement.querySelectorAll('[role="tab"]')).toHaveLength(2);
  });

  it('should set mobile', () => {
    window.innerWidth = 10;
    component.onResized();
    expect(component.mobile).toEqual(true);
    expect(TestBed.inject(DashboardEditService).available()).toBe(false);
  });

  it('disables desktop sidebar actions on teardown', async () => {
    const edit = TestBed.inject(DashboardEditService);
    window.innerWidth = 1400;
    component.onResized();
    expect(edit.available()).toBe(false);
    const views = TestBed.inject(ViewsService);
    vi.spyOn(TestBed.inject(ViewDataService), 'getViews$').mockReturnValueOnce(
      of([{ name: 'ready', configuration: { isTemplate: false, widgetConfig: [] } }]),
    );
    views.setLogbook({ id: 'A' });
    await fixture.whenStable();
    expect(edit.available()).toBe(true);
    fixture.destroy();
    expect(edit.available()).toBe(false);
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
                cols: 1,
                rows: 1,
                x: 0,
                y: 0,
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
    expect(fixture.nativeElement.querySelectorAll('app-dashboard-item')).toHaveLength(1);
    views.setLogbook({ id: 'B' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('app-dashboard-item')).toHaveLength(0);
  });
});

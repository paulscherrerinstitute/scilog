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

  it('blocks toolbar and shortcut edits without a loaded view', () => {
    TestBed.inject(DashboardEditService).toggle();
    document.dispatchEvent(
      new KeyboardEvent('keyup', { key: 'd', ctrlKey: true, shiftKey: true, bubbles: true }),
    );
    expect(component.editMode).toBe(false);
    expect(component.dashboard).toHaveLength(0);
  });

  it('is rearranged from the app bar, with a bar of its own only meanwhile', () => {
    const edit = TestBed.inject(DashboardEditService);
    Object.assign(TestBed.inject(ViewsService), {
      view: () => ({ configuration: { widgetConfig: [] } }),
    });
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
  it('removes previous tiles before the next logbook resolves', () => {
    component.dashboard = [
      { cols: 1, rows: 1, x: 0, y: 0, config: { general: { type: '' }, filter: {}, view: {} } },
    ];
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('gridster-item')).toHaveLength(1);
    TestBed.inject(ViewsService).setLogbook({ id: 'B' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('gridster-item')).toHaveLength(0);
  });
});

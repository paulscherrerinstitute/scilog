import { ViewDataService } from '@shared/remote-data.service';
import { of } from 'rxjs';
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
    vi.spyOn(TestBed.inject(ViewDataService), 'getViews$').mockReturnValueOnce(
      of([{ name: 'Empty', configuration: { isTemplate: false, widgetConfig: [] } }]),
    );
    TestBed.inject(ViewsService).setLogbook({ id: 'initial' });
    fixture = TestBed.createComponent(DashboardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('hides legacy graph tiles without changing other widget indices and keeps them removable', () => {
    component.dashboard.set(
      ['', 'graph', ''].map((type, index) => ({
        cols: 1,
        rows: 1,
        x: index,
        y: 0,
        config: { general: { type }, filter: {}, view: {} },
      })),
    );
    fixture.detectChanges();
    const visibleIndices = fixture.debugElement
      .queryAll(By.directive(DashboardItemComponent))
      .map((item) => item.componentInstance.configIndex);
    expect(visibleIndices).toEqual([0, 2]);
    component.editGrid();
    fixture.detectChanges();
    expect(fixture.debugElement.queryAll(By.css('gridster-item')).length).toBe(3);
  });

  it('hides the dashboard action on mobile', () => {
    window.innerWidth = 959;
    component.onResized();
    expect(TestBed.inject(DashboardEditService).available()).toBe(true);
    window.innerWidth = 10;
    component.onResized();
    expect(TestBed.inject(DashboardEditService).available()).toBe(false);
  });

  it('leaves edit mode and refuses changes while the next view is unavailable', () => {
    const edit = TestBed.inject(DashboardEditService);
    edit.toggle();
    expect(edit.editing()).toBe(true);
    TestBed.inject(ViewsService).setLogbook({ id: 'pending' });
    fixture.detectChanges();
    expect(edit.editing()).toBe(false);
    edit.toggle();
    expect(edit.editing()).toBe(false);
    component.addItemToDashboard();
    expect(component.dashboard()).toHaveLength(0);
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

  it('takes its button out of the app bar when it goes', () => {
    const edit = TestBed.inject(DashboardEditService);
    window.innerWidth = 1400;
    component.onResized();
    edit.toggle();
    expect(edit.available()).toBe(true);

    fixture.destroy();
    edit.toggle();

    expect(edit.available()).toBe(false);
    expect(edit.editing()).toBe(false);
  });
  it('isolates Gridster coordinates from named saves until Done', () => {
    const tile = { x: 0, y: 0, cols: 1, rows: 1, config: { general: {}, filter: {}, view: {} } };
    component.dashboard.set([tile]);
    component.editGrid();
    component.dashboard()[0].x = 4;
    expect(tile.x).toBe(0);
  });

  it('adds a widget by keyboard without saving the layout until Done', () => {
    const shortcut = () =>
      document.dispatchEvent(
        new KeyboardEvent('keyup', { key: 'd', ctrlKey: true, shiftKey: true, bubbles: true }),
      );
    const views = TestBed.inject(ViewsService);
    const publish = vi.spyOn(views, 'updateAllWidgets').mockImplementation(() => undefined);
    shortcut();
    fixture.detectChanges();
    expect(component.editMode()).toBe(false);
    expect(component.dashboard()).toHaveLength(1);
    expect(fixture.nativeElement.querySelector('.sl-empty button').textContent.trim()).toBe(
      'Set up widget',
    );
    component.editGrid();
    shortcut();
    expect(component.dashboard()).toHaveLength(2);
    expect(views.widgetConfigs()).toHaveLength(1);
    expect(publish).not.toHaveBeenCalled();
    component.editGrid();
    expect(publish).toHaveBeenCalledExactlyOnceWith(component.dashboard());
  });

  it('commits added, resized, moved and removed items together on Done', () => {
    const publish = vi
      .spyOn(TestBed.inject(ViewsService), 'updateAllWidgets')
      .mockImplementation(() => undefined);
    component.editGrid();
    component.addItemToDashboard('right');
    const first = component.dashboard()[0];
    component.addItemToDashboard('right');
    const second = component.dashboard()[1];
    second.x = 4;
    second.cols = 3;
    component.removeItem(new MouseEvent('mousedown'), first);
    expect(publish).not.toHaveBeenCalled();
    component.editGrid();
    expect(publish).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ x: 4, cols: 3 })]);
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
    expect(fixture.nativeElement.querySelectorAll('gridster-item')).toHaveLength(1);
    views.setLogbook({ id: 'B' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('gridster-item')).toHaveLength(0);
  });
});

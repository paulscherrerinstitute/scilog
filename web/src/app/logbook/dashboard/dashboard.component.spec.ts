import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { DashboardComponent } from './dashboard.component';
import { DashboardItemComponent } from './dashboard-item/dashboard-item.component';
import { ViewsService } from '@shared/views.service';
import { By } from '@angular/platform-browser';
import { RouterTestingModule } from '@angular/router/testing';
import { AppConfigService } from 'src/app/app-config.service';
import { MatDialog } from '@angular/material/dialog';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

const getConfig = () => ({});

describe('DashboardComponent', () => {
  let component: DashboardComponent;
  let fixture: ComponentFixture<DashboardComponent>;

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      imports: [RouterTestingModule, DashboardComponent],
      providers: [
        { provide: AppConfigService, useValue: { getConfig } },
        { provide: MatDialog, useValue: {} },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  }));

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
    fixture.nativeElement.querySelector('.dashboard-edit button').click();
    fixture.detectChanges();
    expect(fixture.debugElement.queryAll(By.css('gridster-item')).length).toBe(3);
  });

  it('keeps shortcut-created widgets in the editable layout until it is published', () => {
    const views = TestBed.inject(ViewsService);
    const publish = spyOn(views, 'updateAllWidgets');
    component.dashboard = [
      {
        x: 0,
        y: 0,
        cols: 1,
        rows: 1,
        config: { general: { type: 'logbook' }, filter: {}, view: {} },
      },
    ];
    component.mobile = true;
    component.addItemToDashboard('right');
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('.dashboard-edit button:last-child').style.visibility,
    ).toBe('visible');
    expect(component.editMode).toBeTrue();
    expect(component.dashboard.length).toBe(2);
    expect(publish).not.toHaveBeenCalled();
    component.editGrid();
    expect(component.editMode).toBeFalse();
    expect(publish).toHaveBeenCalledOnceWith(component.dashboard);
  });

  it('should set mobile', () => {
    window.innerWidth = 10;
    component.onResized();
    expect(component.mobile).toEqual(true);
  });
});

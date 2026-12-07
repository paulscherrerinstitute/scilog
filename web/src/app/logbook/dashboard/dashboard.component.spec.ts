import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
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
    component.editMode = true;
    fixture.detectChanges();
    expect(fixture.debugElement.queryAll(By.css('gridster-item')).length).toBe(3);
  });

  it('should set mobile', () => {
    window.innerWidth = 10;
    component.onResized();
    expect(component.mobile).toEqual(true);
    expect(TestBed.inject(DashboardEditService).available()).toBeFalse();
  });

  it('is rearranged from the app bar, with a bar of its own only meanwhile', () => {
    const edit = TestBed.inject(DashboardEditService);
    spyOn(TestBed.inject(ViewsService), 'updateAllWidgets');
    const bar = () => fixture.nativeElement.querySelector('.dash__bar');
    expect(bar()).toBeNull();

    edit.toggle();
    fixture.detectChanges();
    expect(edit.editing()).toBeTrue();
    expect(bar()).not.toBeNull();

    edit.toggle();
    fixture.detectChanges();
    expect(edit.editing()).toBeFalse();
    expect(bar()).toBeNull();
    expect(TestBed.inject(ViewsService).updateAllWidgets).toHaveBeenCalledTimes(1);
  });

  it('takes its button out of the app bar when it goes', () => {
    const edit = TestBed.inject(DashboardEditService);
    window.innerWidth = 1400;
    component.onResized();
    edit.toggle();
    expect(edit.available()).toBeTrue();

    fixture.destroy();

    expect(edit.available()).toBeFalse();
    expect(edit.editing()).toBeFalse();
  });
});

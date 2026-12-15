import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { ActivatedRoute, RouterModule, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { BehaviorSubject, Subject } from 'rxjs';
import { WidgetConfig } from '@model/config';
import { DashboardItemComponent } from './dashboard-item.component';
import { ViewsService } from '@shared/views.service';
import { ViewsServiceMock } from 'src/testing/logbook-mocks';

describe('DashboardItemComponent', () => {
  let component: DashboardItemComponent;
  let fixture: ComponentFixture<DashboardItemComponent>;
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [{ provide: ViewsService, useClass: ViewsServiceMock }],
      imports: [MatDialogModule, RouterTestingModule, DashboardItemComponent],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(DashboardItemComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

describe('DashboardItemComponent and a widget with nothing to show', () => {
  let fixture: ComponentFixture<DashboardItemComponent>;
  let el: HTMLElement;
  let widgetsOfView: BehaviorSubject<WidgetConfig[]>;

  const updateWidgetConfig = vi.fn();
  let closed: Subject<WidgetConfig['config']>;
  const blank = (): WidgetConfig => ({
    x: 0,
    y: 0,
    cols: 1,
    rows: 1,
    config: { general: { type: null, title: '' }, filter: {}, view: {} },
  });

  beforeEach(() => {
    closed = new Subject();
    updateWidgetConfig.mockClear();
    widgetsOfView = new BehaviorSubject<WidgetConfig[]>([]);
    TestBed.configureTestingModule({
      imports: [DashboardItemComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: new BehaviorSubject(convertToParamMap({})) },
        },
        {
          provide: ViewsService,
          useValue: { currentWidgetConfigs: widgetsOfView, updateWidgetConfig },
        },
        { provide: MatDialog, useValue: { open: () => ({ afterClosed: () => closed }) } },
      ],
    });
    fixture = TestBed.createComponent(DashboardItemComponent);
    fixture.componentRef.setInput('configIndex', 1);
    fixture.detectChanges();
    el = fixture.nativeElement;
  });

  it('says nothing about the widget while the widgets of the view are on their way', () => {
    expect(el.querySelector('.sl-empty')).toBeNull();
    expect(el.textContent).not.toContain('not set up');
  });

  it('says that the widget is not set up once it is known to have nothing to show', () => {
    widgetsOfView.next([blank(), blank()]);
    fixture.detectChanges();
    expect(el.querySelector('.sl-empty__title').textContent).toBe('This widget is not set up yet');
    expect(el.querySelector('.sl-empty button').textContent.trim()).toBe('Set up widget');
  });

  it('offers no set-up where the view has no such widget', () => {
    widgetsOfView.next([blank()]);
    fixture.detectChanges();
    expect(el.querySelector('.sl-empty')).toBeNull();
  });

  it('clears an existing widget while switching views and when the index disappears', () => {
    widgetsOfView.next([blank(), blank()]);
    expect(fixture.componentInstance.config).toBeDefined();
    widgetsOfView.next(null);
    expect(fixture.componentInstance.config).toBeUndefined();
    widgetsOfView.next([blank(), blank()]);
    widgetsOfView.next([blank()]);
    expect(fixture.componentInstance.config).toBeUndefined();
  });

  it('ignores preferences from a previous view at the same index', () => {
    widgetsOfView.next([blank(), blank()]);
    fixture.componentInstance.openPreferences();
    const replacement = blank();
    widgetsOfView.next([blank(), replacement]);
    const edited = blank().config;
    edited.general.type = 'logbook';
    edited.general.title = 'Updated widget';
    closed.next(edited);
    closed.complete();
    expect(updateWidgetConfig).not.toHaveBeenCalled();
    expect(fixture.componentInstance.config).toBe(replacement.config);
  });

  it('applies preferences once for the current widget and unsubscribes on destruction', () => {
    widgetsOfView.next([blank(), blank()]);
    fixture.componentInstance.openPreferences();
    const edited = blank().config;
    edited.general.type = 'logbook';
    edited.general.title = 'Updated widget';
    closed.next(edited);
    closed.complete();
    expect(updateWidgetConfig).toHaveBeenCalledExactlyOnceWith(edited, 1);
    fixture.destroy();
    expect(widgetsOfView.observed).toBe(false);
  });
});

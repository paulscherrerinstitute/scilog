import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { ActivatedRoute, RouterModule, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { BehaviorSubject, of } from 'rxjs';
import { WidgetConfig } from '@model/config';
import { DashboardItemComponent } from './dashboard-item.component';
import { ViewsService } from '@shared/views.service';
import { ViewsServiceMock } from 'src/testing/logbook-mocks';

describe('DashboardItemComponent', () => {
  let component: DashboardItemComponent;
  let fixture: ComponentFixture<DashboardItemComponent>;
  let viewsSpy: any;
  viewsSpy = {
    getLogbookViews: vi.fn().mockName('ViewsService.getLogbookViews'),
  };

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

  const blank = (): WidgetConfig => ({
    x: 0,
    y: 0,
    cols: 1,
    rows: 1,
    config: { general: { type: null, title: '' }, filter: {}, view: {} },
  });

  beforeEach(() => {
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
          useValue: { currentWidgetConfigs: widgetsOfView, updateWidgetConfig: vi.fn() },
        },
        { provide: MatDialog, useValue: { open: () => ({}) } },
      ],
    });
    fixture = TestBed.createComponent(DashboardItemComponent);
    fixture.componentRef.setInput('configIndex', 1);
    fixture.detectChanges();
    el = fixture.nativeElement;
  });

  it('saves a new logbook widget before Angular creates its child', async () => {
    widgetsOfView.next([blank(), blank()]);
    const config = blank().config;
    config.general.type = 'logbook';
    vi.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({
      afterClosed: () => of(config),
    } as any);
    await fixture.componentInstance.openPreferences();
    expect(TestBed.inject(ViewsService).updateWidgetConfig).toHaveBeenCalledExactlyOnceWith(
      config,
      1,
    );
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

  it('clears an existing widget while switching views and when the index disappears', () => {
    widgetsOfView.next([blank(), blank()]);
    expect(fixture.componentInstance.config).toBeDefined();
    widgetsOfView.next(null);
    expect(fixture.componentInstance.config).toBeUndefined();
    widgetsOfView.next([blank(), blank()]);
    widgetsOfView.next([blank()]);
    expect(fixture.componentInstance.config).toBeUndefined();
  });

  it('offers no set-up where the view has no such widget', () => {
    widgetsOfView.next([blank()]);
    fixture.detectChanges();
    expect(el.querySelector('.sl-empty')).toBeNull();
  });
});

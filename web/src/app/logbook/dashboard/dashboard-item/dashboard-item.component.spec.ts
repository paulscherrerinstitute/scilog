import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { ActivatedRoute, RouterModule, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { BehaviorSubject } from 'rxjs';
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
        { provide: ViewsService, useValue: { currentWidgetConfigs: widgetsOfView } },
        { provide: MatDialog, useValue: { open: () => ({}) } },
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
});

describe('DashboardItemComponent opened from a link to an entry', () => {
  let fixture: ComponentFixture<DashboardItemComponent>;
  let widgetsOfView: BehaviorSubject<WidgetConfig[]>;

  const widget = (type: string, title: string): WidgetConfig => ({
    x: 0,
    y: 0,
    cols: 1,
    rows: 1,
    config: { general: { type, title }, filter: {}, view: {} },
  });

  const open = (id: string) => {
    widgetsOfView = new BehaviorSubject<WidgetConfig[]>([]);
    TestBed.configureTestingModule({
      imports: [DashboardItemComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: new BehaviorSubject(convertToParamMap({ id, entry: 'entry-1' })),
          },
        },
        { provide: ViewsService, useValue: { currentWidgetConfigs: widgetsOfView } },
        { provide: MatDialog, useValue: { open: () => ({}) } },
      ],
    });
    TestBed.overrideComponent(DashboardItemComponent, { set: { template: '' } });
    fixture = TestBed.createComponent(DashboardItemComponent);
    fixture.detectChanges();
    return fixture.componentInstance;
  };

  it('opens the feed of this view when the link names another kind of widget', () => {
    const item = open('1');
    widgetsOfView.next([
      widget('tasks', 'Tasks'),
      widget('chat', 'Chat'),
      widget('logbook', 'Feed'),
    ]);
    expect(item.configIndex).toBe(2);
    expect(item.config.general.title).toBe('Feed');
  });

  it('opens the feed of this view when the link names a widget it does not have', () => {
    const item = open('5');
    widgetsOfView.next([widget('logbook', 'Feed'), widget('tasks', 'Tasks')]);
    expect(item.configIndex).toBe(0);
    expect(item.config.general.title).toBe('Feed');
  });

  it('keeps to the feed the link names', () => {
    const item = open('1');
    widgetsOfView.next([widget('logbook', 'First'), widget('logbook', 'Second')]);
    expect(item.configIndex).toBe(1);
    expect(item.config.general.title).toBe('Second');
  });
});

import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { ActivatedRoute, RouterModule, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { BehaviorSubject } from 'rxjs';
import { WidgetConfig } from '@model/config';
import { DashboardItemComponent } from './dashboard-item.component';
import { ViewsService } from '@shared/views.service';
import { ViewsServiceMock } from '../../../logbook/widgets/logbook-item/logbook-item.component.spec';

describe('DashboardItemComponent', () => {
  let component: DashboardItemComponent;
  let fixture: ComponentFixture<DashboardItemComponent>;
  let viewsSpy: any;
  viewsSpy = jasmine.createSpyObj('ViewsService', ['getLogbookViews']);

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: ViewsService, useClass: ViewsServiceMock }],
      imports: [MatDialogModule, RouterTestingModule, DashboardItemComponent],
    }).compileComponents();
  }));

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

describe('DashboardItemComponent and a link to an entry', () => {
  const widget = (type: string): WidgetConfig => ({
    x: 0,
    y: 0,
    cols: 1,
    rows: 1,
    config: { general: { type, title: type }, filter: {}, view: {} },
  });
  let widgetsOfView: BehaviorSubject<WidgetConfig[]>;
  let openView: jasmine.Spy;

  const open = (params: Record<string, string>) => {
    widgetsOfView = new BehaviorSubject<WidgetConfig[]>(null);
    openView = jasmine.createSpy('openView');
    TestBed.overrideComponent(DashboardItemComponent, { set: { template: '', imports: [] } });
    TestBed.configureTestingModule({
      imports: [DashboardItemComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: new BehaviorSubject(convertToParamMap(params)) },
        },
        { provide: ViewsService, useValue: { currentWidgetConfigs: widgetsOfView, openView } },
        { provide: MatDialog, useValue: {} },
      ],
    });
    const fixture = TestBed.createComponent(DashboardItemComponent);
    fixture.detectChanges();
    return fixture.componentInstance;
  };

  it('opens the view the link is from', () => {
    open({ id: '1', view: 'abc', entry: 'x' });
    expect(openView).toHaveBeenCalledOnceWith('abc');
  });

  it('shows a logbook where the view of the reader has something else', () => {
    const component = open({ id: '0', view: 'abc', entry: 'x' });
    widgetsOfView.next([widget('tasks'), widget('logbook')]);
    expect(component.configIndex).toBe(1);
    expect(component.config.general.type).toBe('logbook');
  });

  it('keeps to the widget of the address without an entry', () => {
    const component = open({ id: '0' });
    widgetsOfView.next([widget('tasks'), widget('logbook')]);
    expect(component.configIndex).toBe(0);
    expect(openView).not.toHaveBeenCalled();
  });
});

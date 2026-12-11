import type { Mock, MockInstance } from 'vitest';
import { ChangeDetectionStrategy, Component, Input, forwardRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { ActivatedRoute, ParamMap, RouterModule, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { BehaviorSubject, EMPTY, Subscription } from 'rxjs';
import { WidgetConfig, WidgetItemConfig } from '@model/config';
import { Views } from '@model/views';
import { LogbookItemComponent } from '../../widgets/logbook-item/logbook-item.component';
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

  it('warns on leaving the page of one widget while the layout is not saved yet', () => {
    const views = TestBed.inject(ViewsService) as unknown as { layoutUnsaved: boolean };
    views.layoutUnsaved = true;
    expect(component.canDeactivate()).toBe(false);
    views.layoutUnsaved = false;
    expect(component.canDeactivate()).toBe(true);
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
          useValue: {
            currentWidgetConfigs: widgetsOfView,
            guardViewChange: () => new Subscription(),
          },
        },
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

describe('DashboardItemComponent as a page of its own', () => {
  @Component({
    changeDetection: ChangeDetectionStrategy.Eager,
    selector: 'app-logbook-item',
    template: '',
    providers: [
      { provide: LogbookItemComponent, useExisting: forwardRef(() => FeedStubComponent) },
    ],
  })
  class FeedStubComponent {
    @Input() config: WidgetItemConfig;
    @Input() configIndex: number;
    unsent = false;
    hasUnsent = () => this.unsent;
  }

  const widget = (type: string, readonly = false): WidgetConfig => ({
    x: 0,
    y: 0,
    cols: 1,
    rows: 1,
    config: { general: { type, title: type, readonly }, filter: {}, view: {} },
  });
  const viewOf = (...widgets: WidgetConfig[]): Views => ({
    name: 'Next',
    configuration: { widgetConfig: widgets, isTemplate: false },
  });

  let fixture: ComponentFixture<DashboardItemComponent>;
  let params: BehaviorSubject<ParamMap>;
  let allowsView: (next: Views) => boolean;
  let layoutUnsaved: boolean;
  let ask: MockInstance;
  let dialog: { open: Mock };
  const feed = () =>
    fixture.debugElement.query(By.directive(FeedStubComponent))
      .componentInstance as FeedStubComponent;

  beforeEach(() => {
    params = new BehaviorSubject(convertToParamMap({ id: '0' }));
    layoutUnsaved = false;
    dialog = { open: vi.fn().mockReturnValue({ afterClosed: () => EMPTY }) };
    ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    TestBed.configureTestingModule({
      imports: [DashboardItemComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { queryParamMap: params } },
        {
          provide: ViewsService,
          useValue: {
            currentWidgetConfigs: new BehaviorSubject([widget('logbook'), widget('logbook')]),
            guardViewChange: (allows: typeof allowsView) => {
              allowsView = allows;
              return new Subscription();
            },
            get layoutUnsaved() {
              return layoutUnsaved;
            },
          },
        },
        { provide: MatDialog, useValue: dialog },
      ],
    }).overrideComponent(DashboardItemComponent, {
      remove: { imports: [LogbookItemComponent] },
      add: { imports: [FeedStubComponent] },
    });
    fixture = TestBed.createComponent(DashboardItemComponent);
    fixture.detectChanges();
  });

  it('gives the next feed a component of its own', () => {
    const first = feed();
    params.next(convertToParamMap({ id: '0', entry: 'x' }));
    fixture.detectChanges();
    expect(feed()).toBe(first);

    params.next(convertToParamMap({ id: '1' }));
    fixture.detectChanges();
    expect(feed()).not.toBe(first);
    expect(feed().configIndex).toBe(1);
  });

  it('warns on going to another widget only for something unsent', () => {
    const page = fixture.componentInstance;
    const to = (query: Record<string, string>) => page.canDeactivate(convertToParamMap(query));
    layoutUnsaved = true;
    expect(page.canDeactivate()).toBe(false);
    expect(to({ id: '1' })).toBe(true);

    layoutUnsaved = false;
    feed().unsent = true;
    expect(page.canDeactivate()).toBe(false);
    expect(to({ id: '1' })).toBe(false);
    expect(to({ id: '0' })).toBe(true);
    expect(to({ id: '0', entry: 'x' })).toBe(true);
    expect(to({})).toBe(true);
  });

  it.each([
    ['another widget', viewOf(widget('tasks'), widget('logbook'))],
    ['a feed without an entry box', viewOf(widget('logbook', true))],
    ['nothing', viewOf()],
  ])('asks before a view with %s in this place replaces something unsent', (_, next) => {
    expect(allowsView(next)).toBe(true);
    expect(ask).not.toHaveBeenCalled();

    feed().unsent = true;
    expect(allowsView(next)).toBe(false);
    ask.mockReturnValue(true);
    expect(allowsView(next)).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('asks nothing where the next view keeps the entry box, or where the dashboard asks', () => {
    feed().unsent = true;
    expect(allowsView(viewOf(widget('logbook')))).toBe(true);
    fixture.componentInstance.dashboardView = true;
    expect(allowsView(viewOf(widget('tasks')))).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it('lets its preferences know whether something is unsent', () => {
    fixture.componentInstance.openPreferences();
    const { hasUnsent } = dialog.open.mock.calls[0][1].data;
    expect(hasUnsent()).toBe(false);
    feed().unsent = true;
    expect(hasUnsent()).toBe(true);
  });
});

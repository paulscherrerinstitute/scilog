import { LogbookItemComponent } from '../../widgets/logbook-item/logbook-item.component';
import { Component, forwardRef, input, signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { ActivatedRoute, RouterModule, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { TasksService } from '@shared/tasks.service';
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

@Component({
  selector: 'app-logbook-item',
  template: '',
  providers: [{ provide: LogbookItemComponent, useExisting: forwardRef(() => ComposerStub) }],
})
class ComposerStub {
  hasDraft(): boolean {
    return true;
  }
  readonly config = input<WidgetConfig['config']>();
}

describe('DashboardItemComponent and a widget with nothing to show', () => {
  let fixture: ComponentFixture<DashboardItemComponent>;
  let el: HTMLElement;
  let widgetsOfView: WritableSignal<WidgetConfig[]>;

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
    widgetsOfView = signal<WidgetConfig[]>([]);
    TestBed.configureTestingModule({
      imports: [DashboardItemComponent],
      providers: [
        {
          provide: TasksService,
          useValue: {
            tasks: () => [],
            numTasks: () => 0,
            loading: () => false,
            error: () => undefined,
          },
        },
        { provide: LogbookInfoService, useValue: { currentLogbookInfo: of(null) } },
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: new BehaviorSubject(convertToParamMap({})) },
        },
        {
          provide: ViewsService,
          useValue: { widgetConfigs: widgetsOfView, updateWidgetConfig },
        },
        { provide: MatDialog, useValue: { open: () => ({ afterClosed: () => closed }) } },
      ],
    }).overrideComponent(DashboardItemComponent, {
      remove: { imports: [LogbookItemComponent] },
      add: { imports: [ComposerStub] },
    });
    fixture = TestBed.createComponent(DashboardItemComponent);
    fixture.componentRef.setInput('itemIndex', 1);
    fixture.detectChanges();
    el = fixture.nativeElement;
  });

  it('says nothing about the widget while the widgets of the view are on their way', () => {
    expect(el.querySelector('.sl-empty')).toBeNull();
    expect(el.textContent).not.toContain('not set up');
  });

  it('says that the widget is not set up once it is known to have nothing to show', () => {
    widgetsOfView.set([blank(), blank()]);
    fixture.detectChanges();
    expect(el.querySelector('.sl-empty__title').textContent).toBe('This widget is not set up yet');
    expect(el.querySelector('.sl-empty button').textContent.trim()).toBe('Set up widget');
  });

  it('offers no set-up where the view has no such widget', () => {
    widgetsOfView.set([blank()]);
    fixture.detectChanges();
    expect(el.querySelector('.sl-empty')).toBeNull();
  });

  it.each(['tasks', 'chat'] as const)('only guards a %s widget with a draft', (type) => {
    const widget = blank();
    widget.config.general.type = type;
    widgetsOfView.set([blank(), widget]);
    fixture.detectChanges();
    const field = el.querySelector<HTMLInputElement | HTMLTextAreaElement>('input,textarea');
    const check = (value: string, dirty: boolean): void => {
      field.value = value;
      field.dispatchEvent(new Event('input'));
      expect(fixture.componentInstance.canDeactivate()).toBe(!dirty);
    };
    check('  ', false);
    check('unfinished', true);
    check('', false);
  });

  it.each([
    { targetId: 'first', draft: true, confirm: false, apply: true },
    { targetId: 'second', draft: false, confirm: false, apply: true },
    { targetId: 'second', draft: true, confirm: false, apply: false },
    { targetId: 'second', draft: true, confirm: true, apply: true },
  ])(
    'checks for draft loss before changing destinations %o',
    ({ targetId, draft, confirm, apply }) => {
      const book = blank();
      book.config.general.type = 'logbook';
      book.config.filter.targetId = 'first';
      widgetsOfView.set([blank(), book]);
      fixture.detectChanges();
      vi.spyOn(ComposerStub.prototype, 'hasDraft').mockReturnValue(draft);
      expect(fixture.componentInstance.canDeactivate()).toBe(!draft);
      const prompt = vi.spyOn(window, 'confirm').mockReturnValue(confirm);
      fixture.componentInstance.openPreferences();
      const edited = { ...book.config, filter: { targetId } };
      closed.next(edited);
      expect(prompt).toHaveBeenCalledTimes(draft && targetId !== 'first' ? 1 : 0);
      if (apply) expect(updateWidgetConfig).toHaveBeenCalledExactlyOnceWith(edited, 1);
      else expect(updateWidgetConfig).not.toHaveBeenCalled();
    },
  );

  it('keeps a composer for settings edits but never retargets a draft', () => {
    const show = (targetId: string): Element => {
      const book = blank();
      book.config.general.type = 'logbook';
      book.config.filter.targetId = targetId;
      widgetsOfView.set([blank(), book]);
      fixture.detectChanges();
      return el.querySelector('app-logbook-item');
    };
    const original = show('first');
    expect(original).not.toBeNull();
    expect(show('first')).toBe(original);
    expect(show('other')).not.toBe(original);
  });

  it('clears an existing widget while switching views and when the index disappears', () => {
    widgetsOfView.set([blank(), blank()]);
    expect(fixture.componentInstance.config).toBeDefined();
    widgetsOfView.set([]);
    expect(fixture.componentInstance.config).toBeUndefined();
    widgetsOfView.set([blank(), blank()]);
    widgetsOfView.set([blank()]);
    expect(fixture.componentInstance.config).toBeUndefined();
  });

  it('ignores preferences from a previous view at the same index', () => {
    widgetsOfView.set([blank(), blank()]);
    fixture.componentInstance.openPreferences();
    const replacement = blank();
    widgetsOfView.set([blank(), replacement]);
    const edited = blank().config;
    edited.general.type = 'logbook';
    edited.general.title = 'Updated widget';
    closed.next(edited);
    closed.complete();
    expect(updateWidgetConfig).not.toHaveBeenCalled();
    expect(fixture.componentInstance.config).toBe(replacement.config);
  });

  it('applies preferences once for the current widget and unsubscribes on destruction', () => {
    widgetsOfView.set([blank(), blank()]);
    fixture.componentInstance.openPreferences();
    const edited = blank().config;
    edited.general.type = 'logbook';
    edited.general.title = 'Updated widget';
    closed.next(edited);
    closed.complete();
    expect(updateWidgetConfig).toHaveBeenCalledExactlyOnceWith(edited, 1);
    closed = new Subject();
    fixture.componentInstance.openPreferences();
    fixture.destroy();
    expect(closed.observed).toBe(false);
  });
});

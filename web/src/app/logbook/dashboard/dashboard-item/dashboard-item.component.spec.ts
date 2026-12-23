import { UserPreferencesService } from '@shared/user-preferences.service';
import { LogbookItemComponent } from '../../widgets/logbook-item/logbook-item.component';
import { Component, forwardRef, input, signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { RouterTestingModule } from '@angular/router/testing';
import { of, Subject } from 'rxjs';
import { DashboardState } from '@shared/dashboard-state';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { TagSuggestions } from '@shared/tag-suggestions';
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
      providers: [DashboardState, { provide: ViewsService, useClass: ViewsServiceMock }],
      imports: [MatDialogModule, RouterTestingModule, DashboardItemComponent],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(DashboardItemComponent);
    fixture.componentRef.setInput('widgetId', 'missing');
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
  readonly widgetId = input<string>();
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
  const blank = (id = 'target'): WidgetConfig => ({
    id,
    config: { general: { type: null, title: '' }, filter: {}, view: {} },
  });

  beforeEach(() => {
    closed = new Subject();
    updateWidgetConfig.mockClear();
    widgetsOfView = signal<WidgetConfig[]>([]);
    TestBed.configureTestingModule({
      imports: [DashboardItemComponent],
      providers: [
        DashboardState,
        { provide: UserPreferencesService, useValue: { userInfo: {} } },
        { provide: TagSuggestions, useValue: { names: () => [] } },
        {
          provide: TasksService,
          useValue: {
            tasks: () => [],
            numTasks: () => 0,
            hierarchy: () => ({ byId: new Map(), children: new Map(), order: new Map() }),
            sections: () => [],
            sortedTags: () => [],
            loadError: () => '',
          },
        },
        { provide: LogbookInfoService, useValue: { currentLogbookInfo: of({ id: 'book' }) } },
        {
          provide: ViewsService,
          useValue: { dashboardPanels: widgetsOfView, updateWidgetConfig },
        },
        { provide: MatDialog, useValue: { open: () => ({ afterClosed: () => closed }) } },
      ],
    }).overrideComponent(DashboardItemComponent, {
      remove: { imports: [LogbookItemComponent] },
      add: { imports: [ComposerStub] },
    });
    fixture = TestBed.createComponent(DashboardItemComponent);
    fixture.componentRef.setInput('widgetId', 'target');
    fixture.detectChanges();
    el = fixture.nativeElement;
  });

  it('says nothing about the widget while the widgets of the view are on their way', () => {
    expect(el.querySelector('.sl-empty')).toBeNull();
    expect(el.textContent).not.toContain('not set up');
  });

  it('says that the widget is not set up once it is known to have nothing to show', () => {
    widgetsOfView.set([blank('other'), blank()]);
    fixture.detectChanges();
    expect(el.querySelector('.sl-empty__title').textContent).toBe('This widget is not set up yet');
    expect(el.querySelector('.sl-empty button').textContent.trim()).toBe('Set up widget');
  });

  it('offers no set-up where the view has no such widget', () => {
    widgetsOfView.set([blank('other')]);
    fixture.detectChanges();
    expect(el.querySelector('.sl-empty')).toBeNull();
  });

  it('shows one task title with a collapse action only on desktop', () => {
    const widget = blank();
    widget.config.general.type = 'tasks';
    widget.config.general.title = 'Beamline';
    widgetsOfView.set([blank('other'), widget]);
    fixture.detectChanges();
    expect(el.querySelector('app-task-toolbar h2').textContent).toBe('Beamline');
    expect(el.querySelector('[aria-label="Collapse Tasks"]')).toBeTruthy();
    fixture.componentRef.setInput('mobilePage', true);
    fixture.detectChanges();
    expect(el.querySelectorAll('h2')).toHaveLength(1);
    expect(el.querySelector('[aria-label="Collapse Tasks"]')).toBeNull();
  });

  it.each(['tasks', 'chat'] as const)('only guards a %s widget with a draft', (type) => {
    const widget = blank();
    widget.config.general.type = type;
    widgetsOfView.set([blank('other'), widget]);
    fixture.detectChanges();
    if (type === 'tasks') {
      el.querySelector<HTMLButtonElement>('.add-task-trigger').click();
      fixture.detectChanges();
    }
    const field = el.querySelector<HTMLInputElement | HTMLTextAreaElement>('input,textarea');
    const check = (value: string, dirty: boolean): void => {
      field.value = value;
      field.dispatchEvent(new Event('input'));
      expect(fixture.componentInstance.hasDraft()).toBe(dirty);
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
      widgetsOfView.set([blank('other'), book]);
      fixture.detectChanges();
      vi.spyOn(ComposerStub.prototype, 'hasDraft').mockReturnValue(draft);
      expect(fixture.componentInstance.hasDraft()).toBe(draft);
      const prompt = vi.spyOn(window, 'confirm').mockReturnValue(confirm);
      fixture.componentInstance.openPreferences();
      const edited = { ...book.config, filter: { targetId } };
      closed.next(edited);
      expect(prompt).toHaveBeenCalledTimes(draft && targetId !== 'first' ? 1 : 0);
      if (apply) expect(updateWidgetConfig).toHaveBeenCalledExactlyOnceWith(edited, book.id);
      else expect(updateWidgetConfig).not.toHaveBeenCalled();
    },
  );

  it.each([
    { what: 'another type', general: { type: 'tasks', title: 'Book' } },
    { what: 'a read-only feed', general: { type: 'logbook', title: 'Book', readonly: true } },
  ])('asks before $what takes the entry box away with a draft', ({ general }) => {
    const book = blank();
    book.config.general.type = 'logbook';
    widgetsOfView.set([blank('other'), book]);
    fixture.detectChanges();
    vi.spyOn(ComposerStub.prototype, 'hasDraft').mockReturnValue(true);
    const prompt = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fixture.componentInstance.openPreferences();
    closed.next({ ...book.config, general });
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(updateWidgetConfig).not.toHaveBeenCalled();
  });

  it('keeps a composer for settings edits but never retargets a draft', () => {
    const show = (targetId: string): Element => {
      const book = blank();
      book.config.general.type = 'logbook';
      book.config.filter.targetId = targetId;
      widgetsOfView.set([blank('other'), book]);
      fixture.detectChanges();
      return el.querySelector('app-logbook-item');
    };
    const original = show('first');
    expect(original).not.toBeNull();
    expect(show('first')).toBe(original);
    expect(show('other')).not.toBe(original);
  });

  it('clears an existing widget while switching views and when its ID disappears', () => {
    widgetsOfView.set([blank('other'), blank()]);
    expect(fixture.componentInstance.config()).toBeDefined();
    widgetsOfView.set([]);
    expect(fixture.componentInstance.config()).toBeUndefined();
    widgetsOfView.set([blank('other'), blank()]);
    widgetsOfView.set([blank('other')]);
    expect(fixture.componentInstance.config()).toBeUndefined();
  });

  it('ignores preferences from a previous view with the same ID', () => {
    widgetsOfView.set([blank('other'), blank()]);
    fixture.componentInstance.openPreferences();
    const replacement = blank();
    widgetsOfView.set([blank('other'), replacement]);
    const edited = blank().config;
    edited.general.type = 'logbook';
    edited.general.title = 'Updated widget';
    closed.next(edited);
    closed.complete();
    expect(updateWidgetConfig).not.toHaveBeenCalled();
    expect(fixture.componentInstance.config()).toBe(replacement.config);
  });

  it('applies preferences once for the current widget and unsubscribes on destruction', () => {
    widgetsOfView.set([blank('other'), blank()]);
    fixture.componentInstance.openPreferences();
    const edited = blank().config;
    edited.general.type = 'logbook';
    edited.general.title = 'Updated widget';
    closed.next(edited);
    closed.complete();
    expect(updateWidgetConfig).toHaveBeenCalledExactlyOnceWith(edited, 'target');
    closed = new Subject();
    fixture.componentInstance.openPreferences();
    fixture.destroy();
    expect(closed.observed).toBe(false);
  });
});

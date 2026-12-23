import {
  ComponentFixture,
  TestBed,
  waitForAsync,
  fakeAsync,
  flushMicrotasks,
  tick,
} from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialogModule, MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { LogbookItemComponent } from './logbook-item.component';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { ChangeStreamService } from '@shared/change-stream.service';
import { AddContentService } from '@shared/add-content.service';
import { ViewsService } from '@shared/views.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { SnackbarService } from '@shared/snackbar.service';
import { ActivatedRoute, Params } from '@angular/router';
import { Observable, BehaviorSubject, Subject } from 'rxjs';
import { of } from 'rxjs';
import { ParamMap } from '@angular/router';
import { WidgetConfig } from '@model/config';
import { Views } from '@model/views';
import { Logbooks } from '@model/logbooks';
import { Datasource } from 'ngx-ui-scroll';
import { ChangeStreamNotification } from '@shared/changestreamnotification.model';
import { LogbookDataService } from '@shared/remote-data.service';
import { LogbookScrollService } from '@shared/logbook-scroll.service';
import { AppConfigService } from 'src/app/app-config.service';
import { Component, Renderer2, ChangeDetectionStrategy } from '@angular/core';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { CKEditorModule } from '@ckeditor/ckeditor5-angular';

class ChangeStreamServiceMock {}

class AddContentServiceMock {
  currentMessage = of({});
}

class LogbookInfoServiceMock {
  getLogbookInfo(id: string) {
    return;
  }
  logbookInfo = {
    accessGroups: [],
    ownerGroup: 'p12345',
  };
}

const getConfig = () => ({});

export class ViewsServiceMock {
  widgetConfigs: WidgetConfig[] = [];
  private widgetConfigSource = new BehaviorSubject(this.widgetConfigs);
  public currentWidgetConfigs: Observable<WidgetConfig[]>;
  public views: Views[] = [];
  private _currentView: Views = null;
  personalViewIndex: number = null;
  private currentLogbook: Logbooks = null;

  defaultConfig: WidgetConfig[];
  constructor() {
    console.log('using mocking class');

    this.defaultConfig = [
      {
        cols: 1,
        rows: 4,
        y: 0,
        x: 0,
        config: {
          general: {
            type: 'tasks',
            title: 'Tasks',
          },
          filter: {},
          view: {},
        },
      },
      {
        cols: 2,
        rows: 4,
        y: 0,
        x: 1,
        config: {
          general: {
            type: 'logbook',
            title: 'Logbook view',
          },
          filter: {
            targetId: null,
            additionalLogbooks: [],
            tags: [],
          },
          view: {
            order: ['defaultOrder ASC'],
            hideMetadata: false,
            showSnippetHeader: false,
          },
        },
      },
    ];
    this.currentWidgetConfigs = of(this.defaultConfig);
    this.widgetConfigSource.next(this.defaultConfig);
  }
}

class SnackbarServiceMock {}

class DatasourceMock {
  adapter: any;
  get: any;
  settings: any;
  constructor() {
    this.adapter = new DatasourceAdapterMock();
  }
}

class DatasourceAdapterMock {
  bof: boolean;
  eof: boolean;
  constructor() {}
  check() {}
  append() {}
}

export class QueryParams implements ParamMap {
  readonly keys: string[] = [];
  private params = new Map();

  set(name: string, value: string) {
    this.keys.push(name);
    this.params.set(name, value);
  }

  get(name: string): string | null {
    return this.has(name) ? this.params.get(name) : null;
  }

  has(name: string): boolean {
    return this.params.has(name);
  }

  getAll(name: string): string[] {
    return this.params.has(name) ? [this.params.get(name)] : [];
  }
}

describe('LogbookItemComponent', () => {
  let views: ViewsServiceMock;
  let component: LogbookItemComponent;
  let fixture: ComponentFixture<LogbookItemComponent>;
  const queryParams = new QueryParams();
  queryParams.set('type', '?');
  let viewsSpy: any;
  let logbookItemDataServiceSpy: any;
  let scrollServiceSpy: any;
  let defaultConfig: WidgetConfig[] = [
    {
      cols: 1,
      rows: 4,
      y: 0,
      x: 0,
      config: {
        general: {
          type: 'tasks',
          title: 'Tasks',
        },
        filter: {},
        view: {},
      },
    },
    {
      cols: 2,
      rows: 4,
      y: 0,
      x: 1,
      config: {
        general: {
          type: 'logbook',
          title: 'Logbook view',
        },
        filter: {
          targetId: '12345parentID',
          additionalLogbooks: [],
          tags: [],
        },
        view: {
          order: ['defaultOrder ASC'],
          hideMetadata: false,
          showSnippetHeader: false,
        },
      },
    },
  ];

  @Component({
    changeDetection: ChangeDetectionStrategy.Eager,
    // eslint-disable-next-line @angular-eslint/component-selector
    selector: 'ckeditor',
    template: '',
  })
  class CKEditorStubComponent {}

  const address = new BehaviorSubject<Params>({ id: '1234' });
  const activatedRouteMock = {
    parent: { url: of(queryParams) },
    snapshot: { queryParams: { id: '1234' } },
    queryParams: address,
  };
  beforeEach(waitForAsync(() => {
    address.next({ id: '1234' });
    viewsSpy = jasmine.createSpyObj('ViewsService', ['getLogbookViews']);

    logbookItemDataServiceSpy = jasmine.createSpyObj('LogbookItemDataService', [
      'uploadParagraph',
      'getCount',
    ]);
    scrollServiceSpy = jasmine.createSpyObj('LogbookScrollService', [
      'initialize',
      'updateViewportEstimate',
      'remove',
      'appendToEOF',
      'relax',
      'prependToBOF',
      'goToSnippetIndex',
    ]);
    scrollServiceSpy.appendToEOF.and.returnValue(of({}));

    TestBed.configureTestingModule({
      imports: [MatDialogModule, BrowserAnimationsModule, LogbookItemComponent],
      providers: [
        MatSnackBarModule,
        { provide: MAT_DIALOG_DATA, useValue: {} },
        { provide: MatDialogRef, useValue: {} },
        { provide: ChangeStreamService, useClass: ChangeStreamServiceMock },
        { provide: AddContentService, useClass: AddContentServiceMock },
        { provide: LogbookInfoService, useClass: LogbookInfoServiceMock },
        { provide: ViewsService, useValue: viewsSpy },
        { provide: SnackbarService, useClass: SnackbarServiceMock },
        { provide: ActivatedRoute, useValue: activatedRouteMock },
        { provide: Datasource, useClass: DatasourceMock },
        { provide: LogbookDataService, useValue: logbookItemDataServiceSpy },
        { provide: LogbookScrollService, useValue: scrollServiceSpy },
        { provide: AppConfigService, useValue: { getConfig } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })
      .overrideComponent(LogbookItemComponent, {
        add: { imports: [CKEditorStubComponent] },
        remove: { imports: [CKEditorModule] },
      })
      .compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(LogbookItemComponent);
    component = fixture.componentInstance;
    component['views'].currentWidgetConfigs = of(defaultConfig);
    component.config = defaultConfig[1].config;
    component.configIndex = 1;
    component.logbookCount = 10;
    component['renderer'] = { setStyle: () => true } as unknown as Renderer2;
    window.innerWidth = 2000;
    fixture.detectChanges();
    // views = TestBed.get(ViewsService);
  });

  it('should create', () => {
    // component['views'].currentView.subscribe((data)=>{
    //   console.log(data);
    // })
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  // PARSENOTIFICATION
  it('should parse new update notification', () => {
    spyOn(component['logbookScrollService'], 'updateViewportEstimate');
    let notificationMock: ChangeStreamNotification[] = [
      { operationType: 'update', content: { id: '123' } },
    ];
    component.parseNotification(notificationMock[0]);
    expect(component['logbookScrollService'].updateViewportEstimate).toHaveBeenCalledTimes(1);
  });

  it('does not publish the editor object graph to the console', () => {
    const log = spyOn(console, 'log');
    const editable = { parentElement: { insertBefore: jasmine.createSpy('insertBefore') } };
    const repository = {};
    const plugins = { get: () => repository };
    const editor = {
      plugins,
      ui: {
        componentFactory: { names: () => [] },
        getEditableElement: () => editable,
        view: { toolbar: { element: {} } },
      },
      editing: { view: { focus: () => {} } },
    };
    component.onEditorReady(editor);
    expect(log.calls.allArgs().some((args) => args.includes(plugins))).toBeFalse();
    expect(repository['createUploadAdapter']).toEqual(jasmine.any(Function));
  });

  it('does not publish rendered components during a live insertion', async () => {
    const log = spyOn(console, 'log');
    const children = [
      { snippet: { id: 'first', defaultOrder: 1 } },
      { snippet: { id: 'last', defaultOrder: 3 } },
    ];
    spyOn(component.childSnippets, 'toArray').and.returnValue(children as any);
    spyOn(component['logbookScrollService'], 'appendToEOF').and.resolveTo();
    component.forceScrollToEnd = false;
    await component.parseNotification({
      operationType: 'insert',
      content: {
        id: 'new',
        parentId: '12345parentID',
        snippetType: 'paragraph',
        linkType: 'paragraph',
        defaultOrder: 2,
        textcontent: 'new',
      },
    });
    expect(log.calls.allArgs().some((args) => args.includes(children))).toBeFalse();
    expect(component['logbookScrollService'].appendToEOF).toHaveBeenCalled();
  });

  it('should parse new paragraph insert notification', () => {
    spyOn(component['logbookScrollService'], 'appendToEOF');
    let notificationMock: ChangeStreamNotification[] = [
      {
        operationType: 'insert',
        content: {
          id: '123',
          parentId: '12345parentID',
          snippetType: 'paragraph',
          textcontent: 'dummy text',
          linkType: 'paragraph',
        },
      },
    ];
    component.parseNotification(notificationMock[0]);
    expect(component['logbookScrollService'].appendToEOF).toHaveBeenCalledTimes(1);
  });

  it('should not append paragraph if parentID does not match', () => {
    spyOn(component['logbookScrollService'], 'appendToEOF');
    let notificationMock: ChangeStreamNotification[] = [
      {
        operationType: 'insert',
        content: {
          id: '123',
          parentId: 'wrongparentID',
          snippetType: 'paragraph',
          textcontent: 'dummy text',
          linkType: 'paragraph',
        },
      },
    ];
    component.parseNotification(notificationMock[0]);
    expect(component['logbookScrollService'].appendToEOF).toHaveBeenCalledTimes(0);
  });

  it('should append paragraph with tags', () => {
    spyOn(component['logbookScrollService'], 'appendToEOF');
    spyOn(component['tagService'], 'addTags');
    let notificationMock: ChangeStreamNotification[] = [
      {
        operationType: 'insert',
        content: {
          id: '123',
          parentId: '12345parentID',
          snippetType: 'paragraph',
          textcontent: 'dummy text',
          tags: ['alignment'],
          linkType: 'paragraph',
        },
      },
    ];
    component.parseNotification(notificationMock[0]);
    // expect(component["tagService"].addTags).toHaveBeenCalledTimes(1);
    expect(component['logbookScrollService'].appendToEOF).toHaveBeenCalledTimes(1);
  });

  it('should not append paragraph without content', () => {
    spyOn(component['logbookScrollService'], 'appendToEOF');
    spyOn(component['logbookScrollService'], 'prependToBOF');
    let notificationMock: ChangeStreamNotification[] = [{ operationType: 'insert', content: {} }];
    component.parseNotification(notificationMock[0]);
    expect(component['logbookScrollService'].appendToEOF).toHaveBeenCalledTimes(0);
    expect(component['logbookScrollService'].prependToBOF).toHaveBeenCalledTimes(0);
  });

  it('should parse new image insert notification', () => {
    spyOn(component['logbookScrollService'], 'appendToEOF');

    let notificationMock: ChangeStreamNotification[] = [
      {
        operationType: 'insert',
        content: { id: '123', snippetType: 'image', tags: [], linkType: 'paragraph' },
      },
    ];

    component.parseNotification(notificationMock[0]);
    expect(component['logbookScrollService'].appendToEOF).toHaveBeenCalledTimes(0);
  });

  it('waits for a reply to render before attaching its quote, without duplicates', fakeAsync(() => {
    const stream = new Subject<ChangeStreamNotification>();
    component['notificationService'].getNotification = () => stream;
    const scroll = component['logbookScrollService'];
    spyOn(scroll, 'relax').and.resolveTo();
    component.childSnippets.reset([]);
    let finishAppend: () => void;
    const reply = {
      parentId: component.config.filter.targetId,
      id: 'reply',
      snippetType: 'paragraph',
      linkType: 'paragraph',
      subsnippets: [],
    };
    spyOn(scroll, 'appendToEOF').and.callFake(
      () =>
        new Promise<void>((resolve) => {
          finishAppend = () => {
            component.childSnippets.reset([{ snippet: reply } as any]);
            resolve();
          };
        }),
    );
    component.startNotificationManager();
    stream.next({ operationType: 'insert', id: reply.id, content: reply });
    const quote = { id: 'quote', parentId: reply.id, snippetType: 'paragraph', linkType: 'quote' };
    stream.next({ operationType: 'insert', id: quote.id, content: quote });
    stream.next({ operationType: 'insert', id: quote.id, content: quote });
    expect(scroll.relax).not.toHaveBeenCalled();
    finishAppend();
    flushMicrotasks();
    expect(reply.subsnippets).toEqual([quote]);
  }));

  it('attaches an early quote once, with updates and buffered deletion applied', fakeAsync(() => {
    const stream = new Subject<ChangeStreamNotification>();
    component['notificationService'].getNotification = () => stream;
    spyOn(component['logbookScrollService'], 'relax').and.resolveTo();
    const append = spyOn(component['logbookScrollService'], 'appendToEOF').and.resolveTo();
    component.childSnippets.reset([]);
    component.startNotificationManager();
    const child = {
      id: 'quote',
      parentId: 'reply',
      snippetType: 'paragraph',
      linkType: 'quote',
      textcontent: 'v1',
    };
    stream.next({ operationType: 'insert', id: child.id, content: child });
    stream.next({ operationType: 'update', id: child.id, content: { textcontent: 'v2' } });
    stream.next({ operationType: 'insert', id: child.id, content: { ...child } });
    stream.next({ operationType: 'insert', id: 'deleted', content: { ...child, id: 'deleted' } });
    stream.next({ operationType: 'update', id: 'deleted', content: { deleted: true } });
    const parent = {
      id: 'reply',
      parentId: component.config.filter.targetId,
      snippetType: 'paragraph',
      linkType: 'paragraph',
      subsnippets: [],
    };
    stream.next({ operationType: 'insert', id: parent.id, content: parent });
    flushMicrotasks();
    expect(append).toHaveBeenCalledOnceWith(parent);
    expect(parent.subsnippets).toEqual([
      jasmine.objectContaining({ id: 'quote', textcontent: 'v2' }),
    ]);
    expect(component['pendingSubsnippets'].size).toBe(0);
  }));

  it('caps early children at 50 and expires them after five seconds without more notifications', fakeAsync(() => {
    spyOn(component['logbookScrollService'], 'relax').and.resolveTo();
    component.childSnippets.reset([]);
    const insert = (id: string) =>
      component.parseNotification({
        operationType: 'insert',
        id,
        content: {
          id,
          parentId: 'missing',
          snippetType: 'paragraph',
          linkType: 'comment',
        },
      });
    for (let index = 0; index < 50; index++) void insert(`child-${index}`);
    flushMicrotasks();
    tick(1000);
    void insert('newest');
    flushMicrotasks();
    expect(component['pendingSubsnippets'].size).toBe(50);
    expect(component['pendingSubsnippets'].has('child-0')).toBeFalse();
    tick(3999);
    expect(component['pendingSubsnippets'].size).toBe(50);
    void insert('child-1'); // Duplicate delivery must not extend retention.
    flushMicrotasks();
    tick(1);
    expect([...component['pendingSubsnippets'].keys()]).toEqual(['newest']);
    tick(1000);
    expect(component['pendingSubsnippets'].size).toBe(0);
  }));

  it('clears pending children and their timers on view change and destruction', fakeAsync(() => {
    const configs = new Subject<WidgetConfig[]>();
    component['views'].currentWidgetConfigs = configs;
    spyOn(component, 'startNotificationManager');
    logbookItemDataServiceSpy.getCount.and.resolveTo({ count: 0 });
    component.updateViewSubscription();
    const remove = spyOn<any>(component, 'removePendingSubsnippet').and.callThrough();
    component['bufferSubsnippet']({ id: 'old', parentId: 'missing' });
    configs.next(defaultConfig);
    flushMicrotasks();
    expect(component['pendingSubsnippets'].size).toBe(0);
    component['bufferSubsnippet']({ id: 'new', parentId: 'missing' });
    component.ngOnDestroy();
    expect(component['pendingSubsnippets'].size).toBe(0);
    remove.calls.reset();
    tick(5000);
    expect(remove).not.toHaveBeenCalled();
  }));

  it('fetches and attaches a buffered child moved to a rendered parent', async () => {
    spyOn(component['logbookScrollService'], 'relax').and.resolveTo();
    component.childSnippets.reset([]);
    const child = {
      id: 'moving-comment',
      parentId: 'offscreen-parent',
      snippetType: 'paragraph',
      linkType: 'comment',
      textcontent: 'old',
    };
    await component.parseNotification({ operationType: 'insert', id: child.id, content: child });
    const parent = { id: 'rendered-parent', subsnippets: [] };
    component.childSnippets.reset([{ snippet: parent } as any]);
    const savedChild = { ...child, parentId: parent.id, textcontent: 'current' };
    const fetchChild = spyOn(component['logbookItemDataService'], 'getBasesnippet').and.resolveTo(
      savedChild,
    );

    await component.parseNotification({
      operationType: 'update',
      id: child.id,
      content: { parentId: parent.id },
    });

    expect(fetchChild).toHaveBeenCalledOnceWith(child.id);
    expect(parent.subsnippets).toEqual([savedChild]);
    expect(component['pendingSubsnippets'].size).toBe(0);
  });

  it('updates and deletes an offscreen comment after its parent is loaded from the database', async () => {
    spyOn(component['logbookScrollService'], 'relax').and.resolveTo();
    spyOn(component['logbookScrollService'], 'updateViewportEstimate').and.resolveTo();
    component.childSnippets.reset([]);
    const child = {
      id: 'early-comment',
      parentId: 'offscreen-parent',
      snippetType: 'paragraph',
      linkType: 'comment',
      textcontent: 'v1',
      tags: [],
    };
    await component.parseNotification({ operationType: 'insert', id: child.id, content: child });
    // The database supplies a separate copy while the early notification is buffered.
    const renderedChild = { ...child };
    const parent = { id: child.parentId, subsnippets: [renderedChild] };
    component.childSnippets.reset([{ snippet: parent } as any]);
    await component.parseNotification({
      operationType: 'update',
      id: child.id,
      content: { textcontent: 'v2' },
    });
    expect(renderedChild.textcontent).toBe('v2');
    expect(component['pendingSubsnippets'].size).toBe(0);
    await component.parseNotification({
      operationType: 'update',
      id: child.id,
      content: { deleted: true },
    });
    expect(parent.subsnippets).toEqual([]);
  });

  it('serializes two logbook streams and continues after a rejected handler', fakeAsync(() => {
    const first = new Subject<ChangeStreamNotification>();
    const second = new Subject<ChangeStreamNotification>();
    component.config = {
      ...component.config,
      filter: { ...component.config.filter, targetId: 'first', additionalLogbooks: ['second'] },
    };
    const notifications = jasmine
      .createSpy('getNotification')
      .and.callFake((id: string) => (id === 'first' ? first : second));
    component['notificationService'].getNotification = notifications;
    const events: string[] = [];
    let rejectFirst: (error: Error) => void;
    spyOn(console, 'error');
    spyOn(component, 'parseNotification').and.callFake((notification) => {
      events.push(notification.id);
      return notification.id === 'one'
        ? new Promise<void>((_resolve, reject) => {
            rejectFirst = reject;
          })
        : Promise.resolve();
    });
    component.startNotificationManager();
    first.next({ id: 'one' });
    second.next({ id: 'two' });
    first.next({ id: 'three' });
    expect(events).toEqual(['one']);
    rejectFirst(new Error('handler failed'));
    flushMicrotasks();
    expect(events).toEqual(['one', 'two', 'three']);
    expect(console.error).toHaveBeenCalledTimes(1);
    component.ngOnDestroy();
    second.next({ id: 'after-destroy' });
    flushMicrotasks();
    expect(events).toEqual(['one', 'two', 'three']);
  }));

  it('keeps healthy logbook notifications queued when another source errors', fakeAsync(() => {
    const first = new Subject<ChangeStreamNotification>();
    const second = new Subject<ChangeStreamNotification>();
    component.config = {
      ...component.config,
      filter: { ...component.config.filter, targetId: 'first', additionalLogbooks: ['second'] },
    };
    component['notificationService'].getNotification = (id: string) =>
      id === 'first' ? first : second;
    let finishFirst!: () => void;
    const events: string[] = [];
    spyOn(component, 'parseNotification').and.callFake((notification) => {
      events.push(notification.id);
      return notification.id === 'one'
        ? new Promise<void>((resolve) => (finishFirst = resolve))
        : Promise.resolve();
    });
    spyOn(console, 'error');
    component.startNotificationManager();
    first.next({ id: 'one' });
    second.next({ id: 'two' });
    const error = new Error('source failed');
    first.error(error);
    second.next({ id: 'three' });
    expect(events).toEqual(['one']);
    finishFirst();
    flushMicrotasks();
    expect(events).toEqual(['one', 'two', 'three']);
    expect(console.error).toHaveBeenCalledOnceWith(
      'Logbook notification stream failed',
      'first',
      error,
    );
    second.next({ id: 'four' });
    flushMicrotasks();
    expect(events).toEqual(['one', 'two', 'three', 'four']);
  }));

  // FILTER
  it('should not filter comments', () => {
    let notificationMock: ChangeStreamNotification[] = [
      {
        operationType: 'insert',
        content: {
          id: '123',
          parentId: 'wrongID',
          snippetType: 'image',
          tags: [],
          linkType: 'comment',
        },
      },
    ];
    expect(component.applyFilters([notificationMock[0].content]).length).toBe(1);
  });

  describe("the reader's filter", () => {
    const entry = (change = {}) => ({
      id: '123',
      parentId: '12345parentID',
      snippetType: 'paragraph',
      linkType: 'paragraph',
      createdBy: 'mara@psi.ch',
      tags: ['plan', 'S1'],
      textcontent: '<p>The <b>Beam</b> was lost</p>',
      ...change,
    });
    const shown = (change = {}) => component.applyFilters([entry(change)] as any).length === 1;

    beforeEach(() => {
      component['logbookItemDataService'].getCommented = async () => [];
    });

    it('narrows the feed and leaves the view as it is', async () => {
      const start = spyOn(component['logbookScrollService'], 'initialize').and.resolveTo();
      component['feedFilter'].addTag('plan');
      await new Promise((resolve) => setTimeout(resolve));
      expect(start.calls.mostRecent().args[0].filter.reader.tags).toEqual(['plan']);
      expect(defaultConfig[1].config.filter.reader).toBeUndefined();
      component['feedFilter'].clear();
      expect(start.calls.mostRecent().args[0]).toBe(defaultConfig[1].config);
    });

    it('also decides about the entries that arrive', () => {
      spyOn(component['logbookScrollService'], 'initialize').and.resolveTo();
      component['feedFilter'].addTag('plan');
      component['feedFilter'].addAuthor('mara@psi.ch');
      component['feedFilter'].setText('beam LOST');
      expect(shown()).toBeTrue();
      expect(shown({ tags: ['S1'] })).toBeFalse();
      expect(shown({ createdBy: 'bec' })).toBeFalse();
      expect(shown({ textcontent: '<p>The beam is back</p>' })).toBeFalse();
      expect(shown({ linkType: 'comment', tags: [] })).toBeTrue();
    });

    it('tells the reader when it hides the entry they sent', async () => {
      spyOn(component['logbookScrollService'], 'initialize').and.resolveTo();
      const toast = spyOn(component['snackBar'], 'open').and.returnValue({
        onAction: () => of(undefined),
      } as any);
      component['feedFilter'].addTag('other');
      component.forceScrollToEnd = true;
      await component.parseNotification({ operationType: 'insert', content: entry() } as any);
      expect(toast).toHaveBeenCalled();
      expect(component['feedFilter'].active()).toBeFalse();
      expect(component.forceScrollToEnd).toBeFalse();
    });
  });

  it('should not filter quotes', () => {
    let notificationMock: ChangeStreamNotification[] = [
      {
        operationType: 'insert',
        content: {
          id: '123',
          parentId: 'wrongID',
          snippetType: 'image',
          tags: [],
          linkType: 'quote',
        },
      },
    ];
    expect(component.applyFilters([notificationMock[0].content]).length).toBe(1);
  });

  it('should not filter out snippets that have the required tag', () => {
    let configWithTags = {
      general: {
        type: 'logbook',
        title: 'Logbook view',
      },
      filter: {
        targetId: '12345parentID',
        additionalLogbooks: [],
        tags: ['includeTag'],
      },
      view: {
        order: ['defaultOrder ASC'],
        hideMetadata: false,
        showSnippetHeader: false,
      },
    };
    component.config = configWithTags;

    let notificationMock: ChangeStreamNotification[] = [
      {
        operationType: 'insert',
        content: {
          id: '123',
          parentId: '12345parentID',
          snippetType: 'paragraph',
          tags: ['includeTag'],
          linkType: 'paragraphs',
        },
      },
    ];
    expect(component.applyFilters([notificationMock[0].content]).length).toBe(1);
  });

  it('should filter out snippets that dont have the required tag', () => {
    let configWithTags = {
      general: {
        type: 'logbook',
        title: 'Logbook view',
      },
      filter: {
        targetId: '12345parentID',
        additionalLogbooks: [],
        tags: ['includeTag'],
      },
      view: {
        order: ['defaultOrder ASC'],
        hideMetadata: false,
        showSnippetHeader: false,
      },
    };
    component.config = configWithTags;

    let notificationMock: ChangeStreamNotification[] = [
      {
        operationType: 'insert',
        content: {
          id: '123',
          parentId: '12345parentID',
          snippetType: 'paragraph',
          tags: [],
          linkType: 'paragraphs',
        },
      },
    ];
    expect(component.applyFilters([notificationMock[0].content]).length).toBe(0);
  });

  it('should filter out snippets that have the excluded tag', () => {
    let configWithTags = {
      general: {
        type: 'logbook',
        title: 'Logbook view',
      },
      filter: {
        targetId: '12345parentID',
        additionalLogbooks: [],
        tags: ['includeTag'],
        excludeTags: ['notWanted'],
      },
      view: {
        order: ['defaultOrder ASC'],
        hideMetadata: false,
        showSnippetHeader: false,
      },
    };
    component.config = configWithTags;

    let notificationMock: ChangeStreamNotification[] = [
      {
        operationType: 'insert',
        content: {
          id: '123',
          parentId: '12345parentID',
          snippetType: 'paragraph',
          tags: ['notWanted'],
          linkType: 'paragraphs',
        },
      },
    ];
    expect(component.applyFilters([notificationMock[0].content]).length).toBe(0);
  });

  it('should not filter out snippets that dont have the excluded tag', () => {
    let configWithTags = {
      general: {
        type: 'logbook',
        title: 'Logbook view',
      },
      filter: {
        targetId: '12345parentID',
        additionalLogbooks: [],
        tags: ['includeTag'],
        excludeTags: ['notWanted'],
      },
      view: {
        order: ['defaultOrder ASC'],
        hideMetadata: false,
        showSnippetHeader: false,
      },
    };
    component.config = configWithTags;

    let notificationMock: ChangeStreamNotification[] = [
      {
        operationType: 'insert',
        content: {
          id: '123',
          parentId: '12345parentID',
          snippetType: 'paragraph',
          tags: ['includeTag'],
          linkType: 'paragraphs',
        },
      },
    ];
    expect(component.applyFilters([notificationMock[0].content]).length).toBe(1);
  });

  it('should filter paragraphs', () => {
    let notificationMock: ChangeStreamNotification[] = [
      {
        operationType: 'insert',
        content: {
          id: '123',
          parentId: 'wrongID',
          snippetType: 'image',
          tags: [],
          linkType: 'paragraphs',
        },
      },
    ];
    expect(component.applyFilters([notificationMock[0].content]).length).toBe(0);
  });

  it('should submit PATCH message', () => {
    spyOn(component['logbookItemDataService'], 'uploadParagraph');
    spyOn(component, '_preparePatchPayload').and.returnValue(jasmine.any(Object));

    let notificationMock: ChangeStreamNotification = {
      id: '123',
      parentId: 'wrongID',
      snippetType: 'image',
      tags: [],
      linkType: 'paragraphs',
    };
    component['logbookInfo'].logbookInfo = {
      ownerGroup: 'p17301',
      accessGroups: ['any-authenticated-user', 'slscsaxs'],
      isPrivate: false,
      tags: [],
    };
    component.submitContent(notificationMock);
    expect(component._preparePatchPayload).toHaveBeenCalledWith(
      jasmine.any(Object),
      jasmine.any(Object),
    );
    expect(component['logbookItemDataService'].uploadParagraph).toHaveBeenCalledWith(
      jasmine.any(Object),
      jasmine.any(String),
    );
  });

  it('should submit POST message', () => {
    spyOn(component['logbookItemDataService'], 'uploadParagraph');
    spyOn(component, '_preparePostPayload').and.returnValue(jasmine.any(Object));

    let notificationMock: ChangeStreamNotification = {
      parentId: '123546',
      snippetType: 'image',
      tags: [],
      linkType: 'paragraphs',
    };
    component['logbookInfo'].logbookInfo = {
      ownerGroup: 'p17301',
      accessGroups: ['any-authenticated-user', 'slscsaxs'],
      isPrivate: false,
      tags: [],
    };
    component.submitContent(notificationMock);

    expect(component._preparePostPayload).toHaveBeenCalledWith(
      jasmine.any(Object),
      jasmine.any(Object),
    );
    expect(component['logbookItemDataService'].uploadParagraph).toHaveBeenCalledWith(
      jasmine.any(Object),
    );
  });

  it('should prepare payload with correct parameters', () => {
    let referenceEntry = {
      ownerGroup: 'p17301',
      accessGroups: ['slscsaxs', 'any-authenticated-user'],
      isPrivate: false,
      tags: ['alignment'],
    };
    let msg = {
      tags: ['alignment'],
      textcontent: 'my new snippet text',
      files: [],
      isMessage: false,
      linkType: 'paragraph',
    };

    let res = component._preparePatchPayload(referenceEntry, msg);
    // I guess it should only take these variables if they are not defined in the msg...
    expect(res.isPrivate).toEqual(referenceEntry.isPrivate);
    expect(res.tags).toEqual(msg.tags);
    expect(res.files).toEqual([]);
    expect(res.snippetType).toEqual('paragraph');
    expect(res.textcontent).toEqual(msg.textcontent);

    res = component._preparePostPayload(referenceEntry, msg);
    // I guess it should only take these variables if they are not defined in the msg...
    expect(res.accessGroups).toEqual(referenceEntry.accessGroups);
    expect(res.ownerGroup).toEqual(referenceEntry.ownerGroup);
    expect(res.isPrivate).toEqual(referenceEntry.isPrivate);
    expect(res.tags).toEqual(msg.tags);
    expect(res.files).toEqual([]);
    expect(res.snippetType).toEqual('paragraph');
    expect(res.linkType).toEqual(msg.linkType);
    expect(res.textcontent).toEqual(msg.textcontent);
    expect(res.parentId).not.toBeDefined();

    let msgWithParentId = {
      tags: ['alignment'],
      textcontent: 'my new snippet text',
      files: [],
      isMessage: false,
      linkType: 'paragraph',
      parentId: '123ParentId',
    };
    res = component._preparePostPayload(referenceEntry, msgWithParentId);
    expect(res.textcontent).toEqual(msgWithParentId.textcontent);
    expect(res.parentId).toEqual(msgWithParentId.parentId);
  });

  it('Should add to index', () => {
    expect(component['_indexOrder'](2)).toEqual(3);
  });

  it('Should remove from index', () => {
    component.isDescending = true;
    expect(component['_indexOrder'](2)).toEqual(8);
  });

  [
    { input: [{ deleted: true }], expected: 1 },
    { input: [{ tags: [] }, { tags: ['a'] }], expected: 1 },
    { input: [{ tags: ['a'] }, { tags: ['a'] }], expected: 0 },
    { input: [{ tags: ['a', 'b'] }, { tags: ['a'] }], expected: 0 },
    { input: [{ tags: ['a'] }, { tags: ['a', 'b'] }], expected: 0 },
    { input: [{ tags: [] }, { tags: [] }], expected: 0 },
    { input: [{ tags: ['c'] }, { excludeTags: ['c'] }], expected: 1 },
    { input: [{ tags: ['c'] }, { excludeTags: ['c', 'd'] }], expected: 1 },
    { input: [{ tags: ['c'] }, { excludeTags: ['d'] }], expected: 0 },
    { input: [{ tags: ['c', 'd'] }, { excludeTags: ['d'] }], expected: 1 },
  ].forEach((t, i) => {
    it(`should delete logbook and update logbook count: ${i}`, () => {
      spyOn(component['logbookScrollService'], 'remove');
      let originalFilter = JSON.parse(JSON.stringify(component.config.filter));
      let notificationMock: ChangeStreamNotification = {
        operationType: 'update',
        content: t.input[0],
      };
      if (t.input[1]) component.config.filter = { ...originalFilter, ...t.input[1] };
      component.parseNotification(notificationMock);
      expect(component['logbookScrollService'].remove).toHaveBeenCalledTimes(t.expected);
      if (t.expected > 0) expect(component.logbookCount).toEqual(9);
      component.config.filter = originalFilter;
    });
  });

  it('should prepare POST edit message', () => {
    const referenceEntry = {
      ownerGroup: 'p17301',
      accessGroups: ['slscsaxs', 'any-authenticated-user'],
    };
    const msg = { id: '123', parentId: '456', snippetType: 'edit', toDelete: false };
    const res = component._prepareEditPostPayload(referenceEntry, msg);
    expect(res.accessGroups).toEqual(referenceEntry.accessGroups);
    expect(res.ownerGroup).toEqual(referenceEntry.ownerGroup);
    expect(res.snippetType).toEqual(msg.snippetType);
    expect(res.parentId).toEqual(msg.id);
    expect(res.toDelete).toEqual(msg.toDelete);
  });

  it('should submit POST edit message', () => {
    spyOn(component['logbookItemDataService'], 'uploadParagraph');
    const notificationMock: ChangeStreamNotification = {
      id: '123',
      parentId: '456',
      snippetType: 'edit',
    };
    const referenceEntry = {
      ownerGroup: 'p17301',
      accessGroups: ['any-authenticated-user', 'slscsaxs'],
    };
    component['logbookInfo'].logbookInfo = referenceEntry;
    component.submitContent(notificationMock);
    expect(component['logbookItemDataService'].uploadParagraph).toHaveBeenCalledWith({
      ownerGroup: referenceEntry.ownerGroup,
      accessGroups: referenceEntry.accessGroups,
      snippetType: notificationMock.snippetType,
      parentId: notificationMock.id,
      toDelete: notificationMock.toDelete,
      linkType: notificationMock.linkType,
    });
  });

  it('should find the postion', async () => {
    const snippetMock = jasmine.createSpyObj('SnippetComponent', {}, { snippet: { id: '123' } });
    spyOn(component['childSnippets'], 'toArray').and.returnValue([snippetMock]);
    const notificationMock: ChangeStreamNotification = { parentId: '123' };
    expect(component.findPos(notificationMock, 'id', 'parentId')[0]).toEqual(0);
  });

  it('should append subsnippets', async () => {
    const snippetMock = jasmine.createSpyObj(
      'SnippetComponent',
      {},
      { snippet: { id: '123', updatedBy: 'aFiringUser' } },
    );
    spyOn(component['childSnippets'], 'toArray').and.returnValue([snippetMock]);
    const notificationMock: ChangeStreamNotification = {
      content: { parentId: '123', snippetType: 'edit' },
    };
    await component.fireEditCondition(notificationMock);
    expect(snippetMock.subsnippets).toEqual([notificationMock.content]);
  });

  it('should append grand subsnippets', async () => {
    const snippetMock = jasmine.createSpyObj(
      'SnippetComponent',
      {},
      { snippet: { subsnippets: [{}] } },
    );
    spyOn(component, 'findPos').and.returnValue([0, 0]);
    spyOn(component['childSnippets'], 'toArray').and.returnValue([snippetMock]);
    const notificationMock: ChangeStreamNotification = {
      content: { parentId: '123', snippetType: 'edit' },
    };
    await component.fireEditCondition(notificationMock);
    expect(snippetMock.snippet.subsnippets[0].subsnippets).toEqual([notificationMock.content]);
  });

  it('should parse new edit notification', () => {
    spyOn(component, 'fireEditCondition');
    const notificationMock: ChangeStreamNotification = {
      operationType: 'insert',
      content: { snippetType: 'edit' },
    };
    component.parseNotification(notificationMock);
    expect(component.fireEditCondition).toHaveBeenCalledTimes(1);
  });

  it('should update snippet values', () => {
    const content = { dashboardName: 'new' };
    const snippet = { dashboardName: 'old', parentId: '123' };
    component['updateSnippetValues'](content, snippet);
    expect(snippet.dashboardName).toEqual(content.dashboardName);
    expect(snippet.parentId).toEqual(snippet.parentId);
  });

  [
    { input: [0, 0], output: 0 },
    { input: [1, 0], output: 1 },
    { input: [0, 1], output: 1 },
    { input: [1, 1], output: 1 },
  ].forEach((t, i) => {
    it(`should test onResized ${i}`, () => {
      component._editorHeightRef = 0;
      component._snippetHeightRef = 0;
      component.snippetContainerRef = {
        nativeElement: {
          parentElement: {
            parentElement: { parentElement: { parentElement: { offsetHeight: t.input[0] } } },
          },
        },
      };
      component.editorRef = { nativeElement: { offsetHeight: t.input[1] } };
      const updateViewHeightsSpy = spyOn(component, 'updateViewHeights').and.callFake(() => true);
      const isMobileSpy = spyOn(component, 'isMobile').and.callThrough();
      if (i === 3) window.innerWidth = 10;
      component.onResized();
      expect(updateViewHeightsSpy).toHaveBeenCalledTimes(t.output);
      expect(isMobileSpy).toHaveBeenCalledTimes(1);
      expect(component.mobile).toEqual(i === 3);
    });
  });

  it('should test stillToScrollToEnd equals old formula', () => {
    const autoScrollFraction = 0.4;
    const element = { scrollHeight: 10, clientHeight: 5, scrollTop: 4 } as Element;
    const oldFormula =
      element.scrollHeight -
      element.scrollTop -
      element.clientHeight -
      autoScrollFraction * element.clientHeight;
    expect(component['stillToScrollToEnd'](element, autoScrollFraction, 0)).toEqual(oldFormula);
  });

  it('should test stillToScrollToEnd >0', () => {
    const element = { scrollHeight: 10, clientHeight: 3, scrollTop: 6 } as Element;
    expect(component['stillToScrollToEnd'](element, 0, 0)).toEqual(1);
  });

  it('should test stillToScrollToEnd <0', () => {
    const element = { scrollHeight: 10, clientHeight: 10, scrollTop: 4 } as Element;
    expect(component['stillToScrollToEnd'](element, 0.1, 1)).toEqual(-6);
  });

  ['start', 'end'].forEach((t) => {
    it(`should test scrollTo ${t}`, async () => {
      spyOn(component['logbookItemDataService'], 'getCount').and.resolveTo({ count: 10 });
      const goToSnippetIndexSpy = spyOn(component['logbookScrollService'], 'goToSnippetIndex');
      await component['scrollTo'](t as 'start' | 'end');
      expect(goToSnippetIndexSpy).toHaveBeenCalled();
      expect(goToSnippetIndexSpy.calls.mostRecent().args[0]).toEqual(t === 'end' ? 9 : 0);
    });
  });

  ['start', 'end'].forEach((t) => {
    it(`should test isAt ${t}`, () => {
      const stillToScrollToEndSpy = spyOn<any>(component, 'stillToScrollToEnd');
      component.isAt(t as 'start' | 'end');
      expect(stillToScrollToEndSpy).toHaveBeenCalledTimes(t === 'end' ? 1 : 0);
    });
  });

  [
    { position: 'end', scrollPosition: true },
    { position: 'end', scrollPosition: undefined },
    { position: 'start', scrollPosition: true },
    { position: 'start', scrollPosition: undefined },
  ].forEach((t, i) => {
    it(`should test scrollOnClickTo ${t.position}:${i}`, () => {
      spyOnProperty(component['logbookScrollService'], 'isEOF', 'get').and.returnValue(
        t.scrollPosition,
      );
      spyOnProperty(component['logbookScrollService'], 'isBOF', 'get').and.returnValue(
        t.scrollPosition,
      );
      const scrollWindowToSpy = spyOn<any>(component, 'scrollWindowTo').and.callFake(() => true);
      const scrollToSpy = spyOn<any>(component, 'scrollTo').and.callFake(() => true);
      const scroll = component['logbookScrollService'];
      const align = spyOn<any>(scroll, 'alignSearchAnchor').and.resolveTo();
      void scroll.anchorSearchResult('selected');
      align.calls.reset();
      const clearAnchor = spyOn(scroll, 'clearSearchAnchor').and.callThrough();
      component.scrollOnClickTo(t.position as 'end' | 'start');
      expect(clearAnchor).toHaveBeenCalledTimes(1);
      expect(scroll['searchAnchor']).toBeNull();
      if (t.scrollPosition) expect(scrollWindowToSpy).toHaveBeenCalledOnceWith(t.position);
      else expect(scrollToSpy).toHaveBeenCalledOnceWith(t.position);
    });
  });

  it('should set mobile', () => {
    window.innerWidth = 10;
    component.isMobile();
    expect(component.mobile).toEqual(true);
  });

  it('should open dialog with or without last', () => {
    const dialogOpenMock = spyOn(component.dialog, 'open');
    component.openDialog();
    expect(dialogOpenMock.calls.mostRecent().args[1].data['defaultTags']).toEqual(undefined);
  });

  it('starts a new entry in the dialog with the tags of the entry that stands last in the feed', () => {
    const dialogOpenMock = spyOn(component.dialog, 'open');
    component.childSnippets.reset([
      { index: 40, snippet: { tags: ['handover'] } },
      { index: 38, snippet: { tags: ['S3'] } },
      { index: 39, snippet: { tags: ['analysis', 'report'] } },
    ] as any);
    component.openDialog();
    expect(dialogOpenMock.calls.mostRecent().args[1].data['defaultTags']).toEqual(['handover']);
  });

  it('starts a new entry in the dialog with the tags of the top entry when the newest stand on top', () => {
    const dialogOpenMock = spyOn(component.dialog, 'open');
    component.isDescending = true;
    component.childSnippets.reset([
      { index: 2, snippet: { tags: ['S3'] } },
      { index: 1, snippet: { tags: ['handover'] } },
      { index: 3, snippet: { tags: ['analysis', 'report'] } },
    ] as any);
    component.openDialog();
    expect(dialogOpenMock.calls.mostRecent().args[1].data['defaultTags']).toEqual(['handover']);
  });

  it('sends an entry with the tags under the editor and leaves them as they are', () => {
    component.editorContentRef = {
      editorInstance: {
        getData: () => '<p>Beam is back</p>',
        setData: () => undefined,
        fileAttachments: [],
      },
    } as any;
    component.tagEditorRef = { tag: [{ name: 'series-b' }] } as any;
    component.childSnippets.reset([{ index: 1, snippet: { tags: ['block-12'] } }] as any);
    const submit = spyOn(component, 'submitContent');
    const tagsBefore = component.tag;
    component.addContent();
    expect(submit.calls.mostRecent().args[0].tags).toEqual(['series-b']);
    expect(component.tag).toBe(tagsBefore);
  });

  it('sends only when the shortcut is pressed in the editor', () => {
    const add = spyOn(component, 'addContent');
    const press = (target: EventTarget) => {
      for (const type of ['keydown', 'keyup']) {
        target.dispatchEvent(
          new KeyboardEvent(type, { key: 'Enter', ctrlKey: true, bubbles: true }),
        );
      }
    };
    press(document.body);
    expect(add).not.toHaveBeenCalled();
    press(fixture.nativeElement.querySelector('ckeditor'));
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('should scrollToElement', async () => {
    const _id = '123';
    const config = { general: { title: 'Logbook view' } };
    const componentConfig = component.config;
    component['scrollToElementService']['$selectedItem'] = of({
      event: { id: _id },
      config: config,
    });
    const getIndexSpy = spyOn(component['logbookItemDataService'], 'getIndex');
    component['scrollToElement']();
    fixture.detectChanges();
    expect(getIndexSpy).toHaveBeenCalledWith(_id, componentConfig);
  });

  it('ignores a superseded search index lookup', fakeAsync(() => {
    const selections = new Subject();
    component['scrollToElementService'].$selectedItem = selections;
    let resolveOlder!: (index: number) => void;
    const older = new Promise<number>((resolve) => (resolveOlder = resolve));
    spyOn(component['logbookItemDataService'], 'getIndex').and.returnValues(
      older,
      Promise.resolve(119),
    );
    const jump = spyOn(component, 'goToSnippetIndex').and.resolveTo();
    const anchor = spyOn(component['logbookScrollService'], 'anchorSearchResult').and.resolveTo();
    component['scrollToElement']();

    selections.next({ event: { id: 'older' }, config: component.config });
    selections.next({ event: { id: 'newer' }, config: component.config });
    flushMicrotasks();
    resolveOlder(248);
    flushMicrotasks();

    expect(jump.calls.allArgs().map(([index]) => index)).toEqual([119]);
    expect(anchor.calls.allArgs()).toEqual([['newer']]);
  }));

  ['wheel', 'pointerdown', 'keydown', 'other timeline'].forEach((reason) => {
    it(`cancels a pending lookup on ${reason}`, fakeAsync(() => {
      const selections = new Subject();
      component['scrollToElementService'].$selectedItem = selections;
      let finish!: (index: number) => void;
      spyOn(component['logbookItemDataService'], 'getIndex').and.returnValue(
        new Promise<number>((resolve) => (finish = resolve)),
      );
      const jump = spyOn(component, 'goToSnippetIndex').and.resolveTo();
      const anchor = spyOn(component['logbookScrollService'], 'anchorSearchResult').and.resolveTo();
      component['scrollToElement']();
      selections.next({ event: { id: 'selected' }, config: component.config });
      if (reason === 'other timeline') {
        selections.next({ event: { id: 'other' }, config: { general: { title: 'Other' } } });
      } else {
        component.snippetContainerRef.nativeElement.dispatchEvent(new Event(reason));
      }
      finish(119);
      flushMicrotasks();
      expect(jump).not.toHaveBeenCalled();
      expect(anchor).not.toHaveBeenCalled();
    }));
  });

  it('does not restore an anchor after interaction during a pending jump', fakeAsync(() => {
    const selections = new Subject();
    component['scrollToElementService'].$selectedItem = selections;
    spyOn(component['logbookItemDataService'], 'getIndex').and.resolveTo(119);
    let finish!: () => void;
    spyOn(component, 'goToSnippetIndex').and.returnValue(
      new Promise<void>((resolve) => (finish = resolve)),
    );
    const anchor = spyOn(component['logbookScrollService'], 'anchorSearchResult').and.resolveTo();
    component['scrollToElement']();
    selections.next({ event: { id: 'selected' }, config: component.config });
    flushMicrotasks();
    component.cancelSearchJump();
    finish();
    flushMicrotasks();
    expect(anchor).not.toHaveBeenCalled();
  }));

  it('does not start an old end jump after a newer search selection', fakeAsync(() => {
    let finishCount!: (value: { count: number }) => void;
    spyOn(component['logbookItemDataService'], 'getCount').and.returnValue(
      new Promise<{ count: number }>((resolve) => (finishCount = resolve)),
    );
    const jump = spyOn(component['logbookScrollService'], 'goToSnippetIndex').and.resolveTo();
    void component['scrollTo']('end');
    const selections = new Subject();
    component['scrollToElementService'].$selectedItem = selections;
    spyOn(component['logbookItemDataService'], 'getIndex').and.resolveTo(119);
    spyOn(component['logbookScrollService'], 'anchorSearchResult').and.resolveTo();
    component['scrollToElement']();
    selections.next({ event: { id: 'newer' }, config: component.config });
    flushMicrotasks();
    finishCount({ count: 320 });
    flushMicrotasks();
    expect(jump.calls.allArgs().map(([index]) => index)).toEqual([119]);
  }));

  it('does not restore an older anchor when its jump completes last', fakeAsync(() => {
    const selections = new Subject();
    component['scrollToElementService'].$selectedItem = selections;
    spyOn(component['logbookItemDataService'], 'getIndex').and.returnValues(
      Promise.resolve(248),
      Promise.resolve(119),
    );
    let finishOlder!: () => void;
    const older = new Promise<void>((resolve) => (finishOlder = resolve));
    const jump = spyOn(component, 'goToSnippetIndex').and.returnValues(older, Promise.resolve());
    const anchor = spyOn(component['logbookScrollService'], 'anchorSearchResult').and.resolveTo();
    component['scrollToElement']();

    selections.next({ event: { id: 'older' }, config: component.config });
    flushMicrotasks();
    selections.next({ event: { id: 'newer' }, config: component.config });
    flushMicrotasks();
    finishOlder();
    flushMicrotasks();

    expect(jump.calls.allArgs().map(([index]) => index)).toEqual([248, 119]);
    expect(anchor.calls.allArgs()).toEqual([['newer']]);
  }));

  describe('following the newest entry', () => {
    let feed: HTMLElement;
    let height: number;

    const scrolledTo = (top: number) => {
      feed.scrollTop = top;
      feed.dispatchEvent(new Event('scroll'));
    };

    beforeEach(() => {
      feed = component.snippetContainerRef.nativeElement;
      height = 1000;
      let top = 0;
      Object.defineProperties(feed, {
        scrollHeight: { get: () => height, configurable: true },
        clientHeight: { value: 400, configurable: true },
        scrollTop: {
          get: () => top,
          set: (value: number) => (top = Math.min(value, height - 400)),
          configurable: true,
        },
      });
      component.isDescending = false;
      component['logbookScrollService'].datasource = { adapter: { eof: true } } as any;
      spyOn(window, 'requestAnimationFrame').and.callFake((callback) => {
        callback(0);
        return 0;
      });
    });

    it('stays with the newest entry while entries arrive and grow under it', () => {
      scrolledTo(0);
      component.onEntryResized();
      expect(feed.scrollTop).toBe(600);
      height = 1300;
      component.onEntryResized();
      expect(feed.scrollTop).toBe(900);
    });

    it('is at the newest entry before the frame is painted, not one frame later', () => {
      const frames: FrameRequestCallback[] = [];
      (window.requestAnimationFrame as jasmine.Spy).and.callFake(
        (callback: FrameRequestCallback) => {
          frames.push(callback);
          return frames.length;
        },
      );
      scrolledTo(600);
      const booked = frames.length;
      height = 1300;
      component.onEntryResized();
      expect(feed.scrollTop).withContext('moved with the change, no frame in between').toBe(900);
      expect(frames.length - booked)
        .withContext('one more look is booked for the next frame')
        .toBe(1);

      height = 1500;
      frames.splice(0).forEach((frame) => frame(0));
      expect(feed.scrollTop).toBe(1100);
    });

    it('lets the reader scroll away', () => {
      scrolledTo(600);
      feed.dispatchEvent(new Event('wheel'));
      scrolledTo(100);
      height = 1300;
      component.onEntryResized();
      expect(feed.scrollTop).toBe(100);
    });

    it('follows again once the reader is back at the newest entry', () => {
      feed.dispatchEvent(new Event('pointerdown'));
      scrolledTo(100);
      scrolledTo(580);
      height = 1300;
      component.onEntryResized();
      expect(feed.scrollTop).toBe(900);
    });

    it('forgets what arrived meanwhile once the reader is back at the newest entry', () => {
      missed('one', 'two');
      feed.dispatchEvent(new Event('wheel'));
      scrolledTo(100);
      expect(component.newEntries).toBe(2);

      scrolledTo(580);

      expect(component.newEntries).toBe(0);
    });

    it('with the newest entry on top, forgets what arrived once the reader is back at the top', () => {
      const adapter = component['logbookScrollService'].datasource.adapter as {
        eof: boolean;
        bof: boolean;
      };
      component.isDescending = true;
      missed('one', 'two');

      scrolledTo(600);
      expect(component.newEntries).toBe(2);
      adapter.bof = false;
      scrolledTo(0);
      expect(component.newEntries).toBe(2);

      adapter.bof = true;
      scrolledTo(0);

      expect(component.newEntries).toBe(0);
    });

    it('stops following when the reader jumps to an entry', fakeAsync(() => {
      const selections = new Subject();
      component['scrollToElementService'].$selectedItem = selections as any;
      spyOn(component['logbookItemDataService'], 'getIndex').and.resolveTo(3);
      spyOn(component, 'goToSnippetIndex').and.resolveTo();
      spyOn(component['logbookScrollService'], 'anchorSearchResult').and.resolveTo();
      component['scrollToElement']();
      selections.next({ event: { id: 'picked' }, config: component.config });
      flushMicrotasks();
      scrolledTo(100);
      component.onEntryResized();
      expect(feed.scrollTop).toBe(100);
    }));

    it('stays at the entry jumped to, although the list is empty on the way there', fakeAsync(() => {
      const selections = new Subject();
      component['scrollToElementService'].$selectedItem = selections as any;
      spyOn(component['logbookItemDataService'], 'getIndex').and.resolveTo(3);
      spyOn(component['logbookScrollService'], 'anchorSearchResult').and.resolveTo();
      const adapter = component['logbookScrollService'].datasource.adapter as { eof: boolean };
      spyOn(component, 'goToSnippetIndex').and.callFake(async () => {
        adapter.eof = false;
        height = 410;
        scrolledTo(0);
        height = 1000;
        adapter.eof = true;
      });
      component['scrollToElement']();
      selections.next({ event: { id: 'picked' }, config: component.config });
      flushMicrotasks();
      scrolledTo(100);
      component.onEntryResized();
      expect(feed.scrollTop).toBe(100);
    }));
  });

  function missed(...ids: string[]) {
    ids.forEach((id) => component['unseen'].add(id));
  }

  function loadView() {
    const data = component['logbookItemDataService'];
    if (!jasmine.isSpy(data.getCount)) {
      spyOn(data, 'getCount').and.resolveTo({ count: 10 } as any);
      spyOn(component['logbookScrollService'], 'initialize').and.resolveTo();
      spyOn(component, 'startNotificationManager');
    }
    component.updateViewSubscription();
    flushMicrotasks();
  }

  describe('entries that arrive while the reader is elsewhere', () => {
    const rendered = [
      { snippet: { id: 'first', defaultOrder: 1 } },
      { snippet: { id: 'last', defaultOrder: 3 } },
    ];
    let append: jasmine.Spy;
    let loadedToEnd: jasmine.Spy;
    let near: boolean;

    const arrives = (id: string, defaultOrder: number) =>
      component.parseNotification({
        operationType: 'insert',
        content: {
          id,
          parentId: '12345parentID',
          snippetType: 'paragraph',
          linkType: 'paragraph',
          defaultOrder,
          textcontent: id,
        },
      });

    const jumpButton = (): HTMLElement => fixture.nativeElement.querySelector('.float');
    const announced = (): string =>
      fixture.nativeElement.querySelector('[role="status"]').textContent.trim();

    beforeEach(() => {
      spyOn(console, 'log');
      spyOn(component.childSnippets, 'toArray').and.returnValue(rendered as any);
      const scroll = component['logbookScrollService'];
      append = spyOn(scroll, 'appendToEOF').and.resolveTo();
      loadedToEnd = spyOnProperty(scroll, 'isEOF', 'get').and.returnValue(true);
      spyOnProperty(scroll, 'isBOF', 'get').and.returnValue(false);
      near = false;
      spyOn(component, 'isAt').and.callFake(() => near);
      component.isDescending = false;
      component.forceScrollToEnd = false;
    });

    it('counts them on the button that jumps to the newest entry', async () => {
      fixture.detectChanges();
      expect(jumpButton().textContent).toContain('Newest');
      expect(jumpButton().classList).not.toContain('float--new');
      expect(announced()).toBe('');

      await arrives('one', 5);
      fixture.detectChanges();

      expect(append).toHaveBeenCalledTimes(1);
      expect(jumpButton().textContent).toContain('1 new entry');
      expect(jumpButton().getAttribute('aria-label')).toBe('Jump to the newest entry, 1 new entry');
      expect(jumpButton().classList).toContain('float--new');
      expect(announced()).toBe('1 new entry');

      await arrives('two', 6);
      fixture.detectChanges();

      expect(jumpButton().textContent).toContain('2 new entries');
      expect(announced()).toBe('2 new entries');
    });

    it('counts an entry that arrives beyond the part of the logbook that is loaded', async () => {
      loadedToEnd.and.returnValue(false);

      await arrives('one', 5);

      expect(append).toHaveBeenCalledTimes(1);
      expect(component.newEntries).toBe(1);
    });

    it('does not count an entry the feed follows', fakeAsync(() => {
      const follow = spyOn<any>(component, 'scrollWindowTo');
      near = true;

      void arrives('one', 5);
      flushMicrotasks();
      tick(50);

      expect(follow).toHaveBeenCalledOnceWith('end');
      expect(component.newEntries).toBe(0);
    }));

    it('does not count the entry the reader has just sent: the feed goes to it', fakeAsync(() => {
      const follow = spyOn<any>(component, 'scrollWindowTo');
      component.forceScrollToEnd = true;

      void arrives('one', 5);
      flushMicrotasks();
      tick(50);

      expect(follow).toHaveBeenCalledOnceWith('end');
      expect(component.newEntries).toBe(0);
    }));

    it('counts again after the entry the reader has sent', fakeAsync(() => {
      spyOn<any>(component, 'scrollWindowTo');
      component.forceScrollToEnd = true;

      void arrives('own', 5);
      flushMicrotasks();
      tick(50);
      void arrives('other', 6);
      flushMicrotasks();
      tick(50);

      expect(component.newEntries).toBe(1);
    }));

    describe('with the newest entry on top', () => {
      let prepend: jasmine.Spy;
      let prependInPlace: jasmine.Spy;
      let loadedToStart: jasmine.Spy;
      let top: jasmine.Spy;

      const newer = (id: string) => {
        void arrives(id, 5);
        flushMicrotasks();
        tick(50);
      };

      beforeEach(() => {
        const scroll = component['logbookScrollService'];
        component.isDescending = true;
        (component.childSnippets.toArray as jasmine.Spy).and.returnValue(
          [...rendered].reverse() as any,
        );
        loadedToStart = Object.getOwnPropertyDescriptor(scroll, 'isBOF').get as jasmine.Spy;
        loadedToStart.and.returnValue(true);
        prepend = spyOn(scroll, 'prependToBOF').and.resolveTo();
        prependInPlace = spyOn(scroll, 'prependInPlace').and.resolveTo();
        top = spyOn<any>(component, 'scrollWindowTo');
      });

      it('counts an entry and leaves a reader further down where they are', fakeAsync(() => {
        newer('one');

        expect(prependInPlace).toHaveBeenCalledTimes(1);
        expect(top).not.toHaveBeenCalled();
        expect(component.newEntries).toBe(1);
      }));

      it('follows for a reader who is near the top', fakeAsync(() => {
        near = true;
        prepend.and.callFake(async () => {
          near = false;
        });

        newer('one');

        expect(top).toHaveBeenCalledOnceWith('start');
        expect(component.newEntries).toBe(0);
      }));

      it('goes to the entry the reader has just sent', fakeAsync(() => {
        component.forceScrollToEnd = true;

        newer('own');

        expect(top).toHaveBeenCalledOnceWith('start');
        expect(component.newEntries).toBe(0);
      }));

      it('goes to the top for an own entry sent from far below', fakeAsync(() => {
        loadedToStart.and.returnValue(false);
        loadedToEnd.and.returnValue(false);
        const scrollTo = spyOn<any>(component, 'scrollTo').and.resolveTo();
        component.forceScrollToEnd = true;

        newer('own');

        expect(scrollTo).toHaveBeenCalledOnceWith('start');
      }));
    });

    it('takes an entry out of the count when it is deleted before the reader saw it', async () => {
      spyOn(component['logbookScrollService'], 'remove');
      await arrives('one', 5);
      await arrives('two', 6);
      expect(component.newEntries).toBe(2);

      await component.parseNotification({
        operationType: 'update',
        id: 'one',
        content: { deleted: true },
      });

      expect(component.newEntries).toBe(1);
      expect(component.newEntriesLabel).toBe('1 new entry');
    });

    it('counts an entry once, however often it is announced', async () => {
      await arrives('one', 5);
      await arrives('one', 5);

      expect(component.newEntries).toBe(1);
    });

    it('forgets the count on the jump to the newest entry', () => {
      const jump = spyOn<any>(component, 'scrollWindowTo');
      missed('one', 'two', 'three');
      fixture.detectChanges();

      jumpButton().click();
      fixture.detectChanges();

      expect(jump).toHaveBeenCalledOnceWith('end');
      expect(component.newEntries).toBe(0);
      expect(jumpButton().textContent).toContain('Newest');
      expect(announced()).toBe('');
    });

    it('starts from nothing again in another view', fakeAsync(() => {
      missed('one', 'two', 'three');

      loadView();

      expect(component.newEntries).toBe(0);
    }));
  });

  describe('a link to one entry', () => {
    const notInView =
      'The linked entry is not in this view. It may have been deleted, or the view leaves it out.';
    let getIndex: jasmine.Spy;
    let jump: jasmine.Spy;
    let anchor: jasmine.Spy;
    let toast: jasmine.Spy;

    beforeEach(() => {
      getIndex = spyOn(component['logbookItemDataService'], 'getIndex').and.resolveTo(7);
      jump = spyOn(component, 'goToSnippetIndex').and.resolveTo();
      anchor = spyOn(component['logbookScrollService'], 'anchorSearchResult').and.resolveTo();
      toast = spyOn(TestBed.inject(MatSnackBar), 'open');
    });

    it('opens the feed at the entry the address names, once the feed runs', fakeAsync(() => {
      address.next({ id: '1234', entry: 'abc' });
      flushMicrotasks();
      expect(getIndex).not.toHaveBeenCalled();

      loadView();

      expect(getIndex).toHaveBeenCalledOnceWith('abc', component.config);
      expect(jump.calls.allArgs().map(([index]) => index)).toEqual([7]);
      expect(anchor.calls.allArgs()).toEqual([['abc']]);
      expect(toast).not.toHaveBeenCalled();
    }));

    it('goes to an entry that is named while the page is open, once for each', fakeAsync(() => {
      loadView();
      expect(getIndex).not.toHaveBeenCalled();

      address.next({ id: '1234', entry: 'abc' });
      flushMicrotasks();
      address.next({ id: '1234', entry: 'abc' });
      flushMicrotasks();
      expect(anchor.calls.allArgs()).toEqual([['abc']]);

      address.next({ id: '1234', entry: 'def' });
      flushMicrotasks();

      expect(anchor.calls.allArgs()).toEqual([['abc'], ['def']]);
    }));

    it('does not go back to the entry when the view is loaded again', fakeAsync(() => {
      address.next({ id: '1234', entry: 'abc' });
      loadView();

      loadView();

      expect(getIndex).toHaveBeenCalledTimes(1);
    }));

    it('stops following the newest entry', fakeAsync(() => {
      address.next({ id: '1234', entry: 'abc' });

      loadView();

      expect(component['pinnedToEnd']).toBeFalse();
    }));

    it('says so when the view does not hold the entry', fakeAsync(() => {
      getIndex.and.resolveTo(-1);
      address.next({ id: '1234', entry: 'gone' });

      loadView();

      expect(jump).not.toHaveBeenCalled();
      expect(toast).toHaveBeenCalledOnceWith(notInView, 'Dismiss', jasmine.any(Object));
      expect(component['pinnedToEnd']).withContext('the feed stays at its newest entry').toBeTrue();
    }));

    it('says so when the entry cannot be looked up', fakeAsync(() => {
      const failure = new Error('offline');
      getIndex.and.rejectWith(failure);
      const logged = spyOn(console, 'error');
      address.next({ id: '1234', entry: 'abc' });

      loadView();

      expect(logged).toHaveBeenCalledOnceWith('Failed to open the linked entry', failure);
      expect(toast).toHaveBeenCalledOnceWith(notInView, 'Dismiss', jasmine.any(Object));
    }));

    it('gives way without a word when the reader moves on first', fakeAsync(() => {
      let found!: (index: number) => void;
      getIndex.and.returnValue(new Promise<number>((resolve) => (found = resolve)));
      address.next({ id: '1234', entry: 'abc' });
      loadView();

      component.snippetContainerRef.nativeElement.dispatchEvent(new Event('wheel'));
      found(-1);
      flushMicrotasks();

      expect(jump).not.toHaveBeenCalled();
      expect(toast).not.toHaveBeenCalled();
    }));

    it('leaves a logbook tile on the dashboard where it is', fakeAsync(() => {
      component.dashboardView = true;
      address.next({ id: '1234', entry: 'abc' });

      loadView();

      expect(getIndex).not.toHaveBeenCalled();
    }));

    it('gives the entries the address that opens this feed at them', fakeAsync(() => {
      component.logbookId = 'logbook 1';

      loadView();

      expect(component.entryLinkBase).toBe(
        new URL('logbooks/logbook%201/dashboard-item?id=1&entry=', document.baseURI).href,
      );
    }));

    it('names the view in that address', fakeAsync(() => {
      component.logbookId = 'logbook 1';
      component['views'] = { ...component['views'], view: { id: 'view 2' } } as any;

      loadView();

      expect(component.entryLinkBase).toBe(
        new URL('logbooks/logbook%201/dashboard-item?id=1&view=view%202&entry=', document.baseURI)
          .href,
      );
    }));

    it('offers no link before it knows which logbook it shows', fakeAsync(() => {
      component.logbookId = undefined;

      loadView();

      expect(component.entryLinkBase).toBe('');
    }));
  });
});

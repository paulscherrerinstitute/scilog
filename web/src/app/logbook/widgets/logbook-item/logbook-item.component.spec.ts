import type { MockInstance } from 'vitest';
import { ResizedDirective } from '@shared/directives/resized.directive';
import { ResizedStubDirective } from 'src/testing/resized-stub.directive';
import { QueryParams, ViewsServiceMock } from 'src/testing/logbook-mocks';
import { SnippetComponent } from '../../core/snippet/snippet.component';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialogModule, MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { LogbookItemComponent } from './logbook-item.component';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { ChangeStreamService } from '@shared/change-stream.service';
import { AddContentService } from '@shared/add-content.service';
import { AddContentComponent } from '@shared/add-content/add-content.component';
import { ViewsService } from '@shared/views.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { SnackbarService } from '@shared/snackbar.service';
import { ActivatedRoute } from '@angular/router';
import { Observable, BehaviorSubject, Subject } from 'rxjs';
import { of } from 'rxjs';
import { WidgetConfig } from '@model/config';
import { Views } from '@model/views';
import { Logbooks } from '@model/logbooks';
import { Datasource, IDatasource } from 'ngx-ui-scroll';
import { ChangeStreamNotification } from '@shared/changestreamnotification.model';
import { LogbookDataService, QuoteNotSavedError } from '@shared/remote-data.service';
import { LogbookScrollService } from '@shared/logbook-scroll.service';
import { AppConfigService } from 'src/app/app-config.service';
import { Component, Renderer2, ChangeDetectionStrategy, input } from '@angular/core';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { CKEditorModule } from '@ckeditor/ckeditor5-angular';

class ChangeStreamServiceMock {}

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

describe('LogbookItemComponent', () => {
  const originalWidth = window.innerWidth;
  afterEach(() => {
    window.innerWidth = originalWidth;
  });

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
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
  class CKEditorStubComponent {
    config = input<unknown>();
    editor = input<unknown>();
    data = input<string>();
  }

  const activatedRouteMock = {
    parent: { url: of(queryParams) },
    snapshot: { queryParams: { id: '1234' } },
  };
  beforeEach(async () => {
    viewsSpy = {
      getLogbookViews: vi.fn().mockName('ViewsService.getLogbookViews'),
    };

    logbookItemDataServiceSpy = {
      uploadParagraph: vi.fn().mockName('LogbookItemDataService.uploadParagraph'),
      getCount: vi.fn().mockName('LogbookItemDataService.getCount'),
    };
    scrollServiceSpy = {
      initialize: vi.fn().mockName('LogbookScrollService.initialize'),
      updateViewportEstimate: vi.fn().mockName('LogbookScrollService.updateViewportEstimate'),
      remove: vi.fn().mockName('LogbookScrollService.remove'),
      appendToEOF: vi.fn().mockName('LogbookScrollService.appendToEOF'),
      relax: vi.fn().mockName('LogbookScrollService.relax'),
      prependToBOF: vi.fn().mockName('LogbookScrollService.prependToBOF'),
      goToSnippetIndex: vi.fn().mockName('LogbookScrollService.goToSnippetIndex'),
    };
    scrollServiceSpy.appendToEOF.mockReturnValue(of({}));

    await TestBed.configureTestingModule({
      imports: [MatDialogModule, BrowserAnimationsModule, LogbookItemComponent],
      providers: [
        MatSnackBarModule,
        { provide: MAT_DIALOG_DATA, useValue: {} },
        { provide: MatDialogRef, useValue: {} },
        { provide: ChangeStreamService, useClass: ChangeStreamServiceMock },
        { provide: AddContentService, useClass: AddContentService },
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
        add: { imports: [CKEditorStubComponent, ResizedStubDirective] },
        remove: { imports: [CKEditorModule, ResizedDirective] },
      })
      .compileComponents();
  });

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

  it('should route a message only to the originating widget when targets overlap', () => {
    const firstSubmitSpy = vi.spyOn(component, 'submitContent').mockResolvedValue(true);

    component.config = structuredClone(component.config);
    component.config.filter.additionalLogbooks = ['shared-logbook'];

    const secondFixture = TestBed.createComponent(LogbookItemComponent);
    const secondComponent = secondFixture.componentInstance;
    secondComponent.configIndex = 1;
    secondComponent.config = structuredClone(defaultConfig[1].config);
    secondComponent.config.filter.additionalLogbooks = ['shared-logbook'];
    secondComponent['renderer'] = { setStyle: () => true } as unknown as Renderer2;
    window.innerWidth = 2000;

    try {
      secondFixture.detectChanges();

      const secondSubmitSpy = vi.spyOn(secondComponent, 'submitContent').mockResolvedValue(true);
      const message = { textcontent: 'comment' };

      expect(secondComponent.originId).not.toEqual(component.originId);
      expect(secondComponent.config.filter.targetId).toEqual(component.config.filter.targetId);

      TestBed.inject(AddContentService).changeMessage(message, secondComponent.originId);

      expect(firstSubmitSpy).not.toHaveBeenCalled();
      expect(secondSubmitSpy).toHaveBeenCalledTimes(1);
      expect(secondSubmitSpy).toHaveBeenCalledWith(message);
    } finally {
      secondFixture.destroy();
    }
  });

  it('should release and close owned editors before removing the message handler', () => {
    const cleanupSpy = vi.fn();
    const editor = Object.create(AddContentComponent.prototype) as AddContentComponent;
    editor.originId = component.originId;
    editor.sendEditDelitionMessage = cleanupSpy;

    const closeSpy = vi.fn();
    const dialogRef = {
      componentInstance: editor,
      close: closeSpy,
    } as unknown as import('@angular/material/dialog').MatDialogRef<any, any>;

    vi.spyOn(component.dialog, 'openDialogs', 'get').mockReturnValue([dialogRef]);

    component.ngOnDestroy();

    expect(cleanupSpy).toHaveBeenCalledTimes(1);
    expect(closeSpy).toHaveBeenCalledTimes(1);

    const submitContentSpy = vi.spyOn(component, 'submitContent').mockResolvedValue(true);

    TestBed.inject(AddContentService).changeMessage({ textcontent: 'late' }, component.originId);

    expect(submitContentSpy).not.toHaveBeenCalled();
  });

  // PARSENOTIFICATION
  it('should parse new update notification', () => {
    vi.spyOn(component['logbookScrollService'], 'updateViewportEstimate').mockReturnValue(
      undefined,
    );
    let notificationMock: ChangeStreamNotification[] = [
      { operationType: 'update', content: { id: '123' } },
    ];
    component.parseNotification(notificationMock[0]);
    expect(component['logbookScrollService'].updateViewportEstimate).toHaveBeenCalledTimes(1);
  });

  it('does not publish the editor object graph to the console', () => {
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined);
    const editable = { parentElement: { insertBefore: vi.fn().mockName('insertBefore') } };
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
    expect(vi.mocked(log).mock.calls.some((args) => args.includes(plugins))).toBe(false);
    expect(repository['createUploadAdapter']).toEqual(expect.any(Function));
  });

  it('does not publish rendered components during a live insertion', async () => {
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined);
    const children = [
      { snippet: { id: 'first', defaultOrder: 1 } },
      { snippet: { id: 'last', defaultOrder: 3 } },
    ];
    vi.spyOn(component.childSnippets, 'toArray').mockReturnValue(children as any);
    const insert = vi
      .spyOn(component['logbookScrollService'], 'insertBefore')
      .mockResolvedValue(undefined);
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
    expect(vi.mocked(log).mock.calls.some((args) => args.includes(children))).toBe(false);
    expect(insert).toHaveBeenCalled();
  });

  describe('an entry that is announced after a newer one', () => {
    let insert: MockInstance;
    let append: MockInstance;
    let prepend: MockInstance;

    const feedOf = (orders: number[], loaded: { bof: boolean; eof: boolean }) => {
      const scroll = component['logbookScrollService'];
      scroll.datasource = { adapter: loaded } as any;
      insert = vi.spyOn(scroll, 'insertBefore').mockResolvedValue(undefined);
      append = vi.spyOn(scroll, 'appendToEOF').mockResolvedValue(undefined);
      prepend = vi.spyOn(scroll, 'prependToBOF').mockResolvedValue(undefined);
      component.isDescending = orders[0] > orders[orders.length - 1];
      component.childSnippets.reset(
        orders.map((defaultOrder, index) => ({ index, snippet: { defaultOrder } })) as any,
      );
    };
    const arrives = (defaultOrder: number) =>
      component.parseNotification({
        operationType: 'insert',
        content: {
          id: `at ${defaultOrder}`,
          parentId: '12345parentID',
          snippetType: 'paragraph',
          linkType: 'paragraph',
          defaultOrder,
        },
      });

    it.each([
      { orders: [5, 3, 1], at: 4, next: 3 },
      { orders: [5, 3, 1], at: 5, next: 3 },
      { orders: [1, 3, 5], at: 4, next: 5 },
      { orders: [1, 3, 5], at: 3, next: 5 },
    ])('goes to its place: $at into $orders', async ({ orders, at, next }) => {
      feedOf(orders, { bof: true, eof: false });
      await arrives(at);
      const [entry, comesNext, decrease] = insert.mock.lastCall;
      expect(entry.id).toBe(`at ${at}`);
      expect(orders.find((defaultOrder) => comesNext({ defaultOrder }))).toBe(next);
      expect(decrease).toBe(component.isDescending);
      expect(append).not.toHaveBeenCalled();
      expect(prepend).not.toHaveBeenCalled();
    });

    it.each([
      { orders: [5, 3, 1], at: 6, added: 'before' },
      { orders: [5, 3, 1], at: 0, added: 'after' },
      { orders: [1, 3, 5], at: 0, added: 'before' },
      { orders: [1, 3, 5], at: 5, added: 'after' },
      { orders: [1, 3, 5], at: 6, added: 'after' },
    ])('stays $added the loaded ones when others come in between: $at', async (entry) => {
      feedOf(entry.orders, { bof: false, eof: false });
      await arrives(entry.at);
      expect(prepend).toHaveBeenCalledTimes(entry.added === 'before' ? 1 : 0);
      expect(append).toHaveBeenCalledTimes(entry.added === 'after' ? 1 : 0);
      expect(insert).not.toHaveBeenCalled();
    });
  });

  it('should parse new paragraph insert notification', () => {
    vi.spyOn(component['logbookScrollService'], 'appendToEOF').mockReturnValue(undefined);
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
    vi.spyOn(component['logbookScrollService'], 'appendToEOF').mockReturnValue(undefined);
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
    vi.spyOn(component['logbookScrollService'], 'appendToEOF').mockReturnValue(undefined);
    vi.spyOn(component['tagService'], 'addTags').mockReturnValue(undefined);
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
    vi.spyOn(component['logbookScrollService'], 'appendToEOF').mockReturnValue(undefined);
    vi.spyOn(component['logbookScrollService'], 'prependToBOF').mockReturnValue(undefined);
    let notificationMock: ChangeStreamNotification[] = [{ operationType: 'insert', content: {} }];
    component.parseNotification(notificationMock[0]);
    expect(component['logbookScrollService'].appendToEOF).toHaveBeenCalledTimes(0);
    expect(component['logbookScrollService'].prependToBOF).toHaveBeenCalledTimes(0);
  });

  it('should parse new image insert notification', () => {
    vi.spyOn(component['logbookScrollService'], 'appendToEOF').mockReturnValue(undefined);

    let notificationMock: ChangeStreamNotification[] = [
      {
        operationType: 'insert',
        content: { id: '123', snippetType: 'image', tags: [], linkType: 'paragraph' },
      },
    ];

    component.parseNotification(notificationMock[0]);
    expect(component['logbookScrollService'].appendToEOF).toHaveBeenCalledTimes(0);
  });

  it('waits for a reply to render before attaching its quote, without duplicates', async () => {
    const stream = new Subject<ChangeStreamNotification>();
    component['notificationService'].getNotification = () => stream;
    const scroll = component['logbookScrollService'];
    vi.spyOn(scroll, 'relax').mockResolvedValue(undefined);
    component.childSnippets.reset([]);
    let finishAppend: () => void;
    const reply = {
      parentId: component.config.filter.targetId,
      id: 'reply',
      snippetType: 'paragraph',
      linkType: 'paragraph',
      subsnippets: [],
    };
    vi.spyOn(scroll, 'appendToEOF').mockImplementation(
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
    await vi.advanceTimersByTimeAsync(0);
    expect(reply.subsnippets).toEqual([quote]);
  });

  it('attaches an early quote once, with updates and buffered deletion applied', async () => {
    const stream = new Subject<ChangeStreamNotification>();
    component['notificationService'].getNotification = () => stream;
    vi.spyOn(component['logbookScrollService'], 'relax').mockResolvedValue(undefined);
    const append = vi
      .spyOn(component['logbookScrollService'], 'appendToEOF')
      .mockResolvedValue(undefined);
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
    await vi.advanceTimersByTimeAsync(0);
    expect(append).toHaveBeenCalledTimes(1);
    expect(append).toHaveBeenCalledWith(parent);
    expect(parent.subsnippets).toEqual([
      expect.objectContaining({ id: 'quote', textcontent: 'v2' }),
    ]);
    expect(component['pendingSubsnippets'].size).toBe(0);
  });

  it('caps early children at 50 and expires them after five seconds without more notifications', async () => {
    vi.spyOn(component['logbookScrollService'], 'relax').mockResolvedValue(undefined);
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
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1000);
    void insert('newest');
    await vi.advanceTimersByTimeAsync(0);
    expect(component['pendingSubsnippets'].size).toBe(50);
    expect(component['pendingSubsnippets'].has('child-0')).toBe(false);
    await vi.advanceTimersByTimeAsync(3999);
    expect(component['pendingSubsnippets'].size).toBe(50);
    void insert('child-1'); // Duplicate delivery must not extend retention.
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1);
    expect([...component['pendingSubsnippets'].keys()]).toEqual(['newest']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(component['pendingSubsnippets'].size).toBe(0);
  });

  it('clears pending children and their timers on view change and destruction', async () => {
    const configs = new Subject<WidgetConfig[]>();
    component['views'].currentWidgetConfigs = configs;
    vi.spyOn(component, 'startNotificationManager').mockReturnValue(undefined);
    logbookItemDataServiceSpy.getCount.mockResolvedValue({ count: 0 });
    component.updateViewSubscription();
    const remove = vi.spyOn<any, any>(component, 'removePendingSubsnippet');
    component['bufferSubsnippet']({ id: 'old', parentId: 'missing' });
    configs.next(defaultConfig);
    await vi.advanceTimersByTimeAsync(0);
    expect(component['pendingSubsnippets'].size).toBe(0);
    component['bufferSubsnippet']({ id: 'new', parentId: 'missing' });
    component.ngOnDestroy();
    expect(component['pendingSubsnippets'].size).toBe(0);
    remove.mockClear();
    await vi.advanceTimersByTimeAsync(5000);
    expect(remove).not.toHaveBeenCalled();
  });

  it('passes view freshness through the real scroll initialization', async () => {
    const configs = new Subject<WidgetConfig[]>();
    component['views'].currentWidgetConfigs = configs;
    const scroll = component.logbookScrollService;
    const reset = vi.fn().mockName('reset');
    const reload = vi.fn().mockName('reload').mockResolvedValue(undefined);
    scroll.datasource = { adapter: { reset, reload } } as unknown as IDatasource;
    let finishOlder!: (value: { count: number }) => void;
    vi.spyOn(scroll['logbookItemDataService'], 'getCount')
      .mockReturnValueOnce(new Promise((resolve) => (finishOlder = resolve)))
      .mockReturnValueOnce(Promise.resolve({ count: 20 }))
      .mockReturnValueOnce(Promise.resolve({ count: 20 }));
    const start = vi
      .spyOn(component, 'startNotificationManager')
      .mockImplementation(() => undefined);
    component.updateViewSubscription();
    configs.next(defaultConfig);
    await vi.advanceTimersByTimeAsync(0);
    const newer = structuredClone(defaultConfig);
    configs.next(newer);
    await vi.advanceTimersByTimeAsync(0);
    expect(scroll.startIndex).toBe(19);
    finishOlder({ count: 10 });
    await vi.advanceTimersByTimeAsync(0);
    expect(scroll.startIndex).toBe(19);
    expect(scroll.config).toBe(newer[component.configIndex].config);
    expect(reset).toHaveBeenCalledTimes(3);
    expect(reload).toHaveBeenCalledTimes(3);
    expect(component.logbookCount).toBe(20);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('stops real scroll initialization when the owning component is destroyed', async () => {
    const configs = new Subject<WidgetConfig[]>();
    component['views'].currentWidgetConfigs = configs;
    const scroll = component.logbookScrollService;
    const reset = vi.fn().mockName('reset');
    const reload = vi.fn().mockName('reload').mockResolvedValue(undefined);
    scroll.datasource = { adapter: { reset, reload } } as unknown as IDatasource;
    scroll.startIndex = 123;
    let finishCount!: (value: { count: number }) => void;
    vi.spyOn(scroll['logbookItemDataService'], 'getCount').mockReturnValue(
      new Promise((resolve) => (finishCount = resolve)),
    );
    const start = vi
      .spyOn(component, 'startNotificationManager')
      .mockImplementation(() => undefined);
    component.updateViewSubscription();
    configs.next(defaultConfig);
    await vi.advanceTimersByTimeAsync(0);
    component.ngOnDestroy();
    finishCount({ count: 40 });
    await vi.advanceTimersByTimeAsync(0);
    expect(scroll.startIndex).toBe(123);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();
  });

  it('ignores an older count after a newer configuration has finished', async () => {
    const configs = new Subject<WidgetConfig[]>();
    component['views'].currentWidgetConfigs = configs;
    vi.spyOn(component['logbookScrollService'], 'initialize').mockResolvedValue(undefined);
    let finishOlder!: (value: { count: number }) => void;
    vi.spyOn(component['logbookItemDataService'], 'getCount')
      .mockReturnValueOnce(new Promise((resolve) => (finishOlder = resolve)))
      .mockReturnValueOnce(Promise.resolve({ count: 20 }));
    const start = vi
      .spyOn(component, 'startNotificationManager')
      .mockImplementation(() => undefined);
    component.updateViewSubscription();
    configs.next(defaultConfig);
    await vi.advanceTimersByTimeAsync(0);
    const newer = structuredClone(defaultConfig);
    configs.next(newer);
    await vi.advanceTimersByTimeAsync(0);
    expect(component.logbookCount).toBe(20);
    expect(start).toHaveBeenCalledTimes(1);
    finishOlder({ count: 10 });
    await vi.advanceTimersByTimeAsync(0);
    expect(component.logbookCount).toBe(20);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('does not request a count after a superseded initialization completes', async () => {
    const configs = new Subject<WidgetConfig[]>();
    component['views'].currentWidgetConfigs = configs;
    let finishOlder!: () => void;
    vi.spyOn(component['logbookScrollService'], 'initialize')
      .mockReturnValueOnce(new Promise<void>((resolve) => (finishOlder = resolve)))
      .mockReturnValueOnce(Promise.resolve());
    const count = vi.spyOn(component['logbookItemDataService'], 'getCount').mockResolvedValue({
      count: 20,
    });
    const start = vi
      .spyOn(component, 'startNotificationManager')
      .mockImplementation(() => undefined);
    component.updateViewSubscription();
    configs.next(defaultConfig);
    configs.next(structuredClone(defaultConfig));
    await vi.advanceTimersByTimeAsync(0);
    finishOlder();
    await vi.advanceTimersByTimeAsync(0);
    expect(count).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('does not register a destroyed timeline after initialization completes', async () => {
    const configs = new Subject<WidgetConfig[]>();
    component['views'].currentWidgetConfigs = configs;
    let finish: () => void;
    vi.spyOn(component['logbookScrollService'], 'initialize').mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const start = vi
      .spyOn(component, 'startNotificationManager')
      .mockImplementation(() => undefined);
    component.updateViewSubscription();
    configs.next(defaultConfig);
    component.ngOnDestroy();
    finish!();
    await vi.advanceTimersByTimeAsync(0);
    expect(start).not.toHaveBeenCalled();
  });

  it('does not register a destroyed timeline after its count completes', async () => {
    const configs = new Subject<WidgetConfig[]>();
    component['views'].currentWidgetConfigs = configs;
    vi.spyOn(component['logbookScrollService'], 'initialize').mockResolvedValue(undefined);
    let finish: (count: { count: number }) => void;
    const getCount = vi.spyOn(component['logbookItemDataService'], 'getCount').mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const start = vi
      .spyOn(component, 'startNotificationManager')
      .mockImplementation(() => undefined);
    component.updateViewSubscription();
    configs.next(defaultConfig);
    await vi.advanceTimersByTimeAsync(0);
    expect(getCount).toHaveBeenCalledExactlyOnceWith(component.config);
    const previousCount = component.logbookCount;
    component.ngOnDestroy();
    finish!({ count: previousCount + 7 });
    await vi.advanceTimersByTimeAsync(0);
    expect(component.logbookCount).toBe(previousCount);
    expect(start).not.toHaveBeenCalled();
  });

  it('fetches and attaches a buffered child moved to a rendered parent', async () => {
    vi.spyOn(component['logbookScrollService'], 'relax').mockResolvedValue(undefined);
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
    const fetchChild = vi
      .spyOn(component['logbookItemDataService'], 'getBasesnippet')
      .mockResolvedValue(savedChild);

    await component.parseNotification({
      operationType: 'update',
      id: child.id,
      content: { parentId: parent.id },
    });

    expect(fetchChild).toHaveBeenCalledTimes(1);

    expect(fetchChild).toHaveBeenCalledWith(child.id);
    expect(parent.subsnippets).toEqual([savedChild]);
    expect(component['pendingSubsnippets'].size).toBe(0);
  });

  it('updates and deletes an offscreen comment after its parent is loaded from the database', async () => {
    vi.spyOn(component['logbookScrollService'], 'relax').mockResolvedValue(undefined);
    vi.spyOn(component['logbookScrollService'], 'updateViewportEstimate').mockResolvedValue(
      undefined,
    );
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

  it('serializes two logbook streams and continues after a rejected handler', async () => {
    const first = new Subject<ChangeStreamNotification>();
    const second = new Subject<ChangeStreamNotification>();
    component.config = {
      ...component.config,
      filter: { ...component.config.filter, targetId: 'first', additionalLogbooks: ['second'] },
    };
    const notifications = vi
      .fn()
      .mockName('getNotification')
      .mockImplementation((id: string) => (id === 'first' ? first : second));
    component['notificationService'].getNotification = notifications;
    const events: string[] = [];
    let rejectFirst: (error: Error) => void;
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    vi.spyOn(component, 'parseNotification').mockImplementation((notification) => {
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
    await vi.advanceTimersByTimeAsync(0);
    expect(events).toEqual(['one', 'two', 'three']);
    expect(console.error).toHaveBeenCalledTimes(1);
    component.ngOnDestroy();
    second.next({ id: 'after-destroy' });
    await vi.advanceTimersByTimeAsync(0);
    expect(events).toEqual(['one', 'two', 'three']);
  });

  it('keeps healthy logbook notifications queued when another source errors', async () => {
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
    vi.spyOn(component, 'parseNotification').mockImplementation((notification) => {
      events.push(notification.id);
      return notification.id === 'one'
        ? new Promise<void>((resolve) => (finishFirst = resolve))
        : Promise.resolve();
    });
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    component.startNotificationManager();
    first.next({ id: 'one' });
    second.next({ id: 'two' });
    const error = new Error('source failed');
    first.error(error);
    second.next({ id: 'three' });
    expect(events).toEqual(['one']);
    finishFirst();
    await vi.advanceTimersByTimeAsync(0);
    expect(events).toEqual(['one', 'two', 'three']);
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith(
      'Logbook notification stream failed',
      'first',
      error,
    );
    second.next({ id: 'four' });
    await vi.advanceTimersByTimeAsync(0);
    expect(events).toEqual(['one', 'two', 'three', 'four']);
  });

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
    vi.spyOn(component['logbookItemDataService'], 'uploadParagraph').mockReturnValue(undefined);
    vi.spyOn(component, '_preparePatchPayload').mockReturnValue(expect.any(Object));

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
      expect.any(Object),
      expect.any(Object),
    );
    expect(component['logbookItemDataService'].uploadParagraph).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(String),
    );
  });

  it('should submit POST message', () => {
    vi.spyOn(component['logbookItemDataService'], 'uploadParagraph').mockReturnValue(undefined);
    vi.spyOn(component, '_preparePostPayload').mockReturnValue(expect.any(Object));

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
      expect.any(Object),
      expect.any(Object),
    );
    expect(component['logbookItemDataService'].uploadParagraph).toHaveBeenCalledWith(
      expect.any(Object),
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
      vi.spyOn(component['logbookScrollService'], 'remove').mockReturnValue(undefined);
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
    vi.spyOn(component['logbookItemDataService'], 'uploadParagraph').mockReturnValue(undefined);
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
    const snippetMock = {
      snippet: { id: '123' },
    } as SnippetComponent;
    vi.spyOn(component['childSnippets'], 'toArray').mockReturnValue([snippetMock]);
    const notificationMock: ChangeStreamNotification = { parentId: '123' };
    expect(component.findPos(notificationMock, 'id', 'parentId')[0]).toEqual(0);
  });

  it('should append subsnippets', async () => {
    const snippetMock = {
      snippet: { id: '123', updatedBy: 'aFiringUser' },
    } as SnippetComponent;
    vi.spyOn(component['childSnippets'], 'toArray').mockReturnValue([snippetMock]);
    const notificationMock: ChangeStreamNotification = {
      content: { parentId: '123', snippetType: 'edit' },
    };
    await component.fireEditCondition(notificationMock);
    expect(snippetMock.subsnippets).toEqual([notificationMock.content]);
  });

  it('should append grand subsnippets', async () => {
    const snippetMock = {
      snippet: { subsnippets: [{}] },
    } as SnippetComponent;
    vi.spyOn(component, 'findPos').mockReturnValue([0, 0]);
    vi.spyOn(component['childSnippets'], 'toArray').mockReturnValue([snippetMock]);
    const notificationMock: ChangeStreamNotification = {
      content: { parentId: '123', snippetType: 'edit' },
    };
    await component.fireEditCondition(notificationMock);
    expect(snippetMock.snippet.subsnippets[0].subsnippets).toEqual([notificationMock.content]);
  });

  it('should parse new edit notification', () => {
    vi.spyOn(component, 'fireEditCondition').mockReturnValue(undefined);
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
      const updateViewHeightsSpy = vi
        .spyOn(component, 'updateViewHeights')
        .mockImplementation(() => true);
      const isMobileSpy = vi.spyOn(component, 'isMobile');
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
      vi.spyOn(component['logbookItemDataService'], 'getCount').mockResolvedValue({ count: 10 });
      const goToSnippetIndexSpy = vi
        .spyOn(component['logbookScrollService'], 'goToSnippetIndex')
        .mockReturnValue(undefined);
      await component['scrollTo'](t as 'start' | 'end');
      expect(goToSnippetIndexSpy).toHaveBeenCalled();
      expect(vi.mocked(goToSnippetIndexSpy).mock.lastCall[0]).toEqual(t === 'end' ? 9 : 0);
    });
  });

  ['start', 'end'].forEach((t) => {
    it(`should test isAt ${t}`, () => {
      const stillToScrollToEndSpy = vi
        .spyOn<any, any>(component, 'stillToScrollToEnd')
        .mockReturnValue(undefined);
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
      vi.spyOn(component['logbookScrollService'], 'isEOF', 'get').mockReturnValue(t.scrollPosition);
      vi.spyOn(component['logbookScrollService'], 'isBOF', 'get').mockReturnValue(t.scrollPosition);
      const scrollWindowToSpy = vi
        .spyOn<any, any>(component, 'scrollWindowTo')
        .mockImplementation(() => true);
      const scrollToSpy = vi.spyOn<any, any>(component, 'scrollTo').mockImplementation(() => true);
      const scroll = component['logbookScrollService'];
      const align = vi.spyOn<any, any>(scroll, 'alignSearchAnchor').mockResolvedValue(undefined);
      void scroll.anchorSearchResult('selected');
      align.mockClear();
      const clearAnchor = vi.spyOn(scroll, 'clearSearchAnchor');
      component.scrollOnClickTo(t.position as 'end' | 'start');
      expect(clearAnchor).toHaveBeenCalledTimes(1);
      expect(scroll['searchAnchor']).toBeNull();
      if (t.scrollPosition) {
        expect(scrollWindowToSpy).toHaveBeenCalledTimes(1);
        expect(scrollWindowToSpy).toHaveBeenCalledWith(t.position);
      } else {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
        expect(scrollToSpy).toHaveBeenCalledWith(t.position);
      }
    });
  });

  it('should set mobile', () => {
    window.innerWidth = 10;
    component.isMobile();
    expect(component.mobile).toEqual(true);
  });

  describe('what would be lost on leaving', () => {
    const dialogWith = (originId: string, unsent: boolean) => {
      const content = Object.create(AddContentComponent.prototype);
      content.originId = originId;
      content.hasUnsent = () => unsent;
      return { componentInstance: content } as any;
    };

    it('counts an entry that is still being sent', async () => {
      let sent: () => void;
      vi.spyOn(component['logbookItemDataService'], 'uploadParagraph').mockReturnValue(
        new Promise<void>((resolve) => (sent = resolve)) as any,
      );
      component['logbookInfo'].logbookInfo = { ownerGroup: 'p1', accessGroups: [] };
      component.submitContent({ textcontent: '<p>Beam is back</p>' } as any);
      expect(component.hasUnsent()).toBe(true);
      sent();
      await Promise.resolve();
      expect(component.hasUnsent()).toBe(false);
    });

    describe('an entry the server did not take', () => {
      const entry = { textcontent: '<p>Beam is back</p>' } as any;
      let upload: any;

      beforeEach(async () => {
        vi.spyOn(console, 'error').mockReturnValue(undefined);
        upload = vi
          .spyOn(component['logbookItemDataService'], 'uploadParagraph')
          .mockRejectedValueOnce(new Error('500'))
          .mockResolvedValue(undefined);
        component['logbookInfo'].logbookInfo = { ownerGroup: 'p1', accessGroups: [] };
        component.submitContent(entry);
        await vi.waitFor(() => expect(component.failedEntries).toEqual([entry]));
      });

      it('is kept as unsent and shown with its actions', () => {
        expect(component.hasUnsent()).toBe(true);
        fixture.detectChanges();
        const bar = fixture.nativeElement.querySelector('.unsent');
        expect(bar.textContent).toContain('An entry was not sent.');
        const [discard, retry] = bar.querySelectorAll('button');
        expect(discard.textContent).toContain('Discard');
        expect(retry.textContent).toContain('Try again');
        retry.click();
        expect(upload).toHaveBeenCalledTimes(2);
        expect(component.failedEntries).toEqual([]);
      });

      it('can be sent again', async () => {
        component.retryFailedEntries();
        expect(upload).toHaveBeenCalledTimes(2);
        expect(upload.mock.lastCall[0].textcontent).toBe('<p>Beam is back</p>');
        await vi.waitFor(() => expect(component.hasUnsent()).toBe(false));
        expect(component.failedEntries).toEqual([]);
      });

      it('can be discarded', () => {
        component.discardFailedEntries();
        expect(component.hasUnsent()).toBe(false);
      });
    });

    it('adds only the quote again when a reply was saved without it', async () => {
      vi.spyOn(console, 'error').mockReturnValue(undefined);
      const reply = {
        textcontent: '<p>Agreed</p>',
        subsnippets: [{ textcontent: '<p>Beam is back</p>' }],
      } as any;
      const service = component['logbookItemDataService'];
      const paragraph = vi
        .spyOn(service, 'uploadParagraph')
        .mockRejectedValueOnce(new QuoteNotSavedError('reply-1', new Error('500')));
      const quote = vi.spyOn(service, 'uploadQuote').mockResolvedValue(undefined);
      component['logbookInfo'].logbookInfo = { ownerGroup: 'p1', accessGroups: [] };
      component.submitContent(reply);
      await vi.waitFor(() => expect(component.failedEntries).toEqual([reply]));

      component.retryFailedEntries();
      expect(paragraph).toHaveBeenCalledTimes(1);
      expect(quote).toHaveBeenCalledWith(
        expect.objectContaining({ subsnippets: reply.subsnippets }),
        'reply-1',
      );
      await vi.waitFor(() => expect(component.hasUnsent()).toBe(false));
    });

    it('counts an unsent entry in a dialog of this feed only', () => {
      const dialogs = vi.spyOn(component.dialog, 'openDialogs', 'get');
      dialogs.mockReturnValue([
        dialogWith('another feed', true),
        dialogWith(component.originId, false),
      ]);
      expect(component.hasUnsent()).toBe(false);
      dialogs.mockReturnValue([dialogWith(component.originId, true)]);
      expect(component.hasUnsent()).toBe(true);
      dialogs.mockRestore();
    });
  });

  it('should open dialog with or without last', () => {
    const dialogOpenMock = vi.spyOn(component.dialog, 'open').mockReturnValue(undefined);
    component.openDialog();
    expect(vi.mocked(dialogOpenMock).mock.lastCall[1].data['defaultTags']).toEqual(undefined);
    expect(vi.mocked(dialogOpenMock).mock.lastCall[1].data['originId']).toEqual(component.originId);
    expect(dialogOpenMock.mock.lastCall[1].closeOnNavigation).toBe(false);
  });

  it('starts a new entry in the dialog with the tags of the entry that stands last in the feed', () => {
    const dialogOpenMock = vi.spyOn(component.dialog, 'open').mockReturnValue(undefined);
    component['logbookScrollService'].datasource = { adapter: { eof: true } } as any;
    component.childSnippets.reset([
      { index: 40, snippet: { tags: ['handover'] } },
      { index: 38, snippet: { tags: ['S3'] } },
      { index: 39, snippet: { tags: ['analysis', 'report'] } },
    ] as any);
    component.openDialog();
    expect(dialogOpenMock.mock.lastCall[1].data['defaultTags']).toEqual(['handover']);
  });

  it('starts a new entry in the dialog with the tags of the top entry when the newest stand on top', () => {
    const dialogOpenMock = vi.spyOn(component.dialog, 'open').mockReturnValue(undefined);
    component.isDescending = true;
    component['logbookScrollService'].datasource = { adapter: { bof: true } } as any;
    component.childSnippets.reset([
      { index: 2, snippet: { tags: ['S3'] } },
      { index: 1, snippet: { tags: ['handover'] } },
      { index: 3, snippet: { tags: ['analysis', 'report'] } },
    ] as any);
    component.openDialog();
    expect(dialogOpenMock.mock.lastCall[1].data['defaultTags']).toEqual(['handover']);
  });

  it('starts a new entry without tags while the newest entries are not loaded', () => {
    const dialogOpenMock = vi.spyOn(component.dialog, 'open').mockReturnValue(undefined);
    component['logbookScrollService'].datasource = { adapter: { eof: false } } as any;
    component.childSnippets.reset([{ index: 12, snippet: { tags: ['last-year'] } }] as any);
    component.openDialog();
    expect(dialogOpenMock.mock.lastCall[1].data['defaultTags']).toBeUndefined();
  });

  it('sends an entry with the tags under the editor and leaves them as they are', () => {
    component.editorContentRef = {
      editorInstance: {
        getData: () => '<p>Beam is back</p>',
        setData: () => undefined,
        fileAttachments: [],
      },
    } as any;
    component.tagEditorRef = { tag: [{ name: 'series-b' }], addTyped: () => undefined } as any;
    component.childSnippets.reset([{ index: 1, snippet: { tags: ['block-12'] } }] as any);
    const submit = vi.spyOn(component, 'submitContent').mockResolvedValue(false);
    const tagsBefore = component.tag;
    component.addContent();
    expect(submit.mock.lastCall[0].tags).toEqual(['series-b']);
    expect(component.tag).toBe(tagsBefore);
  });

  it('sends only when the shortcut is pressed in the editor or its tags', () => {
    const add = vi.spyOn(component, 'addContent').mockReturnValue(undefined);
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
    press(fixture.nativeElement.querySelector('app-tag-editor'));
    expect(add).toHaveBeenCalledTimes(2);
  });

  it('sends the tag still being typed', () => {
    const submit = vi.spyOn(component, 'submitContent').mockResolvedValue(false);
    const tags = [{ name: 'shift' }];
    component.editorContentRef = {
      editorInstance: { getData: () => '<p>note</p>', fileAttachments: [], setData: vi.fn() },
    } as any;
    component.tagEditorRef = { tag: tags, addTyped: () => tags.push({ name: 'beamtime' }) } as any;
    component.addContent();
    expect(submit.mock.lastCall[0].tags).toEqual(['shift', 'beamtime']);
  });

  describe('the box for a new entry', () => {
    const box = (): HTMLElement => fixture.nativeElement.querySelector('.composer');
    const draft = (text: string) =>
      (component.editorContentRef = { editorInstance: { getData: () => text } } as any);

    afterEach(() => vi.useRealTimers());

    it('hides the editor tools until the box is used', () => {
      expect(box().classList).toContain('composer--rest');
      box().dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      fixture.detectChanges();
      expect(box().classList).toContain('composer--rest');
      box().dispatchEvent(new Event('pointerdown', { bubbles: true }));
      fixture.detectChanges();
      expect(box().classList).not.toContain('composer--rest');
    });

    it('hides the tools again when the cursor leaves an empty box', async () => {
      vi.useFakeTimers();
      draft('');
      component.wakeComposer();
      box().dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(300);
      fixture.detectChanges();
      expect(box().classList).toContain('composer--rest');
    });

    it('keeps the tools when the box is used again before they are hidden', async () => {
      vi.useFakeTimers();
      draft('');
      component.wakeComposer();
      box().dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(100);
      box().dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(300);
      fixture.detectChanges();
      expect(box().classList).not.toContain('composer--rest');
    });

    it('keeps the tools while the box holds a draft', async () => {
      vi.useFakeTimers();
      draft('<p>Beam is back</p>');
      component.wakeComposer();
      box().dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(300);
      fixture.detectChanges();
      expect(box().classList).not.toContain('composer--rest');
    });

    it('shows the tools for a typed key but not for a modifier key alone', () => {
      for (const key of ['Shift', 'Control', 'Alt', 'Meta']) {
        box().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      }
      fixture.detectChanges();
      expect(box().classList).toContain('composer--rest');
      box().dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }));
      fixture.detectChanges();
      expect(box().classList).not.toContain('composer--rest');
    });

    it('shows the tools when a shortcut puts the cursor in the editor', () => {
      const focus = vi.fn();
      component.editorClassRef = { editing: { view: { focus } } };
      component.setFocusToEditor();
      fixture.detectChanges();
      expect(focus).toHaveBeenCalled();
      expect(box().classList).not.toContain('composer--rest');
    });

    describe('when the editor is ready', () => {
      let focus: MockInstance;
      let listeners: Record<string, (...args: unknown[]) => void>;
      let keys: Record<string, { press: (...args: unknown[]) => void; options: unknown }>;
      const listen = (name: string, listener: (...args: unknown[]) => void) =>
        (listeners[name] = listener);
      const ready = () =>
        component.onEditorReady({
          plugins: { get: () => ({}) },
          ui: {
            getEditableElement: () => ({ parentElement: { insertBefore: () => undefined } }),
            view: { toolbar: { element: {} } },
            focusTracker: { isFocused: false, on: listen },
          },
          model: { document: { on: listen } },
          editing: { view: { focus } },
          keystrokes: {
            set: (key: string, press: (...args: unknown[]) => void, options: unknown) =>
              (keys[key] = { press, options }),
          },
        });
      const pointer = (fine: boolean) =>
        vi.stubGlobal('matchMedia', (query: string) => ({
          matches: query === '(pointer: fine)' && fine,
        }));

      beforeEach(() => {
        focus = vi.fn();
        listeners = {};
        keys = {};
      });

      afterEach(() => vi.unstubAllGlobals());

      it('puts the cursor in the editor where there is a mouse', () => {
        pointer(true);
        ready();
        expect(focus).toHaveBeenCalled();
      });

      it('leaves the cursor out on a touch screen, so no keyboard opens', () => {
        pointer(false);
        ready();
        expect(focus).not.toHaveBeenCalled();
      });

      it('shows the tools when text arrives without a key, as from a paste', () => {
        ready();
        draft('<p>Pasted</p>');
        listeners['change:data']();
        fixture.detectChanges();
        expect(box().classList).not.toContain('composer--rest');
      });

      it('shows the tools before Alt+F10 looks for them, and lets the editor move the cursor there', () => {
        ready();
        fixture.detectChanges();
        expect(box().classList).toContain('composer--rest');
        const cancel = vi.fn();
        keys['Alt+F10'].press({}, cancel);
        expect(box().classList).not.toContain('composer--rest');
        expect(cancel).not.toHaveBeenCalled();
        expect(keys['Alt+F10'].options).toEqual({ priority: 'high' });
      });

      it('hides the tools when the editor loses the cursor with nothing written', async () => {
        vi.useFakeTimers();
        ready();
        draft('');
        component.wakeComposer();
        listeners['change:isFocused'](undefined, 'isFocused', false);
        await vi.advanceTimersByTimeAsync(300);
        fixture.detectChanges();
        expect(box().classList).toContain('composer--rest');
      });
    });
  });

  it('should scrollToElement', async () => {
    const _id = '123';
    const config = { general: { title: 'Logbook view' } };
    const componentConfig = component.config;
    component['scrollToElementService']['$selectedItem'] = of({
      event: { id: _id },
      config: config,
    });
    const getIndexSpy = vi
      .spyOn(component['logbookItemDataService'], 'getIndex')
      .mockReturnValue(undefined);
    component['scrollToElement']();
    fixture.detectChanges();
    expect(getIndexSpy).toHaveBeenCalledWith(_id, componentConfig);
  });

  it('ignores a superseded search index lookup', async () => {
    const selections = new Subject();
    component['scrollToElementService'].$selectedItem = selections;
    let resolveOlder!: (index: number) => void;
    const older = new Promise<number>((resolve) => (resolveOlder = resolve));
    vi.spyOn(component['logbookItemDataService'], 'getIndex')
      .mockReturnValueOnce(older)
      .mockReturnValueOnce(Promise.resolve(119));
    const jump = vi.spyOn(component, 'goToSnippetIndex').mockResolvedValue(undefined);
    const anchor = vi
      .spyOn(component['logbookScrollService'], 'anchorSearchResult')
      .mockResolvedValue(undefined);
    component['scrollToElement']();

    selections.next({ event: { id: 'older' }, config: component.config });
    selections.next({ event: { id: 'newer' }, config: component.config });
    await vi.advanceTimersByTimeAsync(0);
    resolveOlder(248);
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.mocked(jump).mock.calls.map(([index]) => index)).toEqual([119]);
    expect(vi.mocked(anchor).mock.calls).toEqual([['newer']]);
  });

  ['wheel', 'pointerdown', 'keydown', 'other timeline'].forEach((reason) => {
    it(`cancels a pending lookup on ${reason}`, async () => {
      const selections = new Subject();
      component['scrollToElementService'].$selectedItem = selections;
      let finish!: (index: number) => void;
      vi.spyOn(component['logbookItemDataService'], 'getIndex').mockReturnValue(
        new Promise<number>((resolve) => (finish = resolve)),
      );
      const jump = vi.spyOn(component, 'goToSnippetIndex').mockResolvedValue(undefined);
      const anchor = vi
        .spyOn(component['logbookScrollService'], 'anchorSearchResult')
        .mockResolvedValue(undefined);
      component['scrollToElement']();
      selections.next({ event: { id: 'selected' }, config: component.config });
      if (reason === 'other timeline') {
        selections.next({ event: { id: 'other' }, config: { general: { title: 'Other' } } });
      } else {
        component.snippetContainerRef.nativeElement.dispatchEvent(new Event(reason));
      }
      finish(119);
      await vi.advanceTimersByTimeAsync(0);
      expect(jump).not.toHaveBeenCalled();
      expect(anchor).not.toHaveBeenCalled();
    });
  });

  it('does not restore an anchor after interaction during a pending jump', async () => {
    const selections = new Subject();
    component['scrollToElementService'].$selectedItem = selections;
    vi.spyOn(component['logbookItemDataService'], 'getIndex').mockResolvedValue(119);
    let finish!: () => void;
    vi.spyOn(component, 'goToSnippetIndex').mockReturnValue(
      new Promise<void>((resolve) => (finish = resolve)),
    );
    const anchor = vi
      .spyOn(component['logbookScrollService'], 'anchorSearchResult')
      .mockResolvedValue(undefined);
    component['scrollToElement']();
    selections.next({ event: { id: 'selected' }, config: component.config });
    await vi.advanceTimersByTimeAsync(0);
    component.cancelSearchJump();
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(anchor).not.toHaveBeenCalled();
  });

  it('does not start an old end jump after a newer search selection', async () => {
    let finishCount!: (value: { count: number }) => void;
    vi.spyOn(component['logbookItemDataService'], 'getCount').mockReturnValue(
      new Promise<{
        count: number;
      }>((resolve) => (finishCount = resolve)),
    );
    const jump = vi
      .spyOn(component['logbookScrollService'], 'goToSnippetIndex')
      .mockResolvedValue(undefined);
    void component['scrollTo']('end');
    const selections = new Subject();
    component['scrollToElementService'].$selectedItem = selections;
    vi.spyOn(component['logbookItemDataService'], 'getIndex').mockResolvedValue(119);
    vi.spyOn(component['logbookScrollService'], 'anchorSearchResult').mockResolvedValue(undefined);
    component['scrollToElement']();
    selections.next({ event: { id: 'newer' }, config: component.config });
    await vi.advanceTimersByTimeAsync(0);
    finishCount({ count: 320 });
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.mocked(jump).mock.calls.map(([index]) => index)).toEqual([119]);
  });

  it('does not restore an older anchor when its jump completes last', async () => {
    const selections = new Subject();
    component['scrollToElementService'].$selectedItem = selections;
    vi.spyOn(component['logbookItemDataService'], 'getIndex')
      .mockReturnValueOnce(Promise.resolve(248))
      .mockReturnValueOnce(Promise.resolve(119));
    let finishOlder!: () => void;
    const older = new Promise<void>((resolve) => (finishOlder = resolve));
    const jump = vi
      .spyOn(component, 'goToSnippetIndex')
      .mockReturnValueOnce(older)
      .mockReturnValueOnce(Promise.resolve());
    const anchor = vi
      .spyOn(component['logbookScrollService'], 'anchorSearchResult')
      .mockResolvedValue(undefined);
    component['scrollToElement']();

    selections.next({ event: { id: 'older' }, config: component.config });
    await vi.advanceTimersByTimeAsync(0);
    selections.next({ event: { id: 'newer' }, config: component.config });
    await vi.advanceTimersByTimeAsync(0);
    finishOlder();
    await vi.advanceTimersByTimeAsync(0);

    expect(jump.mock.calls.map(([index]) => index)).toEqual([248, 119]);
    expect(anchor.mock.calls).toEqual([['newer']]);
  });
  it('reloads the filtered timeline for a replacement without appending a duplicate', async () => {
    const count = vi.spyOn(component['logbookItemDataService'], 'getCount').mockResolvedValue({
      count: 7,
    });
    const reload = vi.spyOn(component.logbookScrollService, 'reload').mockResolvedValue(undefined);
    const append = vi
      .spyOn(component.logbookScrollService, 'appendToEOF')
      .mockImplementation(() => undefined);
    const content = { id: 'replaced', snippetType: 'paragraph', textcontent: 'new' };
    await component.parseNotification({ id: content.id, operationType: 'replace', content });
    expect(count).toHaveBeenCalledWith(component.config);
    expect(component.logbookCount).toBe(7);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(append).not.toHaveBeenCalled();
  });

  it('does not reload a superseded view after a replacement count resolves', async () => {
    let finish!: (result: { count: number }) => void;
    const reload = vi.spyOn(component.logbookScrollService, 'reload').mockResolvedValue(undefined);
    vi.spyOn(component['logbookItemDataService'], 'getCount').mockReturnValue(
      new Promise((resolve) => (finish = resolve)),
    );
    const pending = component.parseNotification({
      id: 'replaced',
      operationType: 'replace',
      content: { id: 'replaced' },
    });
    component.config = { ...component.config };
    finish({ count: 7 });
    await pending;
    expect(reload).not.toHaveBeenCalled();
    expect(component.logbookCount).toBe(10);
  });

  describe('following the newest entry', () => {
    let feed: HTMLElement;
    let height: number;
    let beyondEnd: number;

    const scrolledTo = (top: number) => {
      feed.scrollTop = top;
      feed.dispatchEvent(new Event('scroll'));
    };
    const readerScrollsTo = (top: number) => {
      feed.dispatchEvent(new Event('wheel'));
      scrolledTo(top);
    };

    beforeEach(() => {
      feed = component.snippetContainerRef.nativeElement;
      height = 1000;
      beyondEnd = 0;
      let top = 0;
      Object.defineProperties(feed, {
        scrollHeight: { get: () => height, configurable: true },
        clientHeight: { value: 400, configurable: true },
        scrollTop: {
          get: () => top,
          set: (value: number) => (top = Math.min(value, height - 400 + beyondEnd)),
          configurable: true,
        },
      });
      component.isDescending = false;
      component['logbookScrollService'].datasource = { adapter: { eof: true } } as any;
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
        callback(0);
        return 0;
      });
    });

    describe('after the reader sends an entry', () => {
      let upload: ReturnType<typeof vi.fn>;
      const scroll = () => component['logbookScrollService'];

      const send = (text = '<p>Beam is back</p>') => {
        component.editorContentRef = {
          editorInstance: { getData: () => text, setData: () => undefined, fileAttachments: [] },
        } as any;
        component.tagEditorRef = { tag: [], addTyped: () => undefined } as any;
        component.addContent();
      };

      const arrives = async (defaultOrder: number) => {
        await component.parseNotification({
          operationType: 'insert',
          content: {
            id: `arrival-${defaultOrder}`,
            parentId: component.config.filter.targetId,
            snippetType: 'paragraph',
            linkType: 'paragraph',
            defaultOrder,
          },
        });
        await vi.advanceTimersByTimeAsync(100);
      };

      beforeEach(async () => {
        await vi.advanceTimersByTimeAsync(100);
        component['logbookInfo'].logbookInfo = { ownerGroup: 'p1', accessGroups: [] };
        upload = vi.fn().mockResolvedValue(undefined);
        component['logbookItemDataService'].uploadParagraph = upload as any;
        component.childSnippets.reset([
          { index: 0, snippet: { id: 'a', defaultOrder: 1 } },
          { index: 1, snippet: { id: 'b', defaultOrder: 3 } },
        ] as any);
        vi.spyOn(scroll(), 'isEOF', 'get').mockReturnValue(true);
        vi.spyOn(scroll(), 'isBOF', 'get').mockReturnValue(true);
        vi.spyOn(scroll(), 'appendToEOF').mockImplementation(async () => {
          height += 100;
        });
        vi.spyOn(scroll(), 'prependToBOF').mockImplementation(async () => {
          height += 100;
        });
        scrolledTo(600);
      });

      it('follows an entry that arrives after a newer one', async () => {
        const insert = vi.spyOn(scroll(), 'insertBefore');
        insert.mockImplementation(async () => void (height += 100));
        await arrives(2);
        expect(insert).toHaveBeenCalledTimes(1);
        expect(feed.scrollTop).toBe(height - 400);
      });

      it('follows one that the list moves the feed for, just after the reader scrolled', async () => {
        readerScrollsTo(300);
        readerScrollsTo(600);
        vi.mocked(scroll().appendToEOF).mockImplementation(async () => {
          await Promise.resolve();
          height += 100;
          scrolledTo(580);
          return undefined;
        });
        await arrives(5);
        expect(feed.scrollTop).toBe(height - 400);
      });

      it('lets the reader scroll away while one is taken in', async () => {
        vi.mocked(scroll().appendToEOF).mockImplementation(async () => {
          await Promise.resolve();
          height += 100;
          readerScrollsTo(580);
          return undefined;
        });
        await arrives(5);
        expect(feed.scrollTop).toBe(580);
      });

      it('follows again when the reader comes back to the end just after one arrived', async () => {
        readerScrollsTo(300);
        await arrives(5);
        scrolledTo(height - 400);
        await arrives(6);
        expect(feed.scrollTop).toBe(height - 400);
      });

      it('does not move to the end of what is loaded while the newest entry is missing', async () => {
        vi.spyOn(scroll(), 'isEOF', 'get').mockReturnValue(false);
        await arrives(5);
        expect(feed.scrollTop).toBe(600);
      });

      it('leaves the reader where they scrolled to when more entries arrive', async () => {
        send();
        await vi.advanceTimersByTimeAsync(0);
        readerScrollsTo(200);
        await arrives(5);
        await arrives(6);
        expect(feed.scrollTop).toBe(200);
      });

      it('leaves the reader at the entry they jumped to when more entries arrive', async () => {
        const selections = new Subject();
        component['scrollToElementService'].$selectedItem = selections as any;
        vi.spyOn(component['logbookItemDataService'], 'getIndex').mockResolvedValue(0);
        vi.spyOn(component, 'goToSnippetIndex').mockImplementation(async () => scrolledTo(150));
        vi.spyOn(scroll(), 'anchorSearchResult').mockResolvedValue(undefined);
        send();
        await vi.advanceTimersByTimeAsync(0);
        component['scrollToElement']();
        selections.next({ event: { id: 'a' }, config: component.config });
        await vi.advanceTimersByTimeAsync(0);
        await arrives(5);
        expect(feed.scrollTop).toBe(150);
      });

      it('does not move to the entry once it is saved if the reader scrolled away meanwhile', async () => {
        let saved: () => void;
        upload.mockReturnValueOnce(new Promise<void>((r) => (saved = r)));
        const scrollTo = vi.spyOn<any, any>(component, 'scrollTo');
        send();
        readerScrollsTo(200);
        saved();
        await vi.advanceTimersByTimeAsync(100);
        await arrives(5);
        expect(feed.scrollTop).toBe(200);
        expect(scrollTo).not.toHaveBeenCalled();
      });

      it('moves to the entry once it is saved, also from older entries', async () => {
        readerScrollsTo(200);
        vi.spyOn(scroll(), 'isEOF', 'get').mockReturnValue(false);
        const scrollTo = vi.spyOn<any, any>(component, 'scrollTo').mockResolvedValue(undefined);
        send();
        await vi.advanceTimersByTimeAsync(0);
        expect(scrollTo).toHaveBeenCalledWith('end');
      });

      it('does nothing for an empty or failed send', async () => {
        readerScrollsTo(200);
        send('');
        expect(upload).not.toHaveBeenCalled();
        vi.spyOn(console, 'error').mockReturnValue(undefined);
        upload.mockRejectedValueOnce(new Error('500'));
        send();
        await vi.advanceTimersByTimeAsync(0);
        await arrives(5);
        expect(feed.scrollTop).toBe(200);
      });

      it('keeps the reader in place in a feed with the newest on top', async () => {
        component.isDescending = true;
        scrolledTo(300);
        await arrives(10);
        expect(feed.scrollTop).toBe(300);
        scrolledTo(10);
        await arrives(11);
        expect(feed.scrollTop).toBe(0);
      });
    });

    describe('while entries arrive with the newest on top', () => {
      const rowHeight = 120;

      const arrive = async (...orders: number[]) => {
        for (const defaultOrder of orders) {
          await component.parseNotification({
            operationType: 'insert',
            content: {
              id: `arrival-${defaultOrder}`,
              parentId: component.config.filter.targetId,
              snippetType: 'paragraph',
              linkType: 'paragraph',
              defaultOrder,
            },
          });
        }
      };
      beforeEach(async () => {
        await vi.advanceTimersByTimeAsync(100);
        component.isDescending = true;
        height = 5000;
        component.childSnippets.reset([
          { index: 0, snippet: { id: 'b', defaultOrder: 3 } },
          { index: 1, snippet: { id: 'a', defaultOrder: 1 } },
        ] as any);
        const list = component['logbookScrollService'];
        vi.spyOn(list, 'isBOF', 'get').mockReturnValue(true);
        vi.spyOn(list, 'isEOF', 'get').mockReturnValue(false);
        // The list keeps what the reader sees in place; the browser tells of that a frame later.
        const takeIn = async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
          height += rowHeight;
          feed.scrollTop += rowHeight;
          setTimeout(() => feed.dispatchEvent(new Event('scroll')), 16);
        };
        vi.spyOn(list, 'prependToBOF').mockImplementation(takeIn);
        vi.spyOn(list, 'insertBefore').mockImplementation(takeIn);
      });

      it.each([
        { state: 'in order', orders: [10, 11, 12, 13] },
        { state: 'in mixed order', orders: [13, 2, 10, 2.5] },
      ])('shows the newest of several that arrive at once $state', async ({ orders }) => {
        const arrived = arrive(...orders);
        await vi.advanceTimersByTimeAsync(300);
        await arrived;
        expect(feed.scrollTop).toBe(0);
      });

      it('shows those that arrive as soon as the reader is back at the top', async () => {
        readerScrollsTo(600);
        readerScrollsTo(0);
        const arrived = arrive(10, 11);
        await vi.advanceTimersByTimeAsync(300);
        await arrived;
        expect(feed.scrollTop).toBe(0);
      });

      it('shows one that arrives on the last bit of the way to the top', async () => {
        readerScrollsTo(600);
        readerScrollsTo(40);
        const arrived = arrive(10);
        await vi.advanceTimersByTimeAsync(10);
        readerScrollsTo(0);
        await vi.advanceTimersByTimeAsync(300);
        await arrived;
        expect(feed.scrollTop).toBe(0);
      });

      it('shows one that arrives while the list bounces back from beyond the top', async () => {
        readerScrollsTo(600);
        readerScrollsTo(-16);
        const arrived = arrive(10);
        await vi.advanceTimersByTimeAsync(10);
        scrolledTo(-6);
        scrolledTo(0);
        await vi.advanceTimersByTimeAsync(300);
        await arrived;
        expect(feed.scrollTop).toBe(0);
      });

      it.each([
        { where: 'a little', top: 60 },
        { where: 'to the oldest entry', top: 4600 },
      ])('lets the reader scroll away $where while one is taken in', async ({ top }) => {
        const arrived = arrive(10, 11);
        await vi.advanceTimersByTimeAsync(10);
        readerScrollsTo(top);
        await vi.advanceTimersByTimeAsync(300);
        await arrived;
        expect(feed.scrollTop).toBe(top + 2 * rowHeight);
      });

      it('leaves the reader at older entries while the ones above them are loaded', async () => {
        const list = component['logbookScrollService'];
        vi.spyOn(list, 'isBOF', 'get').mockReturnValue(false);
        vi.mocked(list.prependToBOF).mockImplementation(async () => {
          height += 2000;
          feed.scrollTop += 2000;
        });
        readerScrollsTo(600);
        readerScrollsTo(20);
        await arrive(10);
        await vi.advanceTimersByTimeAsync(100);
        expect(feed.scrollTop).toBe(2020);
      });

      it('moves to what the reader sent, although others wrote meanwhile', async () => {
        let saved: () => void;
        component['logbookInfo'].logbookInfo = { ownerGroup: 'p1', accessGroups: [] };
        component['logbookItemDataService'].uploadParagraph = () =>
          new Promise<any>((resolve) => (saved = () => resolve(undefined)));
        component.editorContentRef = {
          editorInstance: {
            getData: () => '<p>Beam is back</p>',
            setData: () => undefined,
            fileAttachments: [],
          },
        } as any;
        component.tagEditorRef = { tag: [], addTyped: () => undefined } as any;
        readerScrollsTo(1000);
        component.addContent();
        const arrived = arrive(10);
        await vi.advanceTimersByTimeAsync(100);
        await arrived;
        expect(feed.scrollTop).toBe(1000 + rowHeight);
        saved();
        await vi.advanceTimersByTimeAsync(0);
        expect(feed.scrollTop).toBe(0);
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
      vi.mocked(window.requestAnimationFrame).mockImplementation(
        (callback: FrameRequestCallback) => {
          frames.push(callback);
          return frames.length;
        },
      );
      scrolledTo(600);
      const booked = frames.length;
      height = 1300;
      component.onEntryResized();
      expect(feed.scrollTop, 'moved with the change, no frame in between').toBe(900);
      expect(frames.length - booked, 'one more look is booked for the next frame').toBe(1);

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

    it('lets the reader scroll up a little from the newest entry', () => {
      scrolledTo(600);
      feed.dispatchEvent(new Event('wheel'));
      scrolledTo(570);
      height = 1300;
      component.onEntryResized();
      expect(feed.scrollTop).toBe(570);
    });

    it('keeps following when the list gets shorter just after the reader came back to the end', () => {
      readerScrollsTo(300);
      readerScrollsTo(600);
      height = 900;
      scrolledTo(600);
      height = 1300;
      component.onEntryResized();
      expect(feed.scrollTop).toBe(900);
    });

    it('keeps following when the list bounces back from beyond its end', () => {
      readerScrollsTo(300);
      beyondEnd = 20;
      for (const top of [600, 612, 606, 600]) readerScrollsTo(top);
      beyondEnd = 0;
      height = 1300;
      component.onEntryResized();
      expect(feed.scrollTop).toBe(900);
    });

    it('does not start to follow when the list gets shorter just after the reader scrolled up', () => {
      scrolledTo(600);
      readerScrollsTo(300);
      height = 650;
      scrolledTo(300);
      height = 1300;
      component.onEntryResized();
      expect(feed.scrollTop).toBe(250);
    });

    it('keeps following after a click that does not scroll', () => {
      scrolledTo(600);
      feed.dispatchEvent(new Event('pointerdown'));
      height = 1300;
      component.onEntryResized();
      expect(feed.scrollTop).toBe(900);
    });

    describe('while the reader presses on the feed', () => {
      let now: number;
      const press = (pointerType: string, on: HTMLElement = feed) =>
        on.dispatchEvent(
          new PointerEvent('pointerdown', { pointerType, buttons: 1, bubbles: true }),
        );
      const at = (time: number, happens: () => void) => {
        now = time;
        happens();
      };
      const follows = () => {
        height += 300;
        component.onEntryResized();
        return feed.scrollTop === height - 400;
      };

      beforeEach(() => {
        now = 0;
        vi.spyOn(performance, 'now').mockImplementation(() => now);
        scrolledTo(600);
      });

      it('lets them scroll away after they rested on the scroll bar', () => {
        press('mouse');
        at(100, () => window.dispatchEvent(new PointerEvent('pointermove', { buttons: 1 })));
        at(1200, () => scrolledTo(250));
        expect(follows()).toBe(false);
        expect(feed.scrollTop).toBe(250);
      });

      it('lets them scroll away with a finger that rested first, and back, until it is lifted', () => {
        press('touch');
        at(1200, () => window.dispatchEvent(new PointerEvent('pointercancel')));
        at(3000, () => scrolledTo(250));
        expect(follows()).toBe(false);
        at(5000, () => scrolledTo(height - 400));
        expect(follows()).toBe(true);

        at(7000, () => feed.dispatchEvent(new Event('touchend')));
        at(9000, () => scrolledTo(250));
        expect(follows(), 'the feed moved by itself').toBe(true);
      });

      it('hears that a finger is lifted from an entry that is no longer drawn', () => {
        const entry = feed.appendChild(document.createElement('p'));
        press('touch', entry);
        entry.remove();
        entry.dispatchEvent(new Event('touchend'));
        at(2000, () => scrolledTo(250));
        expect(follows()).toBe(true);
      });

      it('counts what a pen scrolls once the browser takes over', () => {
        press('pen');
        at(1200, () => window.dispatchEvent(new PointerEvent('pointercancel')));
        at(1300, () => scrolledTo(250));
        expect(follows()).toBe(false);
      });

      it.each(['pointerup', 'pointermove'])('is over with a %s without a button', (type) => {
        press('mouse');
        at(2000, () => window.dispatchEvent(new PointerEvent(type, { buttons: 0 })));
        scrolledTo(250);
        expect(follows()).toBe(true);
      });

      it('does not take its own way to the newest entry for theirs', () => {
        press('mouse');
        at(700, () => {
          expect(follows()).toBe(true);
          height += 300;
          feed.dispatchEvent(new Event('scroll'));
        });
        expect(follows(), 'more entries arrived before the browser told of the jump').toBe(true);
        window.dispatchEvent(new PointerEvent('pointerup'));
        at(1000, () => scrolledTo(250));
        expect(follows(), 'the jump did not prolong the time their input counts').toBe(true);
      });
    });

    it('does not scroll in the next frame once the newest entries are no longer loaded', () => {
      const frames: FrameRequestCallback[] = [];
      vi.mocked(window.requestAnimationFrame).mockImplementation(
        (callback: FrameRequestCallback) => {
          frames.push(callback);
          return frames.length;
        },
      );
      scrolledTo(600);
      component.onEntryResized();
      const adapter = component['logbookScrollService'].datasource.adapter as { eof: boolean };
      adapter.eof = false;
      height = 1300;
      frames.splice(0).forEach((frame) => frame(0));
      expect(feed.scrollTop).toBe(600);
    });

    it('follows again once the reader is back at the newest entry', () => {
      feed.dispatchEvent(new Event('pointerdown'));
      scrolledTo(100);
      scrolledTo(580);
      height = 1300;
      component.onEntryResized();
      expect(feed.scrollTop).toBe(900);
    });

    it('does not follow at the end of what is loaded while newer entries are missing', () => {
      const adapter = component['logbookScrollService'].datasource.adapter as { eof: boolean };
      feed.dispatchEvent(new Event('wheel'));
      scrolledTo(100);
      adapter.eof = false;
      scrolledTo(600);
      adapter.eof = true;
      height = 1300;
      component.onEntryResized();
      expect(feed.scrollTop).toBe(600);
    });

    it('does not follow again when the feed is moved to the newest entry without the reader', () => {
      const now = vi.spyOn(performance, 'now').mockReturnValue(0);
      feed.dispatchEvent(new Event('wheel'));
      scrolledTo(100);
      now.mockReturnValue(5000);
      scrolledTo(600);
      height = 1300;
      component.onEntryResized();
      expect(feed.scrollTop).toBe(600);
    });

    it('stops following as soon as the reader picks an entry to jump to', () => {
      const selections = new Subject();
      component['scrollToElementService'].$selectedItem = selections as any;
      vi.spyOn(component['logbookItemDataService'], 'getIndex').mockReturnValue(
        new Promise(() => undefined) as any,
      );
      component['scrollToElement']();
      selections.next({ event: { id: 'picked' }, config: component.config });
      scrolledTo(100);
      component.onEntryResized();
      expect(feed.scrollTop).toBe(100);
    });

    it('stops following when the reader jumps to an entry', async () => {
      const selections = new Subject();
      component['scrollToElementService'].$selectedItem = selections as any;
      vi.spyOn(component['logbookItemDataService'], 'getIndex').mockResolvedValue(3);
      vi.spyOn(component, 'goToSnippetIndex').mockResolvedValue(undefined);
      vi.spyOn(component['logbookScrollService'], 'anchorSearchResult').mockResolvedValue(
        undefined,
      );
      component['scrollToElement']();
      selections.next({ event: { id: 'picked' }, config: component.config });
      await vi.advanceTimersByTimeAsync(0);
      scrolledTo(100);
      component.onEntryResized();
      expect(feed.scrollTop).toBe(100);
    });

    it('stays at the entry jumped to, although the list is empty on the way there', async () => {
      const selections = new Subject();
      component['scrollToElementService'].$selectedItem = selections as any;
      vi.spyOn(component['logbookItemDataService'], 'getIndex').mockResolvedValue(3);
      vi.spyOn(component['logbookScrollService'], 'anchorSearchResult').mockResolvedValue(
        undefined,
      );
      const adapter = component['logbookScrollService'].datasource.adapter as { eof: boolean };
      vi.spyOn(component, 'goToSnippetIndex').mockImplementation(async () => {
        adapter.eof = false;
        height = 410;
        scrolledTo(0);
        height = 1000;
        adapter.eof = true;
      });
      component['scrollToElement']();
      selections.next({ event: { id: 'picked' }, config: component.config });
      await vi.advanceTimersByTimeAsync(0);
      scrolledTo(100);
      component.onEntryResized();
      expect(feed.scrollTop).toBe(100);
    });
  });
});

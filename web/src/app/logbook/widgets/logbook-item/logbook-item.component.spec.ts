import { Basesnippets } from '@model/basesnippets';
import { DashboardState } from '@shared/dashboard-state';
import { SearchSelection } from '../../core/scroll-to-element.service';
import { deferred } from 'src/testing/deferred';
import type { SnippetComponent } from '../../core/snippet/snippet.component';
import type { MockInstance } from 'vitest';
import { ResizedDirective } from '@shared/directives/resized.directive';
import { ResizedStubDirective } from 'src/testing/resized-stub.directive';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialogModule, MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { LogbookItemComponent } from './logbook-item.component';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { ChangeStreamService } from '@shared/change-stream.service';
import { AddContentService } from '@shared/add-content.service';
import { AddContentComponent } from '@shared/add-content/add-content.component';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { SnackbarService } from '@shared/snackbar.service';
import { Observable, Subject, of, throwError } from 'rxjs';
import { WidgetConfig, WidgetItemConfig } from '@model/config';
import { Logbooks } from '@model/logbooks';
import { IDatasource } from 'ngx-ui-scroll';
import { ChangeStreamNotification } from '@shared/changestreamnotification.model';
import { matchesFeed } from '../../core/logbook-feed';
import { AppConfigService } from 'src/app/app-config.service';
import { Component, ChangeDetectionStrategy, input } from '@angular/core';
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

class SnackbarServiceMock {
  showNotice(): undefined {
    return undefined;
  }
}

describe('live feed membership', () => {
  it.each([
    ['comment', 'entry', true],
    ['quote', 'entry', true],
    ['paragraph', 'other', false],
    ['paragraph', 'extra', true],
  ] as const)('matches %s with parent %s', (linkType, parentId, expected) => {
    expect(
      matchesFeed({ targetId: 'book', additionalLogbooks: ['extra'] }, { linkType, parentId }),
    ).toBe(expected);
  });

  it.each([
    { tags: ['blue'], expected: true },
    { tags: [], expected: false },
    { tags: ['hidden'], expected: false },
    { tags: ['blue', 'hidden'], expected: false },
  ])('matches any included tag unless excluded for $tags', ({ tags, expected }) => {
    const filter = { targetId: 'book', tags: ['red', 'blue'], excludeTags: ['hidden'] };
    expect(matchesFeed(filter, { parentId: 'book', tags })).toBe(expected);
  });
});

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
  let component: LogbookItemComponent;
  let fixture: ComponentFixture<LogbookItemComponent>;
  let defaultConfig: WidgetConfig[] = [
    {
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

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MatDialogModule, BrowserAnimationsModule, LogbookItemComponent],
      providers: [
        DashboardState,
        MatSnackBarModule,
        { provide: MAT_DIALOG_DATA, useValue: {} },
        { provide: MatDialogRef, useValue: {} },
        { provide: ChangeStreamService, useClass: ChangeStreamServiceMock },
        { provide: AddContentService, useClass: AddContentService },
        { provide: LogbookInfoService, useClass: LogbookInfoServiceMock },
        { provide: SnackbarService, useClass: SnackbarServiceMock },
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
    fixture.componentRef.setInput('config', defaultConfig[1].config);
    vi.spyOn(component.logbookScrollService, 'bufferedRows').mockResolvedValue([]);
    vi.spyOn(component.logbookScrollService, 'updateViewportEstimate').mockResolvedValue(undefined);
    component.feed.config = component.config;
    window.innerWidth = 2000;
    fixture.detectChanges();
    component.feed.count.set(10);
  });

  function setConfig(config: WidgetItemConfig = structuredClone(defaultConfig[1].config)): void {
    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();
  }

  it('shows and hides Newest on a scroll within the same buffered page', async () => {
    fixture.autoDetectChanges();
    const viewport = fixture.nativeElement.querySelector('.logbook-content') as HTMLElement;
    component.config = { ...component.config, view: { order: ['defaultOrder DESC'] } };
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    const newest = () => fixture.nativeElement.querySelector('button.float');
    expect(newest()).toBeNull();
    viewport.scrollTop = 80;
    viewport.dispatchEvent(new Event('scroll'));
    await vi.advanceTimersByTimeAsync(20);
    expect(newest()).not.toBeNull();
    viewport.scrollTop = 0;
    viewport.dispatchEvent(new Event('scroll'));
    await vi.advanceTimersByTimeAsync(20);
    expect(newest()).toBeNull();
  });

  it('hides Newest when the last tall entry disappears without a scroll event', async () => {
    fixture.autoDetectChanges();
    const viewport = fixture.nativeElement.querySelector('.logbook-content');
    Object.defineProperty(viewport, 'scrollHeight', { value: 800, configurable: true });
    component.feed.count.set(1);
    await vi.advanceTimersByTimeAsync(50);
    expect(fixture.nativeElement.querySelector('button.float')).not.toBeNull();
    Object.defineProperty(viewport, 'scrollHeight', { value: 0 });
    component.feed.count.set(0);
    await vi.advanceTimersByTimeAsync(50);
    expect(fixture.nativeElement.querySelector('button.float')).toBeNull();
  });

  it('subscribes to a superset of matching tags and checks precise conditions locally', () => {
    const join = vi.fn().mockReturnValue(new Subject<ChangeStreamNotification>());
    component.feed['changes'].getNotification = join;
    component.feed.config = {
      ...component.config,
      filter: {
        targetId: 'a',
        tags: ['old'],
        tagConditions: [
          { mode: 'none', tags: ['test'] },
          { mode: 'exactlyOne', tags: ['red', 'blue'] },
        ],
      },
    };
    component.feed.start();
    expect(join.mock.calls[0][1].filter.tags).toEqual(['red', 'blue']);
    const filter = component.feed.config.filter;
    expect(matchesFeed(filter, { parentId: 'a', tags: ['red', 'blue'] })).toBe(false);
    expect(matchesFeed(filter, { parentId: 'a', tags: ['blue'] })).toBe(true);
    expect(matchesFeed(filter, { parentId: 'a', tags: ['blue', 'test'] })).toBe(false);
  });

  it('catches up once after simultaneous joins and drops registrations on teardown', async () => {
    const stream = new Subject<ChangeStreamNotification>();
    const join = vi.fn().mockReturnValue(stream);
    component.feed['changes'].getNotification = join;
    component.feed.config = component.config = {
      ...component.config,
      filter: { targetId: 'a', additionalLogbooks: ['b', 'a'] },
    };
    const handle = vi.spyOn(component.feed, 'apply').mockResolvedValue(undefined);
    component.feed.start();
    expect(join.mock.calls.map(([id]) => id)).toEqual(['a', 'b']);
    for (const call of join.mock.calls) call[2].onReady();
    await vi.advanceTimersByTimeAsync(1);
    expect(handle).toHaveBeenCalledExactlyOnceWith({ operationType: 'join' });
    fixture.destroy();
    expect(stream.observed).toBe(false);
  });

  function prepareJoin() {
    const scroll = component.logbookScrollService;
    scroll.datasource = { adapter: { bufferInfo: { firstIndex: 3 } } } as IDatasource;
    const rows = [{ id: 'entry', subsnippets: [] }];
    vi.mocked(scroll.bufferedRows).mockResolvedValue(rows);
    const reload = vi.spyOn(scroll, 'reload').mockResolvedValue(undefined);
    const data = component['logbookItemDataService'];
    const count = vi.spyOn(data, 'getCount$').mockReturnValue(of({ count: 10 }));
    const page = vi.spyOn(data, 'getDataBuffer$').mockReturnValue(of(structuredClone(rows)));
    return { reload, count, page };
  }

  it('keeps menu triggers mounted on an unchanged join but always reloads on retry and replace', async () => {
    const { reload, page } = prepareJoin();
    const join = vi.fn().mockReturnValue(new Subject<ChangeStreamNotification>());
    component.feed['changes'].getNotification = join;
    component.feed.start();
    join.mock.calls[0][2].onReady();
    await vi.advanceTimersByTimeAsync(1);
    expect(page).toHaveBeenCalledExactlyOnceWith({ index: 3, count: 1, config: component.config });
    expect(reload).not.toHaveBeenCalled();
    component.feed.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).toHaveBeenCalledOnce();
    await component.feed.apply({ operationType: 'replace' });
    expect(page).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('keeps live inserts mounted across REST enrichment but reloads for changed permissions', async () => {
    const { reload, page } = prepareJoin();
    const live = { id: 'entry', updateACL: ['author'] };
    vi.mocked(component.logbookScrollService.bufferedRows).mockResolvedValue([live]);
    const loaded = { ...live, calculatedACLs: 'U', subsnippets: [] };
    page.mockReturnValue(of([loaded]));
    await component.feed.apply({ operationType: 'join' });
    expect(reload).not.toHaveBeenCalled();
    page.mockReturnValue(of([{ ...loaded, updateACL: [] }]));
    await component.feed.apply({ operationType: 'join' });
    expect(reload).toHaveBeenCalledOnce();
  });

  it('refreshes an entry locked during a disconnect even when the count is unchanged', async () => {
    const { reload, page } = prepareJoin();
    page.mockReturnValue(of([{ id: 'entry', subsnippets: [{ snippetType: 'edit' }] }]));
    await component.feed.apply({ operationType: 'join' });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads on a changed total or a failed join comparison', async () => {
    const { reload, page, count } = prepareJoin();
    count.mockReturnValue(of({ count: 12 }));
    await component.feed.apply({ operationType: 'join' });
    expect(component.feed.count()).toBe(12);
    expect(page).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledOnce();
    page.mockReturnValue(throwError(() => new Error('offline')));
    await component.feed.apply({ operationType: 'join' });
    expect(page).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('cancels the join page request when the visit ends', async () => {
    const { reload, page } = prepareJoin();
    const response = new Subject<ChangeStreamNotification[]>();
    page.mockReturnValue(response);
    const pending = component.feed.apply({ operationType: 'join' });
    await vi.advanceTimersByTimeAsync(0);
    expect(response.observed).toBe(true);
    fixture.destroy();
    expect(response.observed).toBe(false);
    await pending;
    expect(reload).not.toHaveBeenCalled();
  });

  it('keeps the current page when an excluded entry is deleted, but repairs a shifted page', async () => {
    const { reload, count, page } = prepareJoin();
    component.feed.config = {
      ...component.config,
      filter: { ...component.config.filter, excludeTags: ['hidden'] },
    };
    const event = { operationType: 'update', id: 'hidden', content: { deleted: true } } as const;
    await component.feed.apply(event);
    expect(count).toHaveBeenCalledExactlyOnceWith(component.feed.config);
    expect(page).toHaveBeenCalledExactlyOnceWith({
      index: 3,
      count: 1,
      config: component.feed.config,
    });
    expect(reload).not.toHaveBeenCalled();
    page.mockReturnValue(of([{ id: 'shifted' }]));
    await component.feed.apply(event);
    expect(reload).toHaveBeenCalledOnce();
  });

  it.each([true, false])(
    'preserves unaffected rows regardless of deletion order (history first: %s)',
    async (historyFirst) => {
      const { reload, count, page } = prepareJoin();
      const scroll = component.logbookScrollService;
      const survivor = { id: 'entry', subsnippets: [] };
      let rows = [{ id: 'gone', subsnippets: [] }, survivor];
      vi.mocked(scroll.bufferedRows).mockImplementation(async () => rows);
      scroll.datasource.adapter.remove = vi.fn(async ({ predicate }) => {
        rows = rows.filter((data) => !predicate({ data }));
      }) as any;
      const inserted = vi.spyOn(component.feed.inserted, 'next');
      const id = 'gone';
      const parentId = 'history';
      vi.spyOn(component['logbookItemDataService'], 'getBasesnippet$').mockReturnValue(
        of({ id, deleted: true, parentId }),
      );
      count.mockReturnValue(of({ count: 9 }));
      const changes = [{ deleted: true }, { parentId }];
      for (const content of historyFirst ? changes.reverse() : changes) {
        await component.feed.apply({ operationType: 'update', id, content });
        if (historyFirst && content.parentId) {
          expect(count).not.toHaveBeenCalled();
          expect(scroll.datasource.adapter.remove).not.toHaveBeenCalled();
        }
      }
      expect(rows).toEqual([survivor]);
      expect(rows[0]).toBe(survivor);
      expect(page).toHaveBeenCalledWith({ index: 3, count: 1, config: component.config });
      expect(reload).not.toHaveBeenCalled();
      expect(inserted).not.toHaveBeenCalled();
      expect(count).toHaveBeenCalledTimes(1);
      expect(scroll.datasource.adapter.remove).toHaveBeenCalledOnce();
      expect(component.feed.count()).toBe(9);
    },
  );

  it.each(['gap', 'empty', 'short tail', 'failed read'])(
    'reloads after a buffered delete if verification detects a %s',
    async (reason) => {
      const { reload, page } = prepareJoin();
      const scroll = component.logbookScrollService;
      vi.spyOn(scroll, 'removeRow').mockImplementation(async () => {
        vi.mocked(scroll.bufferedRows).mockResolvedValue(
          reason === 'empty' ? [] : [{ id: 'survivor' }],
        );
      });
      if (reason === 'short tail') {
        Object.assign(scroll.datasource.adapter, { eof: true });
        page.mockReturnValue(of([{ id: 'survivor' }]));
      }
      if (reason === 'failed read')
        page.mockReturnValue(throwError(() => new Error('read failed')));
      await component.feed.apply({ operationType: 'delete', id: 'entry' });
      expect(scroll.removeRow).toHaveBeenCalledExactlyOnceWith('entry');
      expect(reload).toHaveBeenCalledOnce();
    },
  );

  it('does not reload a replacement feed when a deletion completes late', async () => {
    const { reload, page } = prepareJoin();
    vi.spyOn(component.logbookScrollService, 'removeRow').mockImplementation(async () => {
      component.feed.config = { ...component.config };
    });
    await component.feed.apply({ operationType: 'delete', id: 'entry' });
    expect(page).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('cancels a restored paragraph on teardown before it reaches the scroller', async () => {
    const response = new Subject<ChangeStreamNotification>();
    vi.spyOn(component['logbookItemDataService'], 'getBasesnippet$').mockReturnValue(response);
    const append = vi
      .spyOn(component.logbookScrollService, 'appendToEOF')
      .mockResolvedValue(undefined);
    const parentId = component.config.filter.targetId;
    const pending = component.feed.apply({
      operationType: 'update',
      id: 'late',
      content: { parentId },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(response.observed).toBe(true);
    fixture.destroy();
    expect(response.observed).toBe(false);
    response.next({
      id: 'late',
      parentId,
      snippetType: 'paragraph',
      linkType: 'paragraph',
      tags: [],
    });
    await pending;
    expect(append).not.toHaveBeenCalled();
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('should route a message only to the originating widget when targets overlap', () => {
    const firstSubmitSpy = vi.spyOn(component, 'submitContent').mockResolvedValue(undefined);

    component.config = structuredClone(component.config);
    component.config.filter.additionalLogbooks = ['shared-logbook'];

    const secondFixture = TestBed.createComponent(LogbookItemComponent);
    const secondComponent = secondFixture.componentInstance;
    secondComponent.config = structuredClone(defaultConfig[1].config);
    secondComponent.config.filter.additionalLogbooks = ['shared-logbook'];
    window.innerWidth = 2000;

    try {
      secondFixture.detectChanges();

      const secondSubmitSpy = vi
        .spyOn(secondComponent, 'submitContent')
        .mockResolvedValue(undefined);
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

  it('releases owned locks while the widget still accepts messages', async () => {
    const service = TestBed.inject(AddContentService);
    const submit = vi.spyOn(component, 'submitContent').mockResolvedValue(undefined);
    const unlock = { id: 'entry', snippetType: 'edit', toDelete: true };
    const editorDialog = (originId: string) => {
      const editor = Object.create(AddContentComponent.prototype) as AddContentComponent;
      editor.originId = originId;
      const release = vi.fn(() => service.changeMessage(unlock, originId));
      editor.releaseEditLock = release;
      return { componentInstance: editor, release, close: vi.fn() };
    };
    const owned = editorDialog(component.originId);
    const other = editorDialog('another-widget');
    const dialogs = vi.spyOn(component.dialog, 'openDialogs', 'get');
    dialogs.mockReturnValue([other] as unknown as MatDialogRef<AddContentComponent>[]);
    component.tagEditorRef.tagsCtrl.markAsDirty();
    expect(component.hasDraft()).toBe(false);
    dialogs.mockReturnValue([owned, other] as unknown as MatDialogRef<AddContentComponent>[]);
    expect(component.hasDraft()).toBe(true);

    fixture.destroy();

    expect(owned.release).toHaveBeenCalledTimes(1);
    expect(owned.release).toHaveBeenCalledBefore(owned.close);
    expect(owned.close).toHaveBeenCalledTimes(1);
    expect(await owned.release.mock.results[0].value).toBe(true);
    expect(other.release).not.toHaveBeenCalled();
    expect(other.close).not.toHaveBeenCalled();
    expect(await service.changeMessage({ textcontent: 'late' }, component.originId)).toBe(false);
    expect(submit).toHaveBeenCalledExactlyOnceWith(unlock);
  });

  // PARSENOTIFICATION
  it('should parse new update notification', async () => {
    vi.spyOn(component['logbookScrollService'], 'updateViewportEstimate').mockReturnValue(
      undefined,
    );
    let notificationMock: ChangeStreamNotification[] = [
      { operationType: 'update', content: { id: '123' } },
    ];
    await component.feed.apply(notificationMock[0]);
    expect(component['logbookScrollService'].updateViewportEstimate).toHaveBeenCalledTimes(1);
  });

  it('does not publish the editor object graph to the console', () => {
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined);
    const editable = { parentElement: { insertBefore: vi.fn().mockName('insertBefore') } };
    const repository = { loaders: [] };
    const plugins = { get: () => repository };
    const editor = {
      plugins,
      listenTo: vi.fn(),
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

  it('places a restored middle row among the loaded rows without a reload or logging', async () => {
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined);
    const reload = vi.spyOn(component.logbookScrollService, 'reload').mockResolvedValue(undefined);
    const insert = vi
      .spyOn(component.logbookScrollService, 'insertBefore')
      .mockResolvedValue(undefined);
    const children = [
      { id: 'first', defaultOrder: 1 },
      { id: 'last', defaultOrder: 3 },
    ];
    vi.mocked(component.logbookScrollService.bufferedRows).mockResolvedValue(children);
    vi.spyOn(component['logbookScrollService'], 'appendToEOF').mockResolvedValue(undefined);
    await component.feed.apply({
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
    expect(component['logbookScrollService'].appendToEOF).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(insert).toHaveBeenCalledTimes(1);
    const [entry, comesNext] = insert.mock.lastCall!;
    expect(entry).toMatchObject({ id: 'new' });
    expect(children.map(comesNext)).toEqual([false, true]);
  });

  it.each(['beam', 'other'])(
    'only follows a matching local send in a descending feed filtered by %s',
    async (tag) => {
      component.config = {
        ...component.config,
        view: { order: ['defaultOrder DESC'] },
        filter: { ...component.config.filter, tags: [tag] },
      };
      component.editorContentRef = {
        editorInstance: {
          getData: () => '<p>note</p>',
          fileAttachments: [],
          setData: vi.fn(),
          model: { document: { version: 1 } },
        },
      } as any;
      component.tagEditorRef = { tag: [{ name: 'beam' }], addTyped: vi.fn() } as any;
      const submit = vi.spyOn(component, 'submitContent').mockImplementation(() => undefined);
      const jump = vi.spyOn<any, any>(component, 'goToNewest').mockReturnValue(undefined);
      await component.addContent();
      expect(submit).toHaveBeenCalledOnce();
      expect(jump).toHaveBeenCalledTimes(tag === 'beam' ? 1 : 0);
    },
  );

  it('refreshes both buffered parents when a comment moves between entries', async () => {
    const child = { id: 'child', parentId: 'A', linkType: 'comment', snippetType: 'paragraph' };
    const scroll = component.logbookScrollService;
    vi.mocked(scroll.bufferedRows).mockResolvedValue([
      { id: 'A', subsnippets: [child] },
      { id: 'B', subsnippets: [] },
    ]);
    vi.spyOn(component['logbookItemDataService'], 'getCount$').mockReturnValue(of({ count: 2 }));
    const reload = vi.spyOn(scroll, 'reload').mockResolvedValue(undefined);
    vi.spyOn(component['logbookItemDataService'], 'getBasesnippet$').mockReturnValue(
      of({ ...child, parentId: 'B' }),
    );
    await component.feed.apply({
      operationType: 'update',
      id: child.id,
      content: { parentId: 'B' },
    });
    expect(reload).toHaveBeenCalledOnce();
  });

  it.each([0, 30, 400])('follows the buffered head at scrollTop %i', async (top) => {
    const viewport = fixture.nativeElement.querySelector('.logbook-content') as HTMLElement;
    viewport.scrollTop = top;
    const follow = vi.spyOn<any, any>(component, 'scrollToNewest');
    const scroll = component.logbookScrollService;
    component.feed.config = component.config = {
      ...component.config,
      view: { ...component.config.view, order: ['defaultOrder DESC'] },
    };
    fixture.changeDetectorRef.markForCheck();
    vi.mocked(scroll.bufferedRows).mockResolvedValue([
      { id: 'first', defaultOrder: 2 },
      { id: 'last', defaultOrder: 1 },
    ]);
    vi.spyOn(scroll, 'isBOF', 'get').mockReturnValue(true);
    vi.spyOn(scroll, 'isEOF', 'get').mockReturnValue(true);
    const prepend = vi.spyOn(scroll, 'prependToBOF').mockResolvedValue(undefined);
    await component.feed.apply({
      operationType: 'insert',
      content: {
        id: 'new',
        parentId: component.config.filter.targetId,
        snippetType: 'paragraph',
        defaultOrder: 3,
      },
    });
    expect(prepend).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20);
    expect(follow).toHaveBeenCalledTimes(top ? 0 : 1);
  });

  it('should parse new paragraph insert notification', async () => {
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
    await component.feed.apply(notificationMock[0]);
    expect(component['logbookScrollService'].appendToEOF).toHaveBeenCalledTimes(1);
  });

  it('should not append paragraph if parentID does not match', async () => {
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
    await component.feed.apply(notificationMock[0]);
    expect(component['logbookScrollService'].appendToEOF).toHaveBeenCalledTimes(0);
  });

  it('should append paragraph with tags', async () => {
    vi.spyOn(component['logbookScrollService'], 'appendToEOF').mockReturnValue(undefined);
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
    await component.feed.apply(notificationMock[0]);
    expect(component['logbookScrollService'].appendToEOF).toHaveBeenCalledTimes(1);
  });

  it('should not append paragraph without content', async () => {
    vi.spyOn(component['logbookScrollService'], 'appendToEOF').mockReturnValue(undefined);
    vi.spyOn(component['logbookScrollService'], 'prependToBOF').mockReturnValue(undefined);
    let notificationMock: ChangeStreamNotification[] = [{ operationType: 'insert', content: {} }];
    await component.feed.apply(notificationMock[0]);
    expect(component['logbookScrollService'].appendToEOF).toHaveBeenCalledTimes(0);
    expect(component['logbookScrollService'].prependToBOF).toHaveBeenCalledTimes(0);
  });

  it('should parse new image insert notification', async () => {
    vi.spyOn(component['logbookScrollService'], 'appendToEOF').mockReturnValue(undefined);

    let notificationMock: ChangeStreamNotification[] = [
      {
        operationType: 'insert',
        content: { id: '123', snippetType: 'image', tags: [], linkType: 'paragraph' },
      },
    ];

    await component.feed.apply(notificationMock[0]);
    expect(component['logbookScrollService'].appendToEOF).toHaveBeenCalledTimes(0);
  });

  it('waits for a reply to render before attaching its quote, without duplicates', async () => {
    const stream = new Subject<ChangeStreamNotification>();
    component.feed['changes'].getNotification = () => stream;
    const scroll = component['logbookScrollService'];

    let finishAppend: () => void;
    const reply = {
      parentId: component.config.filter.targetId,
      id: 'reply',
      snippetType: 'paragraph',
      linkType: 'paragraph',
      subsnippets: [],
    };
    let buffered = reply;
    scroll.datasource = {
      adapter: {
        replace: vi.fn(({ items }) => {
          buffered = items[0];
        }),
      },
    } as any;
    vi.spyOn(scroll, 'appendToEOF').mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishAppend = () => {
            vi.mocked(scroll.bufferedRows).mockImplementation(async () => [buffered]);
            resolve();
          };
        }),
    );
    component.feed.start();
    stream.next({ operationType: 'insert', id: reply.id, content: reply });
    const quote = { id: 'quote', parentId: reply.id, snippetType: 'paragraph', linkType: 'quote' };
    stream.next({ operationType: 'insert', id: quote.id, content: quote });
    stream.next({ operationType: 'insert', id: quote.id, content: quote });
    await vi.advanceTimersByTimeAsync(0);
    expect(scroll.datasource.adapter.replace).not.toHaveBeenCalled();
    finishAppend();
    await vi.advanceTimersByTimeAsync(0);
    expect(buffered.subsnippets).toEqual([quote]);
    expect(reply.subsnippets).toEqual([]);
  });

  it('attaches an early quote once, with updates and buffered deletion applied', async () => {
    const stream = new Subject<ChangeStreamNotification>();
    component.feed['changes'].getNotification = () => stream;
    const append = vi
      .spyOn(component['logbookScrollService'], 'appendToEOF')
      .mockResolvedValue(undefined);

    component.feed.start();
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
    expect(append.mock.calls[0][0].id).toEqual(parent.id);
    expect(append.mock.calls[0][0].subsnippets).toEqual([
      expect.objectContaining({ id: 'quote', textcontent: 'v2' }),
    ]);
    expect(component.feed['pendingSubsnippets'].size).toBe(0);
  });

  it('caps early children at 50 and expires them after five seconds without more notifications', async () => {
    const insert = (id: string) =>
      component.feed.apply({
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
    expect(component.feed['pendingSubsnippets'].size).toBe(50);
    expect(component.feed['pendingSubsnippets'].has('child-0')).toBe(false);
    await vi.advanceTimersByTimeAsync(3999);
    expect(component.feed['pendingSubsnippets'].size).toBe(50);
    void insert('child-1'); // Duplicate delivery must not extend retention.
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1);
    expect([...component.feed['pendingSubsnippets'].keys()]).toEqual(['newest']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(component.feed['pendingSubsnippets'].size).toBe(0);
  });

  it('clears pending children and their timers on view change and destruction', async () => {
    vi.spyOn(component.feed, 'start').mockReturnValue(undefined);
    vi.spyOn(component['logbookItemDataService'], 'getCount$').mockReturnValue(of({ count: 0 }));
    const remove = vi.spyOn<any, any>(component.feed, 'removePendingSubsnippet');
    component.feed['bufferSubsnippet']({ id: 'old', parentId: 'missing' });
    setConfig();
    await vi.advanceTimersByTimeAsync(0);
    expect(component.feed['pendingSubsnippets'].size).toBe(0);
    component.feed['bufferSubsnippet']({ id: 'new', parentId: 'missing' });
    fixture.destroy();
    expect(component.feed['pendingSubsnippets'].size).toBe(0);
    remove.mockClear();
    await vi.advanceTimersByTimeAsync(5000);
    expect(remove).not.toHaveBeenCalled();
  });

  it.each([
    ['ASC', 20, 19],
    ['DESC', 20, 0],
    ['ASC', 0, 0],
    ['DESC', 0, 0],
  ] as const)(
    'uses one count for %s placement and numbering with %i entries',
    async (order, count, index) => {
      const scroll = component.logbookScrollService;
      const reset = vi.fn((next: IDatasource) => {
        scroll.datasource.get = next.get;
      });
      scroll.startIndex = 123;
      let finishReload!: () => void;
      const reload = vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockReturnValueOnce(new Promise<void>((resolve) => (finishReload = resolve)));
      scroll.datasource = { adapter: { reset, reload } } as unknown as IDatasource;
      const read = vi
        .spyOn(component['logbookItemDataService'], 'getCount$')
        .mockReturnValue(of({ count }));
      const start = vi.spyOn(component.feed, 'start').mockImplementation(() => undefined);
      const config = { ...defaultConfig[1].config, view: { order: ['defaultOrder ' + order] } };
      const pending = component.feed.initialize(config);
      await vi.advanceTimersByTimeAsync(0);
      expect(reload).toHaveBeenCalledTimes(2);
      expect(read).toHaveBeenCalledTimes(order === 'DESC' ? 0 : 1);
      expect(start).not.toHaveBeenCalled();

      finishReload();
      await pending;
      expect(start).toHaveBeenCalledTimes(1);
      expect(component.feed.count()).toBe(count);
      expect(scroll.startIndex).toBe(index);
      expect(reset.mock.lastCall[0].settings.startIndex).toBe(index);
      expect(read).toHaveBeenCalledExactlyOnceWith(config);
      expect(reload).toHaveBeenCalledTimes(2);
    },
  );

  it('discards a descending count that resolves after widget destruction', async () => {
    const config = { ...defaultConfig[1].config, view: { order: ['defaultOrder DESC'] } };
    vi.spyOn(component.logbookScrollService, 'initialize').mockResolvedValue({ index: 0 });
    const countResponse = new Subject<{ count: number }>();
    const read = vi
      .spyOn(component['logbookItemDataService'], 'getCount$')
      .mockReturnValue(countResponse);
    const start = vi.spyOn(component.feed, 'start').mockImplementation(() => undefined);
    const pending = component.feed.initialize(config);
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledExactlyOnceWith(config);
    expect(start).not.toHaveBeenCalled();

    fixture.destroy();
    countResponse.next({ count: 40 });
    await pending;
    expect(component.feed.count()).toBe(0);
    expect(start).not.toHaveBeenCalled();
  });

  it('passes view freshness through the real scroll initialization', async () => {
    const scroll = component.logbookScrollService;
    const reset = vi.fn((next: IDatasource) => {
      scroll.datasource.get = next.get;
    });
    const reload = vi.fn().mockName('reload').mockResolvedValue(undefined);
    scroll.datasource = { adapter: { reset, reload } } as unknown as IDatasource;
    const countResponse = new Subject<{ count: number }>();
    const count = vi
      .spyOn(scroll['logbookItemDataService'], 'getCount$')
      .mockReturnValueOnce(countResponse)
      .mockReturnValueOnce(of({ count: 20 }));
    const start = vi.spyOn(component.feed, 'start').mockImplementation(() => undefined);
    setConfig();
    await vi.advanceTimersByTimeAsync(0);
    const newer = structuredClone(defaultConfig);
    setConfig(newer[1].config);
    await vi.advanceTimersByTimeAsync(0);
    expect(scroll.startIndex).toBe(19);
    expect(count).toHaveBeenCalledTimes(2);
    countResponse.next({ count: 10 });
    await vi.advanceTimersByTimeAsync(0);
    expect(scroll.startIndex).toBe(19);
    expect(scroll.config).toBe(newer[1].config);
    expect(reset).toHaveBeenCalledTimes(3);
    expect(reload).toHaveBeenCalledTimes(3);
    expect(component.feed.count()).toBe(20);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('stops real scroll initialization when the owning component is destroyed', async () => {
    const scroll = component.logbookScrollService;
    const reset = vi.fn((next: IDatasource) => {
      scroll.datasource.get = next.get;
    });
    const reload = vi.fn().mockName('reload').mockResolvedValue(undefined);
    scroll.datasource = { adapter: { reset, reload } } as unknown as IDatasource;
    scroll.startIndex = 123;
    const countResponse = new Subject<{ count: number }>();
    vi.spyOn(scroll['logbookItemDataService'], 'getCount$').mockReturnValue(countResponse);
    const start = vi.spyOn(component.feed, 'start').mockImplementation(() => undefined);
    setConfig();
    await vi.advanceTimersByTimeAsync(0);
    fixture.destroy();
    countResponse.next({ count: 40 });
    await vi.advanceTimersByTimeAsync(0);
    expect(scroll.startIndex).toBe(123);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();
  });

  it('retries a failed initial count before routing later retries through the feed', async () => {
    const scroll = component.logbookScrollService;
    const reset = vi.fn((next: IDatasource) => {
      scroll.datasource.get = next.get;
    });
    scroll.datasource = {
      adapter: { reset, reload: vi.fn().mockResolvedValue(undefined) },
    } as unknown as IDatasource;
    const error = new Error('count failed');
    vi.spyOn(component['logbookItemDataService'], 'getCount$')
      .mockReturnValueOnce(throwError(() => error))
      .mockReturnValueOnce(of({ count: 8 }));
    const start = vi.fn().mockReturnValue(new Subject());
    component.feed['changes'].getNotification = start;
    const apply = vi.spyOn(component.feed, 'apply').mockResolvedValue(undefined);
    setConfig();
    await vi.advanceTimersByTimeAsync(0);
    expect(component.feed.error()).toBe(error);
    expect(start).not.toHaveBeenCalled();
    const pending = new Subject<number>();
    vi.spyOn(component['logbookItemDataService'], 'getIndex$').mockReturnValue(pending);
    component['scrollToElementService'].$selectedItem = of({
      event: { id: 'old' },
      config: component.config,
    });
    component['scrollToElement']();
    expect(pending.observed).toBe(true);
    component.retryFeed();
    expect(pending.observed).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(component.feed.error()).toBeNull();
    expect(component.feed.count()).toBe(8);
    expect(reset.mock.lastCall[0].settings.startIndex).toBe(7);
    expect(start).toHaveBeenCalledTimes(1);
    expect(apply).not.toHaveBeenCalled();
    component.retryFeed();
    expect(apply).toHaveBeenCalledExactlyOnceWith({ operationType: 'replace' });
  });

  it('does not register a destroyed timeline after initialization completes', async () => {
    let finish: (position: { index: number; count: number }) => void;
    vi.spyOn(component['logbookScrollService'], 'initialize').mockReturnValue(
      new Promise<{ index: number; count: number }>((resolve) => {
        finish = resolve;
      }),
    );
    const start = vi.spyOn(component.feed, 'start').mockImplementation(() => undefined);
    setConfig();
    fixture.destroy();
    finish!({ index: 19, count: 20 });
    await vi.advanceTimersByTimeAsync(0);
    expect(component.feed.count()).toBe(0);
    expect(start).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'removes a deleted reply on the first packet without reloading (history first: %s)',
    async (historyFirst) => {
      const { reload } = prepareJoin();
      const scroll = component.logbookScrollService;
      const id = 'comment';
      const child = { id, parentId: 'entry', linkType: 'comment', snippetType: 'paragraph' };
      // A page read can render the reply while its insert is still pending.
      vi.mocked(scroll.bufferedRows).mockResolvedValueOnce([]);
      await component.feed.apply({ operationType: 'insert', id, content: child });
      const parent = { id: child.parentId, subsnippets: [child] };
      vi.mocked(scroll.bufferedRows).mockResolvedValue([parent]);
      const replace = vi.spyOn(scroll, 'replaceRow').mockImplementation(async (updated) => {
        vi.mocked(scroll.bufferedRows).mockResolvedValue([updated]);
      });
      const parentId = 'history';
      vi.spyOn(component['logbookItemDataService'], 'getBasesnippet$').mockReturnValue(
        of({ ...child, deleted: true, parentId }),
      );
      const changes = [{ deleted: true }, { parentId }];
      for (const content of historyFirst ? changes.reverse() : changes) {
        await component.feed.apply({ operationType: 'update', id, content });
        expect(replace).toHaveBeenCalledExactlyOnceWith({ id: parent.id, subsnippets: [] });
        expect(component.feed['pendingSubsnippets'].size).toBe(0);
        expect(reload).not.toHaveBeenCalled();
      }
    },
  );

  it('fetches and attaches a buffered child moved to a rendered parent', async () => {
    const child = {
      id: 'moving-comment',
      parentId: 'offscreen-parent',
      snippetType: 'paragraph',
      linkType: 'comment',
      textcontent: 'old',
    };
    await component.feed.apply({ operationType: 'insert', id: child.id, content: child });
    const parent = { id: 'rendered-parent', subsnippets: [] };
    vi.mocked(component.logbookScrollService.bufferedRows).mockResolvedValue([parent]);
    const replace = vi.fn();
    component.logbookScrollService.datasource = { adapter: { replace } } as any;
    const savedChild = { ...child, parentId: parent.id, textcontent: 'current' };
    const fetchChild = vi
      .spyOn(component['logbookItemDataService'], 'getBasesnippet$')
      .mockReturnValue(of(savedChild));

    await component.feed.apply({
      operationType: 'update',
      id: child.id,
      content: { parentId: parent.id },
    });

    expect(fetchChild).toHaveBeenCalledTimes(1);

    expect(fetchChild).toHaveBeenCalledWith(child.id, component.feed.config.filter);
    expect(replace).toHaveBeenCalledWith(
      expect.objectContaining({ items: [{ ...parent, subsnippets: [savedChild] }] }),
    );
    expect(component.feed['pendingSubsnippets'].size).toBe(0);
  });

  it('updates and deletes an offscreen comment after its parent is loaded from the database', async () => {
    vi.spyOn(component['logbookScrollService'], 'updateViewportEstimate').mockResolvedValue(
      undefined,
    );

    const child = {
      id: 'early-comment',
      parentId: 'offscreen-parent',
      snippetType: 'paragraph',
      linkType: 'comment',
      textcontent: 'v1',
      tags: [],
    };
    await component.feed.apply({ operationType: 'insert', id: child.id, content: child });
    // The database supplies a separate copy while the early notification is buffered.
    const renderedChild = { ...child };
    const sibling = { ...child, id: 'sibling' };
    const quote = { ...child, id: 'quote', linkType: 'quote' };
    const lock = { ...child, id: 'edit', snippetType: 'edit' };
    const parent = { id: child.parentId, subsnippets: [renderedChild, sibling, quote, lock] };
    const row = { snippet: parent };
    vi.mocked(component.logbookScrollService.bufferedRows).mockImplementation(async () => [
      row.snippet,
    ]);
    const replace = vi.fn(({ predicate, items }) => {
      if (predicate({ data: row.snippet })) row.snippet = items[0];
    });
    component.logbookScrollService.datasource = { adapter: { replace } } as any;
    await component.feed.apply({
      operationType: 'update',
      id: child.id,
      content: { textcontent: 'v2' },
    });
    expect(renderedChild.textcontent).toBe('v1');
    expect(row.snippet).not.toBe(parent);
    expect(row.snippet.subsnippets).toEqual([
      { ...renderedChild, textcontent: 'v2' },
      sibling,
      quote,
      lock,
    ]);
    expect(component.feed['pendingSubsnippets'].size).toBe(0);
    await component.feed.apply({
      operationType: 'update',
      id: child.id,
      content: { deleted: true },
    });
    expect(row.snippet.subsnippets).toEqual([sibling, quote, lock]);
  });

  it('serializes two logbook streams and continues after a rejected handler', async () => {
    const first = new Subject<ChangeStreamNotification>();
    const second = new Subject<ChangeStreamNotification>();
    component.feed.config = component.config = {
      ...component.config,
      filter: { ...component.config.filter, targetId: 'first', additionalLogbooks: ['second'] },
    };
    const notifications = vi
      .fn()
      .mockName('getNotification')
      .mockImplementation((id: string) => (id === 'first' ? first : second));
    component.feed['changes'].getNotification = notifications;
    const events: string[] = [];
    let rejectFirst: (error: Error) => void;
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    vi.spyOn(component.feed, 'apply').mockImplementation((notification) => {
      events.push(notification.id);
      return notification.id === 'one'
        ? new Promise<void>((_resolve, reject) => {
            rejectFirst = reject;
          })
        : Promise.resolve();
    });
    component.feed.start();
    first.next({ id: 'one' });
    second.next({ id: 'two' });
    first.next({ id: 'three' });
    expect(events).toEqual(['one']);
    rejectFirst(new Error('handler failed'));
    await vi.advanceTimersByTimeAsync(0);
    expect(events).toEqual(['one', 'two', 'three']);
    expect(console.error).toHaveBeenCalledTimes(1);
    fixture.destroy();
    second.next({ id: 'after-destroy' });
    await vi.advanceTimersByTimeAsync(0);
    expect(events).toEqual(['one', 'two', 'three']);
  });

  it('keeps healthy logbook notifications queued when another source errors', async () => {
    const first = new Subject<ChangeStreamNotification>();
    const second = new Subject<ChangeStreamNotification>();
    component.feed.config = component.config = {
      ...component.config,
      filter: { ...component.config.filter, targetId: 'first', additionalLogbooks: ['second'] },
    };
    component.feed['changes'].getNotification = (id: string) => (id === 'first' ? first : second);
    let finishFirst!: () => void;
    const events: string[] = [];
    vi.spyOn(component.feed, 'apply').mockImplementation((notification) => {
      events.push(notification.id);
      return notification.id === 'one'
        ? new Promise<void>((resolve) => (finishFirst = resolve))
        : Promise.resolve();
    });
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    component.feed.start();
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
  it('applies the same tag exclusions to new and retagged comments', async () => {
    component.feed.config = {
      ...component.config,
      filter: { ...component.config.filter, excludeTags: ['hidden'] },
    };
    const child = {
      id: 'comment',
      linkType: 'comment',
      parentId: 'parent',
      snippetType: 'paragraph',
      tags: ['hidden'],
    };
    const row = { id: 'parent', subsnippets: [{ ...child, tags: [] }] };
    vi.mocked(component.logbookScrollService.bufferedRows).mockResolvedValue([row]);
    const replace = vi.fn();
    component.logbookScrollService.datasource = { adapter: { replace } } as any;
    await component.feed.apply({ operationType: 'insert', content: { ...child, id: 'another' } });
    expect(replace).not.toHaveBeenCalled();
    await component.feed.apply({
      operationType: 'update',
      id: child.id,
      content: { tags: child.tags },
    });
    expect(replace).toHaveBeenCalledWith(
      expect.objectContaining({ items: [{ id: 'parent', subsnippets: [] }] }),
    );
  });

  it('counts offscreen inserts in front of the feed without reloading it', async () => {
    const events = new Subject<ChangeStreamNotification>();
    const scroll = component.logbookScrollService;
    component.feed.config = component.config = {
      ...component.config,
      view: { order: ['defaultOrder DESC'] },
      filter: { targetId: 'book' },
    };
    fixture.changeDetectorRef.markForCheck();
    component.feed['changes'].getNotification = () => events;
    vi.mocked(scroll.bufferedRows).mockResolvedValue([{ id: 'older', defaultOrder: 1 }]);
    vi.spyOn(scroll, 'reload').mockResolvedValue(undefined);
    vi.spyOn(scroll, 'prependToBOF').mockResolvedValue(undefined);
    vi.spyOn(scroll, 'isBOF', 'get').mockReturnValue(false);
    const count = vi
      .spyOn(component['logbookItemDataService'], 'getCount$')
      .mockReturnValueOnce(of({ count: 499 }))
      .mockReturnValue(of({ count: 501 }));
    component.feed.start();
    events.next({ operationType: 'replace' });
    await vi.advanceTimersByTimeAsync(0);
    expect(component.feed.count()).toBe(499);
    for (const index of [500, 501])
      events.next({
        operationType: 'insert',
        content: {
          id: String(index),
          parentId: 'book',
          snippetType: 'paragraph',
          defaultOrder: index,
        },
      });
    await vi.advanceTimersByTimeAsync(0);
    // A reload would put the first visible row at the top and move the reader.
    expect(scroll.prependToBOF).toHaveBeenCalledTimes(2);
    expect(scroll.reload).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(250);
    expect(count).toHaveBeenCalledTimes(2);
    expect(component.feed.count()).toBe(501);
  });

  it.each([
    { found: 'a gap', server: ['99', '148', '149', '150'], reloads: 1 },
    { found: 'no gap', server: ['99', '148', '150'], reloads: 0 },
  ])(
    'looks for rows lost while an entry arrived above the loaded ones, and finds $found',
    async ({ server, reloads }) => {
      const { reload, page, count } = prepareJoin();
      const scroll = component.logbookScrollService;
      component.feed.config = component.config = {
        ...component.config,
        view: { order: ['defaultOrder DESC'] },
      };
      component.feed['changes'].getNotification = () => new Subject<ChangeStreamNotification>();
      const entry = (id: string) => ({ id, defaultOrder: -Number(id) });
      vi.mocked(scroll.bufferedRows).mockResolvedValue(['99', '148', '150'].map(entry));
      page.mockReturnValue(of(server.map(entry)));
      count.mockReturnValue(of({ count: 501 }));
      vi.spyOn(scroll, 'isBOF', 'get').mockReturnValue(false);
      vi.spyOn(scroll, 'prependToBOF').mockResolvedValue(undefined);
      component.feed.start();
      await component.feed.apply({
        operationType: 'insert',
        content: {
          id: 'new',
          parentId: component.config.filter.targetId,
          snippetType: 'paragraph',
          defaultOrder: 1,
        },
      });
      await vi.advanceTimersByTimeAsync(250);
      expect(page).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ index: 3, count: 3 }));
      expect(reload).toHaveBeenCalledTimes(reloads);
    },
  );

  it('repairs the shifted boundary when a backward page already includes an insert', async () => {
    const { reload, page, count } = prepareJoin();
    const rows = ['X', 'A', 'C', 'D'].map((id) => ({ id, snippetType: 'paragraph' }));
    vi.mocked(component.logbookScrollService.bufferedRows).mockResolvedValue(rows);
    component.logbookScrollService.datasource = {
      adapter: { bufferInfo: { firstIndex: 0 } },
    } as IDatasource;
    page.mockReturnValue(of(['X', 'A', 'B', 'C'].map((id) => ({ id, snippetType: 'paragraph' }))));
    count.mockReturnValue(of({ count: 5 }));
    await component.feed.apply({ operationType: 'insert', content: rows[0] });
    expect(page).toHaveBeenCalledWith(expect.objectContaining({ index: 0, count: 4 }));
    expect(reload).toHaveBeenCalledOnce();
    expect(component.feed.count()).toBe(5);
  });

  it('reloads a forward page that repeated a row during a head insert', async () => {
    const scroll = component.logbookScrollService;
    component.config = { ...component.config, view: { order: ['defaultOrder DESC'] } };
    component.feed.config = component.config;
    const [x, a, b, c] = ['X', 'A', 'B', 'C'].map((id, index) => ({
      defaultOrder: 4 - index,
      id,
      parentId: component.config.filter.targetId,
      snippetType: 'paragraph',
    }));
    const server = [x, a, b, c];
    let rows = [a, b, ...server.slice(2)];
    vi.mocked(scroll.bufferedRows).mockImplementation(async () => rows);
    scroll.datasource = {
      adapter: {
        firstVisible: { $index: 1 },
        reload: vi.fn(async () => {
          rows = [...server];
        }),
      },
    } as any;
    vi.spyOn(component['logbookItemDataService'], 'getCount$').mockReturnValue(
      of({ count: server.length }),
    );
    const told = vi.fn();
    component.feed.inserted.subscribe(told);
    vi.spyOn(scroll, 'isBOF', 'get').mockReturnValue(true);
    vi.spyOn<any, any>(component, 'isAtNewest').mockReturnValue(false);
    component.snippetContainerRef.nativeElement.scrollTop = 400;
    await component.feed.apply({ operationType: 'insert', content: x });
    expect(told).toHaveBeenCalledExactlyOnceWith('X');
    expect(component['newEntries']()).toBe(1);
    expect(rows.map((row) => row.id)).toEqual(['X', 'A', 'B', 'C']);
    expect(component.feed.count()).toBe(4);
  });

  it('counts an entry that a page brought before its event as new', async () => {
    const row = { id: 'early', snippetType: 'paragraph' };
    component.logbookScrollService.datasource = {
      adapter: { bufferInfo: { firstIndex: 0 } },
    } as IDatasource;
    vi.spyOn(component['logbookItemDataService'], 'getDataBuffer$').mockReturnValue(of([row]));
    vi.mocked(component.logbookScrollService.bufferedRows).mockResolvedValue([row]);
    vi.spyOn(component.logbookScrollService, 'reload').mockResolvedValue(undefined);
    vi.spyOn(component['logbookItemDataService'], 'getCount$').mockReturnValue(of({ count: 1 }));
    const told = vi.fn();
    component.feed.inserted.subscribe(told);
    await component.feed.apply({ operationType: 'insert', content: row });
    expect(told).toHaveBeenCalledExactlyOnceWith('early');
  });

  it('recounts structural events that overlap paging without duplicating visible entries', async () => {
    const row = { id: 'arrived', snippetType: 'paragraph' };
    component.logbookScrollService.datasource = {
      adapter: { bufferInfo: { firstIndex: 0 } },
    } as IDatasource;
    vi.spyOn(component['logbookItemDataService'], 'getDataBuffer$').mockReturnValue(of([row]));
    vi.mocked(component.logbookScrollService.bufferedRows).mockResolvedValue([row]);
    const reload = vi.spyOn(component.logbookScrollService, 'reload').mockResolvedValue(undefined);
    vi.spyOn(component['logbookItemDataService'], 'getCount$')
      .mockReturnValueOnce(of({ count: 2 }))
      .mockReturnValue(of({ count: 1 }));
    const append = vi.spyOn(component.logbookScrollService, 'appendToEOF');
    const prepend = vi.spyOn(component.logbookScrollService, 'prependToBOF');
    const told = vi.fn();
    component.feed.inserted.subscribe(told);
    await component.feed.apply({ operationType: 'insert', content: row });
    expect(told).toHaveBeenCalledTimes(1);
    expect(append).not.toHaveBeenCalled();
    expect(prepend).not.toHaveBeenCalled();
    expect(component.feed.count()).toBe(2);
    expect(reload).not.toHaveBeenCalled();
    await component.feed.apply({ operationType: 'delete', id: 'outside' });
    expect(reload).toHaveBeenCalledOnce();
    await component.feed.apply({ operationType: 'delete', id: 'outside' });
    expect(component.feed.count()).toBe(1);
    expect(reload).toHaveBeenCalledOnce();
  });

  it.each([
    [false, false],
    [true, false],
    [true, true],
  ])(
    'reconciles the entire page after a filtered row leaves (moved %s, clipped %s)',
    async (moved, clipped) => {
      const scroll = component.logbookScrollService;
      const data = component['logbookItemDataService'];
      const filter = { targetId: 'book', additionalLogbooks: ['extra'], tags: ['beam'] };
      component.feed.config = { ...component.config, filter };
      const [a, b, c, d, e] = ['A', 'B', 'C', 'D', 'E'].map((id) => ({
        id,
        parentId: 'book',
        snippetType: 'paragraph',
        tags: ['beam'],
      }));
      // A and B were loaded before A left. The next offset of 2 now points at D.
      const server = [b, c, d, e];
      let rows = clipped ? [b, c] : [a, b, ...server.slice(2)];
      vi.mocked(scroll.bufferedRows).mockImplementation(async () => rows);
      scroll.datasource = {
        adapter: {
          firstVisible: { $index: 1 },
          reload: vi.fn(async () => {
            rows = [...server];
          }),
        },
      } as any;
      vi.spyOn(data, 'getCount$').mockReturnValue(of({ count: server.length }));
      const content = moved ? { parentId: 'extra', tags: ['other'] } : { tags: ['other'] };
      vi.spyOn(data, 'getBasesnippet$').mockReturnValue(of({ ...a, ...content }));
      await component.feed.apply({ operationType: 'update', id: 'A', content });
      expect(scroll.datasource.adapter.reload).toHaveBeenCalledExactlyOnceWith(1);
      expect(rows.map((row) => row.id)).toEqual(['B', 'C', 'D', 'E']);
      expect(component.feed.count()).toBe(4);
    },
  );

  it('matches any requested tag and preserves membership on partial patches', async () => {
    component.feed.config = component.config = {
      ...component.config,
      filter: { ...component.config.filter, tags: ['red', 'blue'] },
    };
    const snippet = {
      id: 'row',
      parentId: component.config.filter.targetId,
      tags: ['blue'],
      snippetType: 'paragraph',
    };
    expect(matchesFeed(component.config.filter, snippet)).toBe(true);
    vi.mocked(component.logbookScrollService.bufferedRows).mockResolvedValue([snippet]);
    const replace = vi.fn();
    const scroll = component.logbookScrollService;
    scroll.datasource = { adapter: { replace, bufferInfo: { firstIndex: 0 } } } as any;
    vi.spyOn(component['logbookItemDataService'], 'getDataBuffer$').mockReturnValue(of([snippet]));
    vi.spyOn(scroll, 'updateViewportEstimate').mockResolvedValue(undefined);
    const reload = vi.spyOn(scroll, 'reload').mockResolvedValue(undefined);
    const append = vi.spyOn(scroll, 'appendToEOF').mockResolvedValue(undefined);
    vi.spyOn(component['logbookItemDataService'], 'getCount$').mockReturnValue(of({ count: 10 }));
    await component.feed.apply({ operationType: 'insert', content: snippet });
    expect(append).not.toHaveBeenCalled();
    await component.feed.apply({
      operationType: 'update',
      id: 'row',
      content: { textcontent: 'edited' },
    });
    expect(replace).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        items: [{ ...snippet, textcontent: 'edited' }],
      }),
    );
    expect(reload).not.toHaveBeenCalled();
    vi.spyOn(scroll, 'removeRow').mockResolvedValue(undefined);
    vi.mocked(scroll.bufferedRows).mockResolvedValueOnce([snippet]).mockResolvedValue([]);
    await component.feed.apply({ operationType: 'delete', id: 'row' });
    expect(reload).toHaveBeenCalledOnce();
  });

  it('should submit PATCH message', () => {
    vi.spyOn(component['logbookItemDataService'], 'uploadParagraph').mockReturnValue(undefined);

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
    expect(component['logbookItemDataService'].uploadParagraph).toHaveBeenCalledWith(
      expect.objectContaining({ snippetType: 'paragraph', isPrivate: false }),
      '123',
      undefined,
    );
  });

  it('should submit POST message', () => {
    vi.spyOn(component['logbookItemDataService'], 'uploadParagraph').mockReturnValue(undefined);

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

    expect(component['logbookItemDataService'].uploadParagraph).toHaveBeenCalledWith(
      expect.any(Object),
    );
  });

  it('Should add to index', () => {
    expect(component['_indexOrder'](2)).toEqual(3);
  });

  it('Should remove from index', () => {
    component.config = { ...component.config, view: { order: ['defaultOrder DESC'] } };
    expect(component['_indexOrder'](2)).toEqual(8);
  });

  [
    { input: [{ deleted: true }], expected: 1 },
    { input: [{ tags: [] }, { tags: ['a'] }], expected: 1 },
    { input: [{ tags: ['a'] }, { tags: ['a'] }], expected: 1 },
    { input: [{ tags: ['a', 'b'] }, { tags: ['a'] }], expected: 1 },
    { input: [{ tags: ['a'] }, { tags: ['a', 'b'] }], expected: 1 },
    { input: [{ tags: [] }, { tags: [] }], expected: 0 },
    { input: [{ tags: ['c'] }, { excludeTags: ['c'] }], expected: 1 },
    { input: [{ tags: ['c'] }, { excludeTags: ['c', 'd'] }], expected: 1 },
    { input: [{ tags: ['c'] }, { excludeTags: ['d'] }], expected: 1 },
    { input: [{ tags: ['c', 'd'] }, { excludeTags: ['d'] }], expected: 1 },
  ].forEach((t, i) => {
    it(`reconciles a buffered row when the changed fields can affect membership: ${i}`, async () => {
      vi.spyOn(component['logbookScrollService'], 'reload').mockResolvedValue(undefined);
      let originalFilter = JSON.parse(JSON.stringify(component.config.filter));
      let notificationMock: ChangeStreamNotification = {
        operationType: 'update',
        content: t.input[0],
      };
      if (t.input[1]) component.config.filter = { ...originalFilter, ...t.input[1] };
      notificationMock.id = 'row';
      vi.mocked(component.logbookScrollService.bufferedRows).mockResolvedValue([{ id: 'row' }]);
      const count = vi
        .spyOn(component['logbookItemDataService'], 'getCount$')
        .mockReturnValue(of({ count: 9 }));
      component.feed['changes'].getNotification = () => new Subject();
      component.feed.start();
      await component.feed.apply(notificationMock);
      expect(component['logbookScrollService'].reload).toHaveBeenCalledTimes(t.expected);
      await vi.advanceTimersByTimeAsync(250);
      expect(count).toHaveBeenCalledTimes(t.expected);
      expect(component.feed.count()).toBe(t.expected ? 9 : 10);
      component.config.filter = originalFilter;
    });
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

  it.each(['entry', 'comment'])('refreshes a missed %s release on reconnect', async (id) => {
    const { reload, page } = prepareJoin();
    const release = { id: 'release', snippetType: 'edit', toDelete: true, createdAt: '2026-01-03' };
    const rows = (markers: Basesnippets[]) => [
      {
        id: 'entry',
        subsnippets: id === 'entry' ? markers : [{ id: 'comment', subsnippets: markers }],
      },
    ];
    const buffer = vi.mocked(component.logbookScrollService.bufferedRows);
    page.mockReturnValue(of(rows([release])));
    buffer.mockResolvedValue(rows([]));
    await component.feed.apply({ operationType: 'join' });
    expect(reload).toHaveBeenCalledOnce();
    buffer.mockResolvedValue(rows([{ ...release, id: 'older', createdAt: '2026-01-01' }]));
    await component.feed.apply({ operationType: 'join' });
    expect(reload).toHaveBeenCalledTimes(2);
    buffer.mockResolvedValue(rows([release]));
    await component.feed.apply({ operationType: 'join' });
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('keeps the menu mounted when REST enriches the active heartbeat', async () => {
    const { reload, page } = prepareJoin();
    const lock = { id: 'edit', snippetType: 'edit', createdAt: '2026-01-01' };
    vi.mocked(component.logbookScrollService.bufferedRows).mockResolvedValue([
      { id: 'entry', subsnippets: [lock] },
    ]);
    const enriched = { ...lock, calculatedACLs: 'U', subsnippets: [] };
    page.mockReturnValue(of([{ id: 'entry', subsnippets: [enriched] }]));
    await component.feed.apply({ operationType: 'join' });
    expect(reload).not.toHaveBeenCalled();
  });

  it('ignores a cleaned-up release on rejoin but reloads for a new active editor', async () => {
    const { reload, page } = prepareJoin();
    const release = { id: 'release', snippetType: 'edit', toDelete: true, createdAt: '2026-01-03' };
    vi.mocked(component.logbookScrollService.bufferedRows).mockResolvedValue([
      { id: 'entry', subsnippets: [release] },
    ]);
    await component.feed.apply({ operationType: 'join' });
    expect(reload).not.toHaveBeenCalled();
    const active = { id: 'new', snippetType: 'edit', createdAt: '2026-01-04' };
    page.mockReturnValue(of([{ id: 'entry', subsnippets: [active] }]));
    await component.feed.apply({ operationType: 'join' });
    expect(reload).toHaveBeenCalledOnce();
  });

  it.each(['parent', 'child'])(
    'updates locks for a buffered %s without mounted rows',
    async (id) => {
      const row = { id: 'parent', subsnippets: [{ id: 'child', snippetType: 'paragraph' }] };
      vi.mocked(component.logbookScrollService.bufferedRows).mockRestore();
      const replace = vi.fn();
      component.logbookScrollService.datasource = {
        adapter: {
          init: true,
          relax: vi.fn(),
          fix: ({ updater }) => updater({ data: row, element: null }),
          replace,
        },
      } as any;
      const cleanup = vi
        .spyOn(component['logbookItemDataService'], 'deleteAllInProgressEditing')
        .mockResolvedValue(undefined);
      const lock = { id: 'lock', parentId: id, snippetType: 'edit', createdAt: '2026-01-02' };
      await component.feed.apply({ operationType: 'insert', content: lock });
      expect(replace).toHaveBeenCalledTimes(1);
      const updated = replace.mock.calls[0][0].items[0];
      expect(updated.id).toBe('parent');
      expect(
        id === 'parent' ? updated.subsnippets.at(-1) : updated.subsnippets[0].subsnippets[0],
      ).toEqual(lock);
      expect(row.subsnippets).toEqual([{ id: 'child', snippetType: 'paragraph' }]);
      Object.assign(row, updated);
      await component.feed.apply({
        operationType: 'insert',
        content: { ...lock, id: 'stale', createdAt: '2026-01-01', toDelete: true },
      });
      expect(replace).toHaveBeenCalledTimes(1);
      expect(cleanup).not.toHaveBeenCalled();
      const release = { ...lock, id: 'release', createdAt: '2026-01-03', toDelete: true };
      replace.mockImplementationOnce(async () => {
        await Promise.resolve();
        expect(cleanup).not.toHaveBeenCalled();
      });
      await component.feed.apply({ operationType: 'insert', content: release });
      const released = replace.mock.calls[1][0].items[0];
      expect(
        id === 'parent' ? released.subsnippets.at(-1) : released.subsnippets[0].subsnippets[0],
      ).toEqual(release);
      Object.assign(row, released);
      await component.feed.apply({ operationType: 'insert', content: release });
      expect(cleanup).toHaveBeenCalledExactlyOnceWith(id);
      await component.feed.apply({ operationType: 'insert', content: lock });
      expect(replace).toHaveBeenCalledTimes(2);

      const next = { ...lock, id: 'new', createdAt: '2026-01-04' };
      await component.feed.apply({ operationType: 'insert', content: next });
      expect(replace).toHaveBeenCalledTimes(3);
      const resumed = replace.mock.calls[2][0].items[0];
      const comment = { id: 'child', snippetType: 'paragraph' };
      expect(resumed.subsnippets).toEqual(
        id === 'parent' ? [comment, next] : [{ ...comment, subsnippets: [next] }],
      );
      expect(component.childSnippets.length).toBe(0);
    },
  );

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
      if (i === 3) window.innerWidth = 10;
      window.dispatchEvent(new Event('resize'));
      component.onResized();
      expect(updateViewHeightsSpy).toHaveBeenCalledTimes(t.output);
      expect(component.mobile()).toEqual(i === 3);
    });
  });

  it.each([
    { order: 'ASC', index: 9, top: 200 },
    { order: 'DESC', index: 0, top: 0 },
  ])('jumps to the newest entry ($order)', async ({ order, index, top }) => {
    component.config = { ...component.config, view: { order: [`defaultOrder ${order}`] } };
    vi.spyOn(component['logbookItemDataService'], 'getCount$').mockReturnValue(of({ count: 10 }));
    const jump = vi
      .spyOn(component['logbookScrollService'], 'goToSnippetIndex')
      .mockResolvedValue(undefined);
    const viewport = { scrollTop: 25, scrollHeight: 200 };
    component.snippetContainerRef = { nativeElement: viewport };
    await component['jumpToNewest']();
    expect(viewport.scrollTop).toBe(top);
    expect(jump).toHaveBeenCalledExactlyOnceWith(index);
  });

  it.each(['ASC', 'DESC'])(
    'hides Newest when the last row is deleted before the viewport shrinks (%s)',
    async (order) => {
      fixture.autoDetectChanges();
      component.config = { ...component.config, view: { order: [`defaultOrder ${order}`] } };
      vi.spyOn<any, any>(component, 'isAtNewest').mockReturnValue(false);
      const newest = () => fixture.nativeElement.querySelector('button.float');
      component.feed.count.set(1);
      await vi.advanceTimersByTimeAsync(50);
      expect(newest()?.classList.contains('float--top')).toBe(order === 'DESC');
      component.feed.count.set(0);
      await vi.advanceTimersByTimeAsync(50);
      expect(newest()).toBeNull();
    },
  );

  it.each([
    { order: 'DESC', scrollTop: 1, at: true },
    { order: 'DESC', scrollTop: 2, at: false },
    { order: 'ASC', scrollTop: 99, at: true },
    { order: 'ASC', scrollTop: 98, at: false },
  ])('is at the newest entry at most one pixel away ($order, $scrollTop)', (feed) => {
    component.config = { ...component.config, view: { order: [`defaultOrder ${feed.order}`] } };
    component.snippetContainerRef = {
      nativeElement: { scrollTop: feed.scrollTop, scrollHeight: 200, clientHeight: 100 },
    };
    expect(component['isAtNewest']()).toBe(feed.at);
  });

  it.each([
    { order: 'ASC', loaded: true },
    { order: 'ASC', loaded: false },
    { order: 'DESC', loaded: true },
    { order: 'DESC', loaded: false },
  ])('goes to the newest entry on a click ($order, loaded: $loaded)', ({ order, loaded }) => {
    component.config = { ...component.config, view: { order: [`defaultOrder ${order}`] } };
    const scroll = component['logbookScrollService'];
    vi.spyOn(scroll, order === 'ASC' ? 'isEOF' : 'isBOF', 'get').mockReturnValue(loaded);
    const move = vi.spyOn<any, any>(component, 'scrollToNewest').mockReturnValue(undefined);
    const jump = vi.spyOn<any, any>(component, 'jumpToNewest').mockResolvedValue(undefined);
    const align = vi.spyOn<any, any>(scroll, 'alignSearchAnchor').mockResolvedValue(undefined);
    void scroll.anchorSearchResult('selected');
    align.mockClear();
    component.onNewestClick();
    expect(scroll['searchAnchor']).toBeNull();
    expect(move).toHaveBeenCalledTimes(loaded ? 1 : 0);
    expect(jump).toHaveBeenCalledTimes(loaded ? 0 : 1);
  });

  it('should set mobile', () => {
    window.innerWidth = 10;
    window.dispatchEvent(new Event('resize'));
    expect(component.mobile()).toEqual(true);
  });

  it('opens one mobile editor when two taps await the same buffer', async () => {
    const buffer = deferred<[]>();
    vi.mocked(component.logbookScrollService.bufferedRows).mockReturnValue(buffer.promise);
    const dialogs = vi.spyOn(component.dialog, 'openDialogs', 'get').mockReturnValue([]);
    const open = vi.spyOn(component.dialog, 'open').mockImplementation(() => {
      const ref = {} as MatDialogRef<unknown>;
      dialogs.mockReturnValue([ref]);
      return ref;
    });
    const first = component.openDialog();
    const second = component.openDialog();
    buffer.resolve([]);
    await Promise.all([first, second]);
    expect(open).toHaveBeenCalledTimes(1);
    dialogs.mockReturnValue([]);
  });

  it.each([
    ['ASC', false, true, ['last']],
    ['DESC', true, false, ['first']],
    ['ASC', true, false, undefined],
    ['DESC', false, true, undefined],
  ] as const)(
    'inherits tags only at the newest edge (%s, bof=%s, eof=%s)',
    async (order, bof, eof, expected) => {
      component.config = { ...component.config, view: { order: ['defaultOrder ' + order] } };
      const scroll = component.logbookScrollService;
      vi.spyOn(scroll, 'isBOF', 'get').mockReturnValue(bof);
      vi.spyOn(scroll, 'isEOF', 'get').mockReturnValue(eof);
      vi.mocked(scroll.bufferedRows).mockResolvedValue([
        { id: 'a', tags: ['first'] },
        { id: 'b', tags: ['last'] },
      ]);
      const open = vi.spyOn(component.dialog, 'open').mockReturnValue(undefined);
      await component.openDialog();
      expect(open.mock.lastCall[1].data).toMatchObject({
        defaultTags: expected,
        originId: component.originId,
      });
    },
  );

  it('sends only when the shortcut is pressed in the editor or its tags', () => {
    const add = vi.spyOn(component, 'addContent').mockResolvedValue(undefined);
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

  it('allows selecting the same mobile photo again after upload failure', async () => {
    window.innerWidth = 390;
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[type=file]');
    const photo = new File(['picture'], 'camera.png');
    Object.defineProperty(input, 'files', { value: [photo] });
    const button = fixture.nativeElement.querySelector('.quick__photo');
    const clear = vi.spyOn(input, 'value', 'set');
    const upload = deferred();
    const submit = vi
      .spyOn(component, 'submitContent')
      .mockReturnValueOnce(upload.promise)
      .mockResolvedValue(undefined);
    input.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
    upload.reject(new Error('offline'));
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
    expect(clear).toHaveBeenCalledWith('');
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain(
      'Send failed',
    );
    expect(component.sendError()).toBeInstanceOf(Error);
    input.dispatchEvent(new Event('change'));
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(submit).toHaveBeenCalledTimes(2);
    expect(submit.mock.lastCall[0].files[0].file).toBe(photo);
    expect(component.sendError()).toBeNull();
    expect(fixture.nativeElement.querySelector('[role=alert]')).toBeNull();
  });

  it('blocks a direct composer send until image uploads finish', async () => {
    const submit = vi.spyOn(component, 'submitContent').mockResolvedValue(undefined);
    const editor = {
      model: { document: { version: 1 } },
      getData: () => '<p>measurement</p>',
      fileAttachments: [],
      setData: vi.fn(),
    };
    component.editorContentRef = { editorInstance: editor } as any;
    component.tagEditorRef = { tag: [], addTyped: vi.fn() } as any;
    component['uploading'].set(true);
    await component.addContent();
    expect(submit).not.toHaveBeenCalled();
    expect(editor.setData).not.toHaveBeenCalled();
    component['uploading'].set(false);
    await component.addContent();
    expect(submit).toHaveBeenCalledOnce();
  });

  it('keeps a newer revision even when the same measurement is entered again', async () => {
    vi.spyOn(component, 'submitContent').mockResolvedValue(undefined);
    const editor = {
      model: { document: { version: 1 } },
      getData: () => '<p>same</p>',
      fileAttachments: [],
      setData: vi.fn(),
    };
    component.editorContentRef = { editorInstance: editor } as any;
    component.tagEditorRef = { tag: [], addTyped: vi.fn() } as any;
    const pending = component.addContent();
    editor.model.document.version += 2;
    await pending;
    expect(editor.setData).not.toHaveBeenCalled();
  });

  it('reports conversion errors without losing the editor draft', async () => {
    const editor = {
      model: { document: { version: 1 } },
      getData: () => '<p><img src="https://example.invalid/missing"></p>',
      fileAttachments: [],
      setData: vi.fn(),
    };
    component.editorContentRef = { editorInstance: editor } as any;
    await component.addContent();
    expect(component.sendError()).toBeInstanceOf(Error);
    expect(component.sending()).toBe(false);
    expect(editor.setData).not.toHaveBeenCalled();
  });

  it('preserves drafts and ignores repeated sends after a failure', async () => {
    const submit = vi
      .spyOn(component, 'submitContent')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    let html = '<p>draft</p>';
    const editor = {
      model: { document: { version: 1 } },
      getData: () => html,
      fileAttachments: [new File(['draft'], 'draft.txt')],
      setData: vi.fn(),
    };
    component.editorContentRef = { editorInstance: editor } as any;
    component.tagEditorRef = { tag: [], addTyped: vi.fn() } as any;
    await component.addContent();
    expect(component.sendError()).toBeInstanceOf(Error);
    const pending = component.addContent();
    void component.addContent();
    html = '<p>next</p>';
    editor.model.document.version++;
    await pending;
    expect(submit).toHaveBeenCalledTimes(2);
    expect(editor.setData).not.toHaveBeenCalled();
    expect(editor.fileAttachments).toHaveLength(1);
    const accepted = component.addContent();
    vi.spyOn(component.logbookScrollService, 'initialize').mockResolvedValue(undefined);
    const refreshed = component.feed.initialize(component.config);
    await Promise.all([accepted, refreshed]);
    expect(editor.fileAttachments).toHaveLength(0);
    expect(editor.setData).toHaveBeenCalledExactlyOnceWith('');
  });

  it('does not jump on a remote insert after an empty send', async () => {
    component.editorContentRef = {
      editorInstance: {
        getData: () => '',
        fileAttachments: [],
        model: { document: { version: 1 } },
      },
    } as any;
    component.tagEditorRef = { addTyped: vi.fn() } as any;
    const jump = vi.spyOn<any, any>(component, 'jumpToNewest').mockResolvedValue(undefined);
    await component.addContent();
    component.feed.inserted.next();
    expect(jump).not.toHaveBeenCalled();
  });

  it('sends the tag still being typed', () => {
    const submit = vi.spyOn(component, 'submitContent').mockResolvedValue(undefined);
    const tags = [{ name: 'shift' }];
    component.editorContentRef = {
      editorInstance: {
        model: { document: { version: 1 } },
        getData: () => '<p>note</p>',
        fileAttachments: [],
        setData: vi.fn(),
      },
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

    it('hides the tools after a slow send when the cursor left the box meanwhile', async () => {
      const sent = deferred();
      vi.spyOn(component, 'submitContent').mockReturnValue(sent.promise);
      let html = '<p>Beam is back</p>';
      component.editorContentRef = {
        editorInstance: {
          model: { document: { version: 1 } },
          getData: () => html,
          setData: (text: string) => (html = text),
        },
      } as any;
      component.tagEditorRef = { tag: [], addTyped: vi.fn() } as any;
      component.wakeComposer();
      const sending = component.addContent();
      box().dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(300);
      expect(component.composerRests()).toBe(false);
      sent.resolve();
      await sending;
      await vi.advanceTimersByTimeAsync(300);
      expect(component.composerRests()).toBe(true);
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
      component.editorContentRef = {
        editorInstance: {
          ui: { getEditableElement: () => ({ getClientRects: () => [{}] }) },
          editing: { view: { focus } },
        },
      } as any;
      component.setFocusToEditor();
      fixture.detectChanges();
      expect(focus).toHaveBeenCalled();
      expect(box().classList).not.toContain('composer--rest');
    });

    describe('when the editor is ready', () => {
      let listeners: Record<string, (...args: unknown[]) => void>;
      let keys: Record<string, { press: (...args: unknown[]) => void; options: unknown }>;
      const listen = (name: string, listener: (...args: unknown[]) => void) =>
        (listeners[name] = listener);
      const ready = () =>
        component.onEditorReady({
          plugins: { get: () => ({ loaders: [] }) },
          listenTo: () => undefined,
          ui: {
            getEditableElement: () => ({ parentElement: { insertBefore: () => undefined } }),
            view: { toolbar: { element: {} } },
            focusTracker: { isFocused: false, on: listen },
          },
          model: { document: { on: listen } },
          keystrokes: {
            set: (key: string, press: (...args: unknown[]) => void, options: unknown) =>
              (keys[key] = { press, options }),
          },
        });

      beforeEach(() => {
        listeners = {};
        keys = {};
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
      .spyOn(component['logbookItemDataService'], 'getIndex$')
      .mockReturnValue(of(-1));
    component['scrollToElement']();
    fixture.detectChanges();
    expect(getIndexSpy).toHaveBeenCalledWith(_id, componentConfig);
  });

  describe('tag filter', () => {
    let start: MockInstance<LogbookItemComponent['feed']['initialize']>;
    beforeEach(() => {
      start = vi.spyOn(component.feed, 'initialize').mockResolvedValue(undefined);
    });

    it('narrows the feed to the picked tags and shows them above it', () => {
      component.tagFilter.add('plan');
      fixture.detectChanges();

      expect(start.mock.lastCall[0].filter.entryTags).toEqual(['plan']);
      expect(component.config.filter.entryTags).toBeUndefined();
      const bar: HTMLElement = fixture.nativeElement.querySelector('app-feed-tag-filter-bar');
      expect(bar.textContent).toContain('plan');
      bar
        .querySelector<HTMLButtonElement>('[aria-label="Remove the tag plan from the filter"]')
        .click();
      fixture.detectChanges();

      expect(start.mock.lastCall[0]).toBe(component.config);
      expect(bar.textContent.trim()).toBe('');
    });

    it('stays at the newest entry when the click on a tag shortens the feed', () => {
      component.onReaderInput();
      component.tagFilter.add('plan');

      expect(component['readerScrollsUntil']).toBe(0);
      expect(component['pinnedToEnd']).toBe(true);
    });

    describe('for a reader away from the newest entry', () => {
      let lookup: MockInstance<LogbookItemComponent['logbookItemDataService']['getIndex$']>;
      let jump: MockInstance<LogbookItemComponent['logbookScrollService']['goToSnippetIndex']>;
      let hold: MockInstance<LogbookItemComponent['logbookScrollService']['holdEntry']>;
      const rowAt = (top: number) => {
        const row = document.createElement('div');
        row.getBoundingClientRect = () => ({ top }) as DOMRect;
        return row;
      };

      beforeEach(() => {
        component.logbookScrollService.datasource = {
          adapter: { eof: false, firstVisible: { data: { id: 'in-sight' }, element: rowAt(-30) } },
        } as unknown as IDatasource;
        const picked = { snippet: { id: 'picked' }, host: { nativeElement: {} } };
        picked.host.nativeElement = { parentElement: rowAt(140) };
        component.childSnippets.reset([picked as unknown as SnippetComponent]);
        const scroll = component.logbookScrollService;
        lookup = vi.spyOn(component['logbookItemDataService'], 'getIndex$').mockReturnValue(of(7));
        jump = vi.spyOn(scroll, 'goToSnippetIndex').mockResolvedValue(undefined);
        hold = vi.spyOn(scroll, 'holdEntry').mockResolvedValue(undefined);
      });

      it('holds the entry whose tag was picked where it stands', async () => {
        component.tagFilter.add('plan', 'picked');
        await vi.advanceTimersByTimeAsync(0);

        expect(lookup.mock.lastCall[0]).toBe('picked');
        expect(lookup.mock.lastCall[1].filter.entryTags).toEqual(['plan']);
        expect(jump).toHaveBeenCalledExactlyOnceWith(7);
        expect(hold).toHaveBeenCalledExactlyOnceWith('picked', 140);
        expect(component['pinnedToEnd']).toBe(false);
      });

      it('holds the first entry in sight when a tag is removed', async () => {
        component.tagFilter.add('plan', 'picked');
        await vi.advanceTimersByTimeAsync(0);
        hold.mockClear();

        component.tagFilter.clear();
        await vi.advanceTimersByTimeAsync(0);

        expect(lookup).toHaveBeenLastCalledWith('in-sight', component.config);
        expect(hold).toHaveBeenCalledExactlyOnceWith('in-sight', -30);
      });

      describe('when the picked tags leave a list that does not scroll', () => {
        const frame = (top: number, bottom: number) => ({ top, bottom }) as DOMRect;
        let picked: HTMLElement;

        beforeEach(async () => {
          component.tagFilter.add('plan', 'picked');
          await vi.advanceTimersByTimeAsync(0);
          hold.mockClear();
          Object.assign(component.logbookScrollService.datasource.adapter, { eof: true });
          const feed: HTMLElement = component.snippetContainerRef.nativeElement;
          vi.spyOn(feed, 'getBoundingClientRect').mockReturnValue(frame(0, 600));
          picked = component.childSnippets.first.host.nativeElement.parentElement;
        });

        it.each([
          { where: 'in sight', box: frame(200, 320), held: ['picked', 200] },
          { where: 'out of sight', box: frame(-320, -200), held: ['in-sight', -30] },
        ])('goes back to what was read on Clear, with that entry $where', async ({ box, held }) => {
          picked.getBoundingClientRect = () => box;

          component.tagFilter.clear();
          await vi.advanceTimersByTimeAsync(0);

          expect(hold).toHaveBeenCalledExactlyOnceWith(...held);
        });

        it('stays at the newest entry on Clear once the reader asked for it', async () => {
          component.onNewestClick();
          component.tagFilter.clear();
          await vi.advanceTimersByTimeAsync(0);

          expect(hold).not.toHaveBeenCalled();
          expect(component['pinnedToEnd']).toBe(true);
        });
      });

      it('forgets the held entry once no tag is picked', async () => {
        component.tagFilter.add('plan', 'picked');
        await vi.advanceTimersByTimeAsync(0);
        component.tagFilter.clear();
        await vi.advanceTimersByTimeAsync(0);
        hold.mockClear();

        Object.assign(component.logbookScrollService.datasource.adapter, { eof: true });
        component.tagFilter.add('beam', 'picked');
        await vi.advanceTimersByTimeAsync(0);

        expect(hold).not.toHaveBeenCalled();
      });

      it('holds the same entry when the tags change again while the feed loads', async () => {
        const found = new Subject<number>();
        lookup.mockReturnValueOnce(found);
        component.tagFilter.add('plan', 'picked');
        component.feed.count.set(0);

        component.tagFilter.clear();
        await vi.advanceTimersByTimeAsync(0);

        expect(lookup).toHaveBeenLastCalledWith('picked', component.config);
        expect(hold).toHaveBeenCalledExactlyOnceWith('picked', 140);
      });

      it('announces a new entry above the held one, with the newest on top', async () => {
        const config = structuredClone(defaultConfig[1].config);
        config.view.order = ['defaultOrder DESC'];
        setConfig(config);
        component.tagFilter.add('plan', 'picked');
        await vi.advanceTimersByTimeAsync(0);
        Object.assign(component.logbookScrollService.datasource.adapter, { bof: true });

        component.feed.inserting.next();
        component.feed.inserted.next('new');

        expect(component['newEntries']()).toBe(1);
      });

      it('leaves the feed to a reader who moved on before the entry was found', async () => {
        const found = new Subject<number>();
        lookup.mockReturnValue(found);

        component.tagFilter.add('plan', 'picked');
        component.onReaderInput();
        found.next(7);
        await vi.advanceTimersByTimeAsync(0);

        expect(jump).not.toHaveBeenCalled();
      });

      it('goes to the newest entry, not back to what was read, on Show all', async () => {
        vi.spyOn(component, 'submitContent').mockResolvedValue(undefined);
        const { action } = toast();
        composer(['S1']);
        component.tagFilter.add('plan', 'picked');
        await component.addContent();
        lookup.mockClear();

        action.next();
        await vi.advanceTimersByTimeAsync(0);

        expect(component.tagFilter.active()).toBe(false);
        expect(lookup).not.toHaveBeenCalled();
        expect(component['pinnedToEnd']).toBe(true);
      });
    });

    it('hands the focus on when the pressed button goes away', () => {
      const feed: HTMLElement = component.snippetContainerRef.nativeElement;
      const bar: HTMLElement = fixture.nativeElement.querySelector('app-feed-tag-filter-bar');
      const focused = () => document.activeElement?.getAttribute('aria-label');
      const press = (label: string) =>
        Array.from(bar.querySelectorAll('button'))
          .find((button) => (button.getAttribute('aria-label') ?? button.textContent) === label)
          .click();
      const tag = feed.appendChild(document.createElement('button'));

      for (const name of ['plan', 'S1', 'beam']) {
        tag.focus();
        component.tagFilter.add(name, 'entry');
        fixture.detectChanges();
        expect(focused()).toBe(`Remove the tag ${name} from the filter`);
      }

      (bar.querySelector('button') as HTMLElement).focus();
      press('Remove the tag plan from the filter');
      fixture.detectChanges();
      expect(focused()).toBe('Remove the tag S1 from the filter');

      press('Clear');
      fixture.detectChanges();
      expect(document.activeElement).toBe(feed);
    });

    it('leaves the focus alone when it is somewhere else', () => {
      const elsewhere = document.body.appendChild(document.createElement('button'));
      elsewhere.focus();

      component.tagFilter.add('plan', 'entry');
      fixture.detectChanges();
      component.tagFilter.clear();
      fixture.detectChanges();

      expect(document.activeElement).toBe(elsewhere);
      elsewhere.remove();
    });

    it('keeps the picked tags when only the title or display settings change', () => {
      component.tagFilter.add('plan');
      const config = structuredClone(defaultConfig[1].config);
      config.general.title = 'Renamed';
      config.view.showSnippetHeader = true;
      setConfig(config);

      expect(component.tagFilter.tags()).toEqual(['plan']);
      expect(start.mock.lastCall[0].filter.entryTags).toEqual(['plan']);
    });

    it.each([
      ['another logbook', { targetId: 'other' }],
      ['other added logbooks', { additionalLogbooks: ['extra'] }],
    ])('drops the picked tags for %s', (_, filter) => {
      component.tagFilter.add('plan');
      const config = structuredClone(defaultConfig[1].config);
      Object.assign(config.filter, filter);
      setConfig(config);

      expect(component.tagFilter.active()).toBe(false);
      expect(start.mock.lastCall[0]).toBe(component.config);
    });

    it('drops the picked tags for another widget', () => {
      component.tagFilter.add('plan');
      start.mockClear();
      fixture.componentRef.setInput('widgetId', 'other-widget');
      fixture.detectChanges();

      expect(component.tagFilter.active()).toBe(false);
      expect(start).toHaveBeenCalledExactlyOnceWith(component.config);
    });

    it('keeps a send error and the draft pictures when the tags change', () => {
      const picture = new File(['x'], 'beam.png');
      component['draftImages'].set('blob:beam', picture);
      component.sendError.set(new Error('503'));

      component.tagFilter.add('plan');
      component.tagFilter.clear();

      expect(component.sendError()).toBeInstanceOf(Error);
      expect(component['draftImages'].get('blob:beam')).toBe(picture);
    });

    it('keeps the filter when the search cannot look up a result', async () => {
      component.tagFilter.add('plan');
      const selections = new Subject<SearchSelection>();
      component['scrollToElementService'].$selectedItem = selections;
      component['scrollToElement']();
      const lookup = vi
        .spyOn(component['logbookItemDataService'], 'getIndex$')
        .mockReturnValue(throwError(() => new Error('503')));
      const jump = vi.spyOn(component, 'goToSnippetIndex').mockResolvedValue(undefined);

      selections.next({ event: { id: 'result' }, config: component.config });
      await vi.advanceTimersByTimeAsync(0);

      expect(lookup).toHaveBeenCalledOnce();
      expect(jump).not.toHaveBeenCalled();
      expect(component.tagFilter.tags()).toEqual(['plan']);
    });

    it.each([
      { found: [5], index: 5, filtered: true },
      { found: [-1, 42], index: 42, filtered: false },
    ])(
      'opens a search result in the filtered feed, or among all entries ($found)',
      async ({ found, index, filtered }) => {
        component.tagFilter.add('plan');
        const selections = new Subject<SearchSelection>();
        component['scrollToElementService'].$selectedItem = selections;
        component['scrollToElement']();
        const lookup = vi.spyOn(component['logbookItemDataService'], 'getIndex$');
        found.forEach((value) => lookup.mockReturnValueOnce(of(value)));
        const jump = vi.spyOn(component, 'goToSnippetIndex').mockResolvedValue(undefined);
        vi.spyOn(component.logbookScrollService, 'anchorSearchResult').mockResolvedValue(undefined);

        selections.next({ event: { id: 'result' }, config: component.config });
        await vi.advanceTimersByTimeAsync(0);

        expect(lookup.mock.calls[0][1].filter.entryTags).toEqual(['plan']);
        expect(jump.mock.calls.map(([at]) => at)).toEqual([index]);
        expect(component.tagFilter.active()).toBe(filtered);
        if (!filtered) expect(lookup.mock.calls[1][1]).toBe(component.config);
      },
    );

    function composer(tags: string[]) {
      component.editorContentRef = {
        editorInstance: {
          model: { document: { version: 1 } },
          getData: () => '<p>measurement</p>',
          fileAttachments: [],
          setData: vi.fn(),
        },
      } as any;
      component.tagEditorRef = { tag: tags.map((name) => ({ name })), addTyped: vi.fn() } as any;
    }

    function toast() {
      const action = new Subject<void>();
      const dismiss = vi.fn();
      const open = vi
        .spyOn(component['snackbars'], 'showNotice')
        .mockReturnValue({ onAction: () => action, dismiss } as any);
      return { open, action, dismiss };
    }

    it('tells the writer when the filter hides what they sent', async () => {
      vi.spyOn(component, 'submitContent').mockResolvedValue(undefined);
      const { open, action } = toast();
      composer(['S1']);
      component.tagFilter.add('plan');

      await component.addContent();
      expect(open).toHaveBeenCalledOnce();
      expect(open.mock.lastCall[1]).toBe('Show all');
      action.next();

      expect(component.tagFilter.active()).toBe(false);
    });

    it('decides after the save, against the filter of that moment', async () => {
      const sent = deferred<void>();
      vi.spyOn(component, 'submitContent').mockReturnValue(sent.promise);
      const { open } = toast();
      composer(['S1']);
      component.tagFilter.add('plan');

      const pending = component.addContent();
      component.tagFilter.clear();
      sent.resolve();
      await pending;

      expect(open).not.toHaveBeenCalled();
    });

    it('leaves a newer filter alone and closes the message when the tags change', async () => {
      vi.spyOn(component, 'submitContent').mockResolvedValue(undefined);
      const { action, dismiss } = toast();
      composer(['S1']);
      component.tagFilter.add('plan');
      await component.addContent();

      component.tagFilter.add('beam');
      action.next();

      expect(dismiss).toHaveBeenCalled();
      expect(component.tagFilter.tags()).toEqual(['plan', 'beam']);
    });

    it.each([
      ['a phone dialog', { parentId: '12345parentID', linkType: 'paragraph', tags: ['S1'] }, true],
      ['an entry the view hides', { parentId: 'elsewhere', linkType: 'paragraph' }, false],
      ['a comment', { parentId: 'entry', linkType: 'comment' }, false],
      ['an edit', { id: 'entry', parentId: '12345parentID', linkType: 'paragraph' }, false],
    ])('reports a save from %s: %s', (_, entry, reported) => {
      const { open } = toast();
      component.tagFilter.add('plan');

      component.noticeSaved(entry as ChangeStreamNotification);

      expect(open).toHaveBeenCalledTimes(reported ? 1 : 0);
    });

    it('reports a photo the filter hides', async () => {
      vi.spyOn(component, 'submitContent').mockResolvedValue(undefined);
      const { open } = toast();
      component.tagFilter.add('plan');
      const input = document.createElement('input');
      Object.defineProperty(input, 'files', { value: [new File(['x'], 'beam.png')] });

      await component.onFileChanged({ target: input } as unknown as Event);

      expect(open).toHaveBeenCalledOnce();
    });

    it.each([
      ['the feed goes away', () => fixture.destroy()],
      [
        'the widget shows another logbook',
        () => {
          const config = structuredClone(defaultConfig[1].config);
          config.filter.targetId = 'other';
          setConfig(config);
        },
      ],
    ])('takes the message away when %s', (_, leave) => {
      const { open, dismiss } = toast();
      component.tagFilter.add('plan');
      component.noticeSaved({ parentId: '12345parentID', linkType: 'paragraph', tags: ['S1'] });
      expect(open).toHaveBeenCalledOnce();

      leave();

      expect(dismiss).toHaveBeenCalled();
    });
  });

  function prepareSearchFeed(initialization = Promise.resolve()) {
    vi.spyOn(component.feed, 'initialize').mockReturnValueOnce(initialization);
    setConfig();
  }

  it.each([null, new Error('offline')])(
    'keeps the count of new entries until the newest one is there (page error: %s)',
    async (error) => {
      const scroll = component.logbookScrollService;
      vi.spyOn(component['logbookItemDataService'], 'getCount$').mockReturnValue(of({ count: 10 }));
      vi.spyOn(scroll, 'goToSnippetIndex').mockResolvedValue(undefined);
      vi.spyOn(scroll, 'isEOF', 'get').mockReturnValue(true);
      vi.spyOn(scroll, 'pageError').mockReturnValue(error);
      scroll.datasource = { adapter: { relax: vi.fn() } } as unknown as IDatasource;
      component['pinnedToEnd'] = false;
      component.feed.inserted.next('new');
      await component['jumpToNewest']();
      await vi.advanceTimersByTimeAsync(0);
      expect(component['newEntries']()).toBe(error ? 1 : 0);
    },
  );

  it('only jumps to the latest result when opening a new feed', async () => {
    const ready = deferred();
    prepareSearchFeed(ready.promise);
    const selections = new Subject<SearchSelection>();
    component['scrollToElementService'].$selectedItem = selections;
    component['scrollToElement']();
    vi.spyOn(component['logbookItemDataService'], 'getIndex$')
      .mockReturnValueOnce(of(10))
      .mockReturnValueOnce(of(20));
    const jump = vi.spyOn(component, 'goToSnippetIndex').mockResolvedValue(undefined);
    const anchor = vi
      .spyOn(component.logbookScrollService, 'anchorSearchResult')
      .mockResolvedValue(undefined);
    selections.next({ event: { id: 'older' }, config: component.config });
    await vi.advanceTimersByTimeAsync(0);
    selections.next({ event: { id: 'newer' }, config: component.config });
    await vi.advanceTimersByTimeAsync(0);
    expect(jump).not.toHaveBeenCalled();
    ready.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(jump.mock.calls.map(([index]) => index)).toEqual([20]);
    expect(anchor).toHaveBeenCalledExactlyOnceWith('newer');
  });

  it('ignores a superseded search index lookup', async () => {
    prepareSearchFeed();
    const selections = new Subject<SearchSelection>();
    component['scrollToElementService'].$selectedItem = selections;
    const older = new Subject<number>();
    vi.spyOn(component['logbookItemDataService'], 'getIndex$')
      .mockReturnValueOnce(older)
      .mockReturnValueOnce(of(119));
    const jump = vi.spyOn(component, 'goToSnippetIndex').mockResolvedValue(undefined);
    const anchor = vi
      .spyOn(component['logbookScrollService'], 'anchorSearchResult')
      .mockResolvedValue(undefined);
    component['scrollToElement']();

    selections.next({ event: { id: 'older' }, config: component.config });
    expect(older.observed).toBe(true);
    selections.next({ event: { id: 'newer' }, config: component.config });
    await vi.advanceTimersByTimeAsync(0);
    expect(older.observed).toBe(false);
    older.next(248);
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.mocked(jump).mock.calls.map(([index]) => index)).toEqual([119]);
    expect(vi.mocked(anchor).mock.calls).toEqual([['newer']]);
  });

  ['wheel', 'pointerdown', 'keydown', 'other timeline'].forEach((reason) => {
    it(`cancels a pending lookup on ${reason}`, async () => {
      const selections = new Subject<SearchSelection>();
      component['scrollToElementService'].$selectedItem = selections;
      const pending = new Subject<number>();
      vi.spyOn(component['logbookItemDataService'], 'getIndex$').mockReturnValue(pending);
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
      expect(pending.observed).toBe(false);
      pending.next(119);
      await vi.advanceTimersByTimeAsync(0);
      expect(jump).not.toHaveBeenCalled();
      expect(anchor).not.toHaveBeenCalled();
    });
  });

  describe('an entry that gets its full height', () => {
    let toEnd: MockInstance;
    let isEOF: MockInstance;

    const openFeed = async (order: string) => {
      const config = { ...defaultConfig[1].config, view: { order: [order] } };
      vi.spyOn(component.feed, 'start').mockReturnValue(undefined);
      vi.spyOn(component['logbookScrollService'], 'initialize').mockResolvedValue({
        index: 1,
        count: 2,
      });
      setConfig(config);
      await vi.advanceTimersByTimeAsync(0);
      toEnd.mockClear();
    };

    beforeEach(() => {
      toEnd = vi.spyOn<any, any>(component, 'scrollToNewest').mockReturnValue(undefined);
      isEOF = vi.spyOn(component['logbookScrollService'], 'isEOF', 'get').mockReturnValue(true);
    });

    it('leaves the feed at its newest entry', async () => {
      await openFeed('defaultOrder ASC');
      component.onEntryResized();
      expect(toEnd).toHaveBeenCalledOnce();
    });

    it('does not move a feed that has its newest entry on top', async () => {
      await openFeed('defaultOrder DESC');
      component.onEntryResized();
      expect(toEnd).not.toHaveBeenCalled();
    });

    it('does not move a feed that has not read its newest entry', async () => {
      await openFeed('defaultOrder ASC');
      isEOF.mockReturnValue(false);
      component.onEntryResized();
      expect(toEnd).not.toHaveBeenCalled();
    });

    ['wheel', 'pointerdown', 'keydown'].forEach((input) => {
      it(`keeps the feed at the newest entry after a ${input} that does not scroll`, async () => {
        await openFeed('defaultOrder ASC');
        component.snippetContainerRef.nativeElement.dispatchEvent(new Event(input));
        component.onEntryResized();
        expect(toEnd).toHaveBeenCalledOnce();
      });

      it(`does not move the feed after a ${input} that scrolls up`, async () => {
        await openFeed('defaultOrder ASC');
        const feed: HTMLElement = component.snippetContainerRef.nativeElement;
        Object.defineProperty(feed, 'scrollHeight', { value: 1000, configurable: true });
        Object.defineProperty(feed, 'clientHeight', { value: 300, configurable: true });
        Object.defineProperty(feed, 'scrollTop', { value: 200, configurable: true });
        component['lastScrollTop'] = 700;
        feed.dispatchEvent(new Event(input));
        feed.dispatchEvent(new Event('scroll'));
        component.onEntryResized();
        expect(toEnd).not.toHaveBeenCalled();
      });
    });

    it('follows the newest entry again after the reader goes back to the end', async () => {
      await openFeed('defaultOrder ASC');
      component['stopFollowing']();
      component.onNewestClick();
      toEnd.mockClear();
      component.onEntryResized();
      expect(toEnd).toHaveBeenCalledOnce();
    });

    it('does not move the feed away from a search result', async () => {
      await openFeed('defaultOrder ASC');
      const selections = new Subject<SearchSelection>();
      component['scrollToElementService'].$selectedItem = selections;
      vi.spyOn(component['logbookItemDataService'], 'getIndex$').mockReturnValue(of(0));
      vi.spyOn(component, 'goToSnippetIndex').mockResolvedValue(undefined);
      vi.spyOn(component['logbookScrollService'], 'anchorSearchResult').mockResolvedValue(
        undefined,
      );
      component['scrollToElement']();
      const jump = vi.spyOn<any, any>(component, 'jumpToNewest').mockResolvedValue(undefined);
      component['pinnedToEnd'] = true;
      selections.next({ event: { id: 'found' }, config: component.config });
      await vi.advanceTimersByTimeAsync(0);
      component.feed.inserted.next();
      expect(jump).not.toHaveBeenCalled();
      component.onEntryResized();
      expect(toEnd).not.toHaveBeenCalled();
    });
  });

  it('does not restore an anchor after interaction during a pending jump', async () => {
    prepareSearchFeed();
    const selections = new Subject<SearchSelection>();
    component['scrollToElementService'].$selectedItem = selections;
    vi.spyOn(component['logbookItemDataService'], 'getIndex$').mockReturnValue(of(119));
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
    expect(component.goToSnippetIndex).toHaveBeenCalledOnce();
    component.cancelSearchJump();
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(anchor).not.toHaveBeenCalled();
  });

  it('does not start an old end jump after a newer search selection', async () => {
    prepareSearchFeed();
    const countResponse = new Subject<{ count: number }>();
    vi.spyOn(component['logbookItemDataService'], 'getCount$').mockReturnValue(countResponse);
    const jump = vi
      .spyOn(component['logbookScrollService'], 'goToSnippetIndex')
      .mockResolvedValue(undefined);
    void component['jumpToNewest']();
    const selections = new Subject<SearchSelection>();
    component['scrollToElementService'].$selectedItem = selections;
    vi.spyOn(component['logbookItemDataService'], 'getIndex$').mockReturnValue(of(119));
    vi.spyOn(component['logbookScrollService'], 'anchorSearchResult').mockResolvedValue(undefined);
    component['scrollToElement']();
    selections.next({ event: { id: 'newer' }, config: component.config });
    await vi.advanceTimersByTimeAsync(0);
    countResponse.next({ count: 320 });
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.mocked(jump).mock.calls.map(([index]) => index)).toEqual([119]);
  });

  it('highlights only the current jump after the viewport settles', async () => {
    const older = deferred();
    const newer = deferred();
    vi.spyOn(component.logbookScrollService, 'goToSnippetIndex')
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise);
    const first = vi.fn();
    const second = vi.fn();
    component.childSnippets.reset([
      { index: 1, highlightSnippetBorder: first } as unknown as SnippetComponent,
      { index: 2, highlightSnippetBorder: second } as unknown as SnippetComponent,
    ]);
    let current = true;
    const oldJump = component.goToSnippetIndex(0, () => current);
    current = false;
    const newJump = component.goToSnippetIndex(1);
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    newer.resolve();
    await newJump;
    older.resolve();
    await oldJump;
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('does not restore an older anchor when its jump completes last', async () => {
    prepareSearchFeed();
    const selections = new Subject<SearchSelection>();
    component['scrollToElementService'].$selectedItem = selections;
    vi.spyOn(component['logbookItemDataService'], 'getIndex$')
      .mockReturnValueOnce(of(248))
      .mockReturnValueOnce(of(119));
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
    const count = vi.spyOn(component['logbookItemDataService'], 'getCount$').mockReturnValue(
      of({
        count: 7,
      }),
    );
    const reload = vi.spyOn(component.logbookScrollService, 'reload').mockResolvedValue(undefined);
    const append = vi
      .spyOn(component.logbookScrollService, 'appendToEOF')
      .mockImplementation(() => undefined);
    const content = { id: 'replaced', snippetType: 'paragraph', textcontent: 'new' };
    await component.feed.apply({ id: content.id, operationType: 'replace', content });
    expect(count).toHaveBeenCalledWith(component.config);
    expect(component.feed.count()).toBe(7);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(append).not.toHaveBeenCalled();
  });

  it('does not reload a superseded view after a replacement count resolves', async () => {
    const countResponse = new Subject<{ count: number }>();
    const reload = vi.spyOn(component.logbookScrollService, 'reload').mockResolvedValue(undefined);
    vi.spyOn(component['logbookItemDataService'], 'getCount$').mockReturnValue(countResponse);
    const pending = component.feed.apply({
      id: 'replaced',
      operationType: 'replace',
      content: { id: 'replaced' },
    });
    component.feed.config = component.config = { ...component.config };
    countResponse.next({ count: 7 });
    await pending;
    expect(reload).not.toHaveBeenCalled();
    expect(component.feed.count()).toBe(10);
  });
});

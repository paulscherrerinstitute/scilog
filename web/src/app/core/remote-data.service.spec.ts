import { TestBed } from '@angular/core/testing';
import { AuthSessionService } from './auth-services/auth-session.service';

import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import { AppConfigService } from '../app-config.service';
import {
  LogbookDataService,
  LogbookItemDataService,
  RemoteDataService,
  SearchDataService,
  SnippetViewerDataService,
  TagDataService,
  TaskDataService,
  UserPreferencesDataService,
  WidgetPreferencesDataService,
  ViewDataService,
} from './remote-data.service';
import { firstValueFrom, lastValueFrom, Observable, of } from 'rxjs';
import { WidgetItemConfig } from './model/config';
import { AuthInterceptor } from './auth-services/auth.interceptor';
import {
  HTTP_INTERCEPTORS,
  HttpRequest,
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

const getConfig = () => ({});

describe('RemoteDataService', () => {
  let service: RemoteDataService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [],
      providers: [
        { provide: AppConfigService, useValue: { getConfig } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(RemoteDataService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should test staticFilters', () => {
    expect(service['staticFilters']()).toEqual([
      { snippetType: { inq: ['paragraph', 'image'] } },
      { deleted: false },
    ]);
  });

  it('should test addIncludeScope', () => {
    expect(service['addIncludeScope']()).toEqual({
      scope: {
        include: [
          {
            relation: 'subsnippets',
            scope: {
              where: { snippetType: 'edit' },
            },
          },
        ],
      },
    });
  });

  it('should test tagsFilter', () => {
    expect(service['tagsFilter']({ tags: ['a', 'b'], excludeTags: ['c', 'd'] })).toEqual([
      { tags: { inq: ['a', 'b'] } },
      { tags: { nin: ['c', 'd'] } },
    ]);
  });

  it('should test parentFilter', () => {
    expect(
      service['parentFilter']({ targetId: 'target', additionalLogbooks: ['add1', 'add2'] }),
    ).toEqual([{ parentId: { inq: ['target', 'add1', 'add2'] } }]);
  });
});

describe('Remote requests', () => {
  const base = 'https://scilog.example/api/v1/';
  let service: ViewDataService;
  let previousToken: string | null;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AppConfigService,
          useValue: { getConfig: () => ({ lbBaseURL: base }), getScicatSettings: () => undefined },
        },
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    });
    previousToken = localStorage.getItem('id_token');
    service = TestBed.inject(ViewDataService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    if (previousToken === null) localStorage.removeItem('id_token');
    else localStorage.setItem('id_token', previousToken);
    // Report unexpected requests without preventing Angular's test teardown.
    expect.soft(http.match(() => true).map((req) => req.request.urlWithParams)).toEqual([]);
  });

  it('serializes dashboard writes once and propagates failures', async () => {
    localStorage.setItem('id_token', 'write-token');
    const view = { name: 'Shift', configuration: { widgetConfig: [], isTemplate: false } };
    const created = service.postView(view);
    const post = http.expectOne({ method: 'POST', url: base + 'views' });
    expect(post.request.headers.get('Authorization')).toBe('Bearer write-token');
    expect(post.request.headers.get('Content-Type')).toBe('application/json');
    expect(JSON.parse(post.request.body)).toEqual(view);
    post.flush({ ...view, id: 'new' });
    expect(await created).toEqual({ ...view, id: 'new' });

    const saving = service.patchView({ name: 'Night' }, 'new');
    const patch = http.expectOne({ method: 'PATCH', url: base + 'views/new' });
    expect(JSON.parse(patch.request.body)).toEqual({ name: 'Night' });
    patch.flush('offline', { status: 503, statusText: 'Unavailable' });
    await expect(saving).rejects.toMatchObject({ status: 503 });
  });

  it('sends false in a task patch and accepts a no-content response', async () => {
    const tasks = TestBed.inject(TaskDataService);
    const complete = vi.fn();
    const saved = tasks.patchTask({ isDone: false }, 'task').then(complete);
    const patch = http.expectOne({ method: 'PATCH', url: base + 'tasks/task' });
    expect(JSON.parse(patch.request.body)).toEqual({ isDone: false });
    await Promise.resolve();
    expect(complete).not.toHaveBeenCalled();
    patch.flush(null, { status: 204, statusText: 'No Content' });
    await saved;
    expect(complete).toHaveBeenCalledTimes(1);

    const rejected = tasks.patchTask({ isDone: true }, 'task');
    http
      .expectOne({ method: 'PATCH', url: base + 'tasks/task' })
      .flush('offline', { status: 503, statusText: 'Unavailable' });
    await expect(rejected).rejects.toMatchObject({ status: 503 });
  });

  it('leaves the release available for live delivery until cleanup is requested', async () => {
    const entries = TestBed.inject(LogbookItemDataService);
    const release = entries.uploadParagraph({
      snippetType: 'edit',
      parentId: 'entry',
      toDelete: true,
    });
    const cleanup = { method: 'DELETE', url: base + 'edits/paragraphs-to-delete/entry' };
    const marker = await vi.waitFor(() =>
      http.expectOne({ method: 'POST', url: base + 'basesnippets' }),
    );
    http.expectNone(cleanup);
    marker.flush({ id: 'release' });
    await release;
    http.expectNone(cleanup);
    const removal = entries.deleteAllInProgressEditing('entry');
    http.expectOne(cleanup).flush(null);
    await removal;
  });

  function expectRead(id: string): TestRequest {
    const filter = JSON.stringify({ where: { parentId: id } });
    return http.expectOne(
      (req) =>
        req.method === 'GET' && req.url === base + 'views' && req.params.get('filter') === filter,
      'views for ' + id,
    );
  }

  it('shares only pending location reads and retries after failure', async () => {
    const books = TestBed.inject(LogbookDataService);
    const read = () => firstValueFrom(books.getLocations$());
    const request = () => http.expectOne((req) => req.url === base + 'basesnippets');
    const first = read();
    const second = read();
    request().flush('error', { status: 503, statusText: 'offline' });
    await expect(first).rejects.toMatchObject({ status: 503 });
    await expect(second).rejects.toMatchObject({ status: 503 });
    const retry = lastValueFrom(books.getLocations$());
    request().flush([{ id: 'root' }]);
    expect(await retry).toEqual([{ id: 'root' }]);
    const fresh = read();
    request().flush([]);
    expect(await fresh).toEqual([]);
  });

  it('keeps a shared location read alive only while subscribed in the same session', () => {
    const books = TestBed.inject(LogbookDataService);
    const request = () => http.expectOne((req) => req.url === base + 'basesnippets');
    const first = books.getLocations$().subscribe();
    const second = books.getLocations$().subscribe();
    const shared = request();
    first.unsubscribe();
    expect(shared.cancelled).toBe(false);
    second.unsubscribe();
    expect(shared.cancelled).toBe(true);

    const pending = books.getLocations$().subscribe();
    const previous = request();
    const sessionId = localStorage.getItem('id_session');
    TestBed.inject(AuthSessionService).end();
    if (sessionId !== null) localStorage.setItem('id_session', sessionId);
    expect(previous.cancelled).toBe(true);
    expect(pending.closed).toBe(true);
    const received = vi.fn();
    books.getLocations$().subscribe(received);
    request().flush([{ id: 'new' }]);
    expect(received).toHaveBeenCalledExactlyOnceWith([{ id: 'new' }]);
  });

  it('reads views lazily with an authenticated request and the selected parent filter', async () => {
    localStorage.setItem('id_token', 'test-token');
    const id = 'book + &/ä';
    const data = [{ id: 'one', name: 'Day' }];
    const views = service.getViews$(id);
    http.expectNone(() => true);
    const response = firstValueFrom(views);
    const read = expectRead(id);
    expect(read.request.params.keys()).toEqual(['filter']);
    expect(read.request.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    expect(read.request.headers.get('Authorization')).toBe('Bearer test-token');
    read.flush(data);
    expect(await response).toEqual(data);
  });

  it('keeps subscriptions independent and propagates HTTP errors', async () => {
    const views = service.getViews$('A');
    const sub = views.subscribe();
    const first = expectRead('A');
    const second = firstValueFrom(views);
    const next = expectRead('A');
    sub.unsubscribe();
    expect(first.cancelled).toBe(true);
    expect(next.cancelled).toBe(false);
    next.flush('offline', { status: 503, statusText: 'Unavailable' });
    await expect(second).rejects.toMatchObject({ status: 503 });
  });

  const config: WidgetItemConfig = {
    general: {},
    filter: { targetId: 'book', tags: ['red'] },
    view: { order: ['createdAt ASC'] },
  };

  // Check each transport independently against the endpoint contract as well as each other.
  async function compare(
    path: string,
    legacy: (() => Promise<unknown>) | undefined,
    reactive: () => Observable<unknown>,
    body: object | number,
    filter?: object,
    contentType: string | null = 'application/json; charset=utf-8',
    result: unknown = body,
  ): Promise<HttpRequest<unknown>> {
    const original = legacy?.();
    const first = legacy ? http.expectOne((req) => req.url === base + path) : undefined;
    if (first) {
      first.flush(body);
      if (body instanceof Blob) expect(await original).toBe(body);
      else expect(await original).toEqual(result);
    }
    const response = firstValueFrom(reactive());
    const second = http.expectOne((req) => req.url === base + path);
    for (const { request } of first ? [first, second] : [second]) {
      expect(request.method).toBe('GET');
      expect(request.headers.get('Content-Type')).toBe(contentType);
      expect(request.responseType).toBe(body instanceof Blob ? 'blob' : 'json');
      if (filter) expect(JSON.parse(request.params.get('filter'))).toEqual(filter);
      else if (path !== 'basesnippets/count') expect(request.params.keys()).toEqual([]);
    }
    if (first) expect(second.request.urlWithParams).toBe(first.request.urlWithParams);
    second.flush(body);
    if (body instanceof Blob) expect(await response).toBe(body);
    else expect(await response).toEqual(result);
    return second.request;
  }

  it('preserves metadata paths and root location ordering', async () => {
    const books = TestBed.inject(LogbookDataService);
    const data = [{ id: 'A' }, { id: 'B' }];
    await compare(
      'logbooks/A',
      () => books.getLogbookInfo('A'),
      () => books.getLogbookInfo$('A'),
      data[0],
    );
    await compare('logbooks', undefined, () => books.getAvailableLogbooks$(), data);
    await compare('basesnippets', undefined, () => books.getLocations$(), data, {
      where: { snippetType: 'location', location: 'root' },
      order: ['defaultOrder ASC'],
      include: [{ relation: 'subsnippets' }],
    });
  });

  it('only requests explicitly selected logbooks and skips HTTP for an empty selection', async () => {
    const books = TestBed.inject(LogbookDataService);
    expect(await books.getLogbooksInfo([])).toEqual([]);
    http.expectNone(() => true);
    const result = books.getLogbooksInfo(['A', 'B']);
    const read = http.expectOne((req) => req.url === base + 'logbooks');
    expect(read.request.method).toBe('GET');
    expect(read.request.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    expect(JSON.parse(read.request.params.get('filter'))).toEqual({
      where: { id: { inq: ['A', 'B'] } },
    });
    read.flush([{ id: 'B' }]);
    expect(await result).toEqual([{ id: 'B' }]);
  });

  it('keeps task, widget and pinned-snippet filters distinct', async () => {
    const tasks = TestBed.inject(TaskDataService);
    const widgets = TestBed.inject(WidgetPreferencesDataService);
    const viewer = TestBed.inject(SnippetViewerDataService);
    const rows = [{ id: 'one' }];
    await compare(
      'tasks',
      undefined,
      () => tasks.getTasks$('A'),
      rows,
      { where: { parentId: 'A', deleted: { neq: true } } },
      'application/json',
    );
    await compare('basesnippets', undefined, () => widgets.getSnippetsForLogbook$('A'), rows, {
      where: { parentId: 'A' },
    });
    await compare('basesnippets', undefined, () => viewer.getSnippetViewerData$('one'), rows, {
      where: { id: 'one' },
    });
  });

  it('retains the observable preferences contract and the profile endpoint', async () => {
    const prefs = TestBed.inject(UserPreferencesDataService);
    const prefsResult = firstValueFrom(prefs.getUserPreferences$());
    const request = http.expectOne(base + 'user-preferences');
    expect(request.request.method).toBe('GET');
    expect(request.request.headers.get('Content-Type')).toBe('application/json');
    request.flush([{ id: 'p' }]);
    expect(await prefsResult).toEqual([{ id: 'p' }]);
    await compare(
      'users/me',
      undefined,
      () => prefs.getUserInfo$(),
      { username: 'alice' },
      undefined,
      'application/json',
    );
  });

  it('keeps binary content separate from file metadata and snippet relations', async () => {
    const items = TestBed.inject(LogbookItemDataService);
    const blob = new Blob(['abc'], { type: 'image/png' });
    await compare(
      'images/one',
      () => items.getImage('one'),
      () => items.getImage$('one'),
      blob,
      undefined,
      null,
    );
    await compare(
      'filesnippet/files/x',
      undefined,
      () => items.getFile$('filesnippet/files/x'),
      blob,
      undefined,
      null,
    );
    await compare(
      'filesnippet/x',
      () => items.getFilesnippet('x'),
      () => items.getFilesnippet$('x'),
      { id: 'x' },
    );
    await compare(
      'basesnippets/one',
      undefined,
      () => items.getBasesnippet$('one'),
      { id: 'one' },
      { include: [{ relation: 'subsnippets' }] },
    );
    await compare(
      'basesnippets/one',
      undefined,
      () => items.getBasesnippet$('one', { tags: ['red'] }),
      { id: 'one' },
      {
        include: [
          {
            relation: 'subsnippets',
            scope: {
              include: [{ relation: 'subsnippets', scope: { where: { snippetType: 'edit' } } }],
              where: {
                deleted: { neq: true },
                snippetType: { nin: ['history', 'updated'] },
                or: [{ snippetType: 'edit' }, { and: [{ tags: { inq: ['red'] } }] }],
              },
            },
          },
        ],
      },
    );
  });

  it('counts tags, excludes deletion markers and preserves first-seen order for ties', async () => {
    const tags = TestBed.inject(TagDataService);
    await compare(
      'basesnippets/',
      undefined,
      () => tags.getTags$('A'),
      [{ tags: ['z', 'red', '_delete_old'] }, {}, { tags: ['red', 'a'] }],
      { where: { parentId: 'A', deleted: { neq: true } }, fields: { tags: true } },
      'application/json',
      [
        { name: 'red', count: 2 },
        { name: 'z', count: 1 },
        { name: 'a', count: 1 },
      ],
    );
    const filter = tags['_prepareFilters'](config, 0, 1);
    await compare('basesnippets', undefined, () => tags.getLastEntry$(config), [{ id: 'last' }], {
      ...filter,
      order: 'createdAt DESC',
      limit: 1,
    });
    expect(config.view.order).toEqual(['createdAt ASC']);
  });

  it('uses the where clause for counts and the full filter for index zero', async () => {
    const items = TestBed.inject(LogbookItemDataService);
    const filter = { ...items['_prepareFilters'](config), order: ['createdAt ASC'] };
    const count = await compare(
      'basesnippets/count',
      undefined,
      () => items.getCount$(config),
      { count: 3 },
      undefined,
      null,
    );
    expect(JSON.parse(count.params.get('where'))).toEqual({
      and: [
        { snippetType: { inq: ['paragraph', 'image'] } },
        { deleted: false },
        { tags: { inq: ['red'] } },
        { parentId: { inq: ['book'] } },
      ],
    });
    await compare(
      'basesnippets/index=one',
      undefined,
      () => items.getIndex$('one', config),
      0,
      filter,
      null,
    );
  });

  for (const Service of [LogbookDataService, LogbookItemDataService, SearchDataService]) {
    it('preserves encoded paths and scoped pages for ' + Service.name, async () => {
      const data = TestBed.inject<LogbookDataService | LogbookItemDataService | SearchDataService>(
        Service,
      );

      const request = await compare(
        'basesnippets/search=50%20%25%20A%2FB%3F',
        () =>
          firstValueFrom(data.getDataBuffer$({ index: 3, count: 7, config, search: '50 % A/B?' })),
        () => data.getDataBuffer$({ index: 3, count: 7, config, search: ' 50 % A/B? ' }),
        [{ id: 'one' }],
        data['_prepareFilters'](config, 3, 7, '50 % A/B?'),
      );
      const filter = JSON.parse(request.params.get('filter'));
      expect(filter).toMatchObject({ skip: 3, limit: 7 });
      if (Service !== LogbookDataService) {
        expect(filter.order).toEqual(['createdAt ASC']);
        expect(filter.where).toEqual({
          and: [
            { snippetType: { inq: ['paragraph', 'image'] } },
            { deleted: false },
            { tags: { inq: ['red'] } },
            { parentId: { inq: ['book'] } },
          ],
        });
      }
      if (Service === LogbookDataService) {
        expect(filter.order).toEqual(['createdAt ASC', 'id DESC']);
        expect(filter.where).toEqual({ and: [{ snippetType: 'logbook', deleted: false }] });
        expect(filter.include).toEqual([{ relation: 'subsnippets' }]);
      }
    });
  }

  it('isolates simultaneous queries from each other when search is omitted', async () => {
    const books = TestBed.inject(LogbookDataService);

    const query = { index: 0, count: 5, config };
    const search = books.getDataBuffer$({ ...query, search: 'red' }).subscribe();
    const plain = firstValueFrom(books.getDataBuffer$(query));
    const first = http.expectOne((req) => req.url === base + 'basesnippets/search=red');
    const other = http.expectOne((req) => req.url === base + 'basesnippets');
    expect(JSON.parse(first.request.params.get('filter')).include).toEqual([
      { relation: 'subsnippets' },
    ]);
    expect(JSON.parse(other.request.params.get('filter'))).not.toHaveProperty('include');
    search.unsubscribe();
    expect(first.cancelled).toBe(true);
    expect(other.cancelled).toBe(false);
    other.flush([{ id: 'plain' }]);
    expect(await plain).toEqual([{ id: 'plain' }]);
  });
});

describe('LogbookItemDataService', () => {
  let service: LogbookItemDataService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [],
      providers: [
        { provide: AppConfigService, useValue: { getConfig } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(LogbookItemDataService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should include paragraph filter', () => {
    let config = {
      general: {
        type: 'logbook',
        title: 'Logbook view',
      },
      filter: {
        targetId: 'target',
        additionalLogbooks: [],
        tags: [],
      },
      view: {
        order: ['defaultOrder ASC'],
        hideMetadata: false,
        showSnippetHeader: false,
      },
    };
    let filter = service['_prepareFilters'](config);
    expect(filter['where']).toEqual({
      and: [
        { snippetType: { inq: ['paragraph', 'image'] } },
        { deleted: false },
        { parentId: { inq: ['target'] } },
      ],
    });
  });

  it('should include paragraph targetIds and tags', () => {
    let config = {
      general: {
        type: 'logbook',
        title: 'Logbook view',
      },
      filter: {
        targetId: 'target',
        additionalLogbooks: ['target2'],
        tags: ['a', 'b'],
        excludeTags: ['c', 'd'],
      },
      view: {
        order: ['defaultOrder ASC'],
        hideMetadata: false,
        showSnippetHeader: false,
      },
    };
    let filter = service['_prepareFilters'](config);
    expect(filter['where']).toEqual({
      and: [
        { snippetType: { inq: ['paragraph', 'image'] } },
        { deleted: false },
        { tags: { inq: ['a', 'b'] } },
        { tags: { nin: ['c', 'd'] } },
        { parentId: { inq: ['target', 'target2'] } },
      ],
    });
    expect(filter['include']).toEqual([
      {
        relation: 'subsnippets',
        scope: {
          where: {
            deleted: { neq: true },
            snippetType: { nin: ['history', 'updated'] },
            or: [
              { snippetType: 'edit' },
              { and: [{ tags: { inq: ['a', 'b'] } }, { tags: { nin: ['c', 'd'] } }] },
            ],
          },
          include: [
            {
              relation: 'subsnippets',
              scope: {
                where: { snippetType: 'edit' },
              },
            },
          ],
        },
      },
    ]);
  });

  it('should include tag filter', () => {
    let config = {
      general: {
        type: 'logbook',
        title: 'Logbook view',
      },
      filter: {
        targetId: 'target',
        additionalLogbooks: [],
        tags: ['includeTag1'],
      },
      view: {
        order: ['defaultOrder ASC'],
        hideMetadata: false,
        showSnippetHeader: false,
      },
    };
    let filter = service['_prepareFilters'](config);
    expect(filter['where'].and[2]).toEqual({ tags: { inq: config.filter.tags } });
  });

  it('should include tag filter with multiple tags', () => {
    let config = {
      general: {
        type: 'logbook',
        title: 'Logbook view',
      },
      filter: {
        targetId: 'target',
        additionalLogbooks: [],
        tags: ['includeTag1', 'includeTag2'],
      },
      view: {
        order: ['defaultOrder ASC'],
        hideMetadata: false,
        showSnippetHeader: false,
      },
    };
    let filter = service['_prepareFilters'](config);
    expect(filter['where'].and[2]).toEqual({ tags: { inq: config.filter.tags } });
  });

  it('should include excludeTags filter', () => {
    let config = {
      general: {
        type: 'logbook',
        title: 'Logbook view',
      },
      filter: {
        targetId: 'target',
        additionalLogbooks: [],
        tags: ['includeTag1'],
        excludeTags: ['excludeTag1'],
      },
      view: {
        order: ['defaultOrder ASC'],
        hideMetadata: false,
        showSnippetHeader: false,
      },
    };
    let filter = service['_prepareFilters'](config);
    expect(filter['where'].and[3]).toEqual({ tags: { nin: config.filter.excludeTags } });
  });

  it('should include multiple excludeTags filter', () => {
    let config = {
      general: {
        type: 'logbook',
        title: 'Logbook view',
      },
      filter: {
        targetId: 'target',
        additionalLogbooks: [],
        tags: ['includeTag1'],
        excludeTags: ['excludeTag1', 'excludeTag2'],
      },
      view: {
        order: ['defaultOrder ASC'],
        hideMetadata: false,
        showSnippetHeader: false,
      },
    };
    let filter = service['_prepareFilters'](config);
    expect(filter['where'].and[2]).toEqual({ tags: { inq: config.filter.tags } });
    expect(filter['where'].and[3]).toEqual({ tags: { nin: config.filter.excludeTags } });
  });

  [
    {
      input: undefined,
      expected: {
        scope: {
          where: { deleted: { neq: true }, snippetType: { nin: ['history', 'updated'] } },
          include: [{ relation: 'subsnippets', scope: { where: { snippetType: 'edit' } } }],
        },
      },
    },
    {
      input: { tags: ['a', 'b'], excludeTags: ['c', 'd'] },
      expected: {
        scope: {
          include: [{ relation: 'subsnippets', scope: { where: { snippetType: 'edit' } } }],
          where: {
            deleted: { neq: true },
            snippetType: { nin: ['history', 'updated'] },
            or: [
              { snippetType: 'edit' },
              { and: [{ tags: { inq: ['a', 'b'] } }, { tags: { nin: ['c', 'd'] } }] },
            ],
          },
        },
      },
    },
    {
      input: { tags: ['a', 'b'] },
      expected: {
        scope: {
          include: [{ relation: 'subsnippets', scope: { where: { snippetType: 'edit' } } }],
          where: {
            deleted: { neq: true },
            snippetType: { nin: ['history', 'updated'] },
            or: [{ snippetType: 'edit' }, { and: [{ tags: { inq: ['a', 'b'] } }] }],
          },
        },
      },
    },
    {
      input: { excludeTags: ['c', 'd'] },
      expected: {
        scope: {
          include: [{ relation: 'subsnippets', scope: { where: { snippetType: 'edit' } } }],
          where: {
            deleted: { neq: true },
            snippetType: { nin: ['history', 'updated'] },
            or: [{ snippetType: 'edit' }, { and: [{ tags: { nin: ['c', 'd'] } }] }],
          },
        },
      },
    },
  ].forEach((t, i) => {
    it(`should addIncludeScope ${i}`, () => {
      expect(service['addIncludeScope'](t.input)).toEqual(t.expected);
    });
  });
});

describe('LogbookDataService', () => {
  let service: LogbookDataService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [],
      providers: [
        { provide: AppConfigService, useValue: { getConfig } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(LogbookDataService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should test _prepareFilters', () => {
    const filters = service['_prepareFilters']({ general: {}, filter: {}, view: {} }, 10, 20);
    expect(filters).toEqual({
      order: ['defaultOrder DESC', 'id DESC'],
      where: { and: [{ snippetType: 'logbook', deleted: false }] },
      limit: 20,
      skip: 10,
    });
  });

  it('should keep a search with special characters in one piece', () => {
    const getSnippetSpy = vi.spyOn<any, any>(service, 'getSnippets').mockReturnValue(of([]));
    service
      .getDataBuffer$({
        index: 0,
        count: 20,
        config: { general: {}, filter: {}, view: {} },
        search: '50 % A/B?',
      })
      .subscribe();
    expect(getSnippetSpy.mock.lastCall[0]).toEqual('basesnippets/search=50%20%25%20A%2FB%3F');
  });

  it('should POST importELN as multipart with the location-id param', () => {
    const httpTestingController = TestBed.inject(HttpTestingController);
    const file = new File(['x'], 'archive.eln');

    service.importELN(file, 'loc1');

    const req = httpTestingController.expectOne(
      (r) => r.url === 'http://[::1]:3000/logbooks/import/eln',
    );
    expect(req.request.method).toEqual('POST');
    expect(req.request.params.get('location-id')).toEqual('loc1');
    expect(req.request.body instanceof FormData).toBe(true);
    expect((req.request.body as FormData).get('file')).toBe(file);
    req.flush({ id: 'lb1' });
    httpTestingController.verify();
  });
});

describe('SearchDataService', () => {
  let service: SearchDataService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [],
      providers: [
        { provide: AppConfigService, useValue: { getConfig } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(SearchDataService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should be created', () => {
    const config = {
      general: {
        type: 'logbook',
        title: 'Logbook view',
      },
      filter: {
        targetId: 'target',
        additionalLogbooks: ['target2'],
        tags: ['a', 'b'],
        excludeTags: ['c', 'd'],
      },
      view: {
        order: ['defaultOrder ASC'],
        hideMetadata: false,
        showSnippetHeader: false,
      },
    };
    const filter = service['_prepareFilters'](config);
    expect(filter['where']).toEqual({
      and: [
        { snippetType: { inq: ['paragraph', 'image'] } },
        { deleted: false },
        { tags: { inq: ['a', 'b'] } },
        { tags: { nin: ['c', 'd'] } },
        { parentId: { inq: ['target', 'target2'] } },
      ],
    });

    expect(filter['include']).toEqual([
      {
        relation: 'subsnippets',
      },
    ]);
  });

  it('should test addIncludeScope', () => {
    expect(service['addIncludeScope']()).toEqual({});
  });

  [
    ['#search', '%23search'],
    ['@search', '%40search'],
    ['search', 'search'],
  ].forEach((t) => {
    it(`should test getDataBuffer ${t[0]}`, () => {
      const getSnippetSpy = vi.spyOn<any, any>(service, 'getSnippets').mockReturnValue(of([]));
      vi.spyOn<any, any>(service, '_prepareParams').mockReturnValue(undefined);
      service
        .getDataBuffer$({ index: 0, count: 0, config: {} as WidgetItemConfig, search: t[0] })
        .subscribe();
      expect(vi.mocked(getSnippetSpy).mock.lastCall[0]).toEqual(`basesnippets/search=${t[1]}`);
    });
  });
});

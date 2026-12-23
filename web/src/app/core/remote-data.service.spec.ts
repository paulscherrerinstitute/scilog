import { HttpEventType } from '@angular/common/http';
import { tagClauses } from './tag-filter';
import { deferred } from 'src/testing/deferred';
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
  QuoteSaveError,
  RemoteDataService,
  SearchDataService,
  SnippetViewerDataService,
  TagDataService,
  TaskDataService,
  UserPreferencesDataService,
  WidgetPreferencesDataService,
  ViewDataService,
} from './remote-data.service';
import { firstValueFrom, lastValueFrom, Observable, of, TimeoutError } from 'rxjs';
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

  it('combines include and exclude tag clauses', () => {
    expect(
      tagClauses({
        tagConditions: [
          { mode: 'any' as const, tags: ['a', 'b'] },
          { mode: 'none' as const, tags: ['c', 'd'] },
        ],
      }),
    ).toEqual([{ tags: { inq: ['a', 'b'] } }, { tags: { nin: ['c', 'd'] } }]);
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

  it('sends only edited fields and explicit completion confirmation', async () => {
    const tasks = TestBed.inject(TaskDataService);
    const saved = tasks.patchTask({ content: 'New' }, 'task');
    const patch = http.expectOne({ method: 'PATCH', url: base + 'tasks/task' });
    expect(JSON.parse(patch.request.body)).toEqual({ content: 'New' });
    patch.flush(null, { status: 204, statusText: 'No Content' });
    await saved;

    const completion = tasks.setCompletion('task', true, true);
    const request = http.expectOne({ method: 'PATCH', url: base + 'tasks/task/completion' });
    expect(JSON.parse(request.request.body)).toEqual({ isDone: true, confirmed: true });
    request.flush('conflict', { status: 409, statusText: 'Conflict' });
    await expect(completion).rejects.toMatchObject({ status: 409 });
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
    filter: { targetId: 'book', tagConditions: [{ mode: 'any' as const, tags: ['red'] }] },
    view: { order: ['createdAt ASC'] },
  };

  async function expectGet(
    path: string,
    source: Observable<unknown>,
    body: object | number,
    filter?: object,
    contentType: string | null = 'application/json; charset=utf-8',
    result: unknown = body,
  ): Promise<HttpRequest<unknown>> {
    http.expectNone(() => true);
    const response = firstValueFrom(source);
    const read = http.expectOne((req) => req.url === base + path);
    const { request } = read;
    expect(request.method).toBe('GET');
    expect(request.headers.get('Content-Type')).toBe(contentType);
    expect(request.responseType).toBe(body instanceof Blob ? 'blob' : 'json');
    expect(request.params.keys()).toEqual(
      filter ? ['filter'] : path === 'basesnippets/count' ? ['where'] : [],
    );
    if (filter) expect(JSON.parse(request.params.get('filter'))).toEqual(filter);
    read.flush(body);
    if (body instanceof Blob) expect(await response).toBe(body);
    else expect(await response).toEqual(result);
    return request;
  }

  it('preserves metadata paths and root location ordering', async () => {
    const books = TestBed.inject(LogbookDataService);
    const data = [{ id: 'A' }, { id: 'B' }];
    await expectGet('logbooks/A', books.getLogbookInfo$('A'), data[0]);
    await expectGet('logbooks', books.getAvailableLogbooks$(), data);
    await expectGet('basesnippets', books.getLocations$(), data, {
      where: { snippetType: 'location', location: 'root' },
      order: ['defaultOrder ASC'],
      include: [{ relation: 'subsnippets' }],
    });
  });

  it('keeps task, widget and pinned-snippet filters distinct', async () => {
    const tasks = TestBed.inject(TaskDataService);
    const widgets = TestBed.inject(WidgetPreferencesDataService);
    const viewer = TestBed.inject(SnippetViewerDataService);
    const rows = [{ id: 'one' }];
    await expectGet(
      'tasks',
      tasks.getTasks$(['A']),
      rows,
      {
        where: { parentId: { inq: ['A'] }, deleted: { neq: true } },
        order: ['defaultOrder ASC', 'id ASC'],
      },
      'application/json',
    );
    await expectGet('basesnippets', widgets.getSnippetsForLogbook$('A'), rows, {
      where: { parentId: 'A' },
    });
    await expectGet('basesnippets', viewer.getSnippetViewerData$('one'), rows, {
      where: { id: 'one' },
    });
  });

  it('retains the observable preferences contract and the profile endpoint', async () => {
    const prefs = TestBed.inject(UserPreferencesDataService);
    await expectGet(
      'user-preferences',
      prefs.getUserPreferences$(),
      [{ id: 'p' }],
      undefined,
      'application/json',
    );
    await expectGet(
      'users/me',
      prefs.getUserInfo$(),
      { username: 'alice' },
      undefined,
      'application/json',
    );
  });

  it('keeps binary content separate from file metadata and snippet relations', async () => {
    const items = TestBed.inject(LogbookItemDataService);
    const blob = new Blob(['abc'], { type: 'image/png' });
    await expectGet('images/one', items.getImage$('one'), blob, undefined, null);
    await expectGet(
      'filesnippet/files/x',
      items.getFile$('filesnippet/files/x'),
      blob,
      undefined,
      null,
    );
    await expectGet('filesnippet/x', items.getFilesnippet$('x'), { id: 'x' });
    await expectGet(
      'basesnippets/one',
      items.getBasesnippet$('one'),
      { id: 'one' },
      { include: [{ relation: 'subsnippets' }] },
    );
    await expectGet(
      'basesnippets/one',
      items.getBasesnippet$('one', { tagConditions: [{ mode: 'any' as const, tags: ['red'] }] }),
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
    await expectGet(
      'basesnippets/',
      tags.getTags$('A'),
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
    await expectGet('basesnippets', tags.getLastEntry$(config), [{ id: 'last' }], {
      ...filter,
      order: 'createdAt DESC',
      limit: 1,
    });
    expect(config.view.order).toEqual(['createdAt ASC']);
  });

  it('uses the where clause for counts and the full filter for index zero', async () => {
    const items = TestBed.inject(LogbookItemDataService);
    const filter = { ...items['_prepareFilters'](config), order: ['createdAt ASC'] };
    const count = await expectGet(
      'basesnippets/count',
      items.getCount$(config),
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
    await expectGet('basesnippets/index=one', items.getIndex$('one', config), 0, filter, null);
  });

  for (const Service of [LogbookDataService, LogbookItemDataService, SearchDataService]) {
    it('preserves encoded paths and scoped pages for ' + Service.name, async () => {
      const data = TestBed.inject<LogbookDataService | LogbookItemDataService | SearchDataService>(
        Service,
      );

      const request = await expectGet(
        'basesnippets/search=50%20%25%20A%2FB%3F',
        data.getDataBuffer$({ index: 3, count: 7, config, search: ' 50 % A/B? ' }),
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

  it('starts a keepalive request immediately for lock release only', async () => {
    const http = TestBed.inject(HttpTestingController);
    const request = () => http.expectOne({ method: 'POST', url: 'http://[::1]:3000/basesnippets' });
    const lock = { snippetType: 'edit', parentId: 'entry' };
    const heartbeat = service.uploadParagraph(lock);
    const acquire = await vi.waitFor(request);
    expect(acquire.request.keepalive).toBeFalsy();
    acquire.flush({ id: 'heartbeat' });
    expect(await heartbeat).toEqual({ markerId: 'heartbeat' });

    const release = service.uploadParagraph({ ...lock, toDelete: true });
    const removal = request();
    expect(removal.request.keepalive).toBe(true);
    expect(JSON.parse(removal.request.body)).toEqual({ ...lock, toDelete: true });
    removal.flush({ id: 'release', toDelete: true });
    await expect(release).resolves.toBeUndefined();
    http.verify();
  });

  it('rejects a heartbeat without a server marker ID', async () => {
    const http = TestBed.inject(HttpTestingController);
    const heartbeat = service.uploadParagraph({ snippetType: 'edit', parentId: 'entry' });
    const request = await vi.waitFor(() =>
      http.expectOne({ method: 'POST', url: 'http://[::1]:3000/basesnippets' }),
    );
    request.flush({});
    await expect(heartbeat).rejects.toThrow('Missing edit marker ID');
  });

  it('applies upload dimensions to matching images without changing the display width or draft', async () => {
    const draft = {
      textcontent:
        '<img title="second"><figure style="width: 35%;"><img title="first" width="2" height="3" style="aspect-ratio:2/3"></figure><img title="old">',
      files: ['first', 'second', 'old'].map((fileHash) => ({
        fileHash,
        file: new File(['abc'], 'photo.png'),
        fileExtension: 'image/png',
      })),
    };
    vi.spyOn<LogbookItemDataService, any>(service, 'postFilesnippet')
      .mockResolvedValueOnce({ id: 'a', imageDimensions: { width: 1920, height: 1080 } })
      .mockResolvedValueOnce({ id: 'b', imageDimensions: { width: 600, height: 800 } })
      .mockResolvedValueOnce({ id: 'c' });
    const post = vi
      .spyOn<LogbookItemDataService, any>(service, 'postJson')
      .mockResolvedValue({ id: 'entry' });
    await service.uploadParagraph(draft);
    const payload = post.mock.calls[0][1] as { textcontent: string; files: unknown[] };
    const html = new DOMParser().parseFromString(payload.textcontent, 'text/html');
    expect(html.querySelector('figure').style.width).toBe('35%');
    const first = html.querySelector<HTMLImageElement>('img[title="first"]');
    expect(first.style.aspectRatio.replaceAll(' ', '')).toBe('1920/1080');
    expect(Array.from(html.images, (img) => [img.title, img.width, img.height])).toEqual([
      ['second', 600, 800],
      ['first', 1920, 1080],
      ['old', 0, 0],
    ]);
    expect(payload.files[0]).not.toHaveProperty('imageDimensions');
    expect(draft.textcontent).toContain('width="2"');
  });

  it('reuses a completed upload only for a retry in the same session and permission scope', async () => {
    const token = vi.spyOn(service['session'], 'token', 'get').mockReturnValue('A');
    const file = new File(['abc'], 'draft.png');
    const draft = {
      ownerGroup: 'group',
      parentId: 'book',
      files: [{ file, fileExtension: 'image/png' }],
    };
    const upload = vi
      .spyOn<LogbookItemDataService, any>(service, 'postFilesnippet')
      .mockResolvedValueOnce({ id: 'first', accessHash: 'hash' })
      .mockResolvedValue({ id: 'next' });
    const post = vi
      .spyOn<LogbookItemDataService, any>(service, 'postJson')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ id: 'entry' })
      .mockRejectedValue(new Error('offline'));
    await expect(service.uploadParagraph(draft)).rejects.toThrow('offline');
    await service.uploadParagraph(draft);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[1][1]).toMatchObject({
      files: [{ fileExtension: 'image/png', fileId: 'first', accessHash: 'hash' }],
    });
    expect(draft.files[0].file).toBe(file);
    await expect(service.uploadParagraph(draft)).rejects.toThrow('offline');
    expect(upload).toHaveBeenCalledTimes(2);
    await expect(service.uploadParagraph({ ...draft, isPrivate: true })).rejects.toThrow('offline');
    expect(upload).toHaveBeenCalledTimes(3);
    token.mockReturnValue('B');
    await expect(service.uploadParagraph({ ...draft, isPrivate: true })).rejects.toThrow('offline');
    expect(upload).toHaveBeenCalledTimes(4);
  });

  it('rechecks the edit lock after attachment upload and before patching', async () => {
    const slow = deferred<{ id: string }>();
    const draft = {
      files: [{ file: new File(['image'], 'image.png'), fileExtension: 'image/png' }],
    };
    const upload = vi
      .spyOn<LogbookItemDataService, any>(service, 'postFilesnippet')
      .mockReturnValue(slow.promise);
    const patch = vi
      .spyOn<LogbookItemDataService, any>(service, 'patchJson')
      .mockResolvedValue(undefined);
    let current = true;
    const pending = service.uploadParagraph(draft, 'entry', () => current);
    expect(upload).toHaveBeenCalledTimes(1);
    current = false;
    slow.resolve({ id: 'image' });
    await expect(pending).rejects.toThrow('edit lock has expired');
    expect(patch).not.toHaveBeenCalled();
    await service.uploadParagraph(draft, 'entry', () => true);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it('shares a pending sibling upload when retrying a failed file', async () => {
    const slow = deferred<{ id: string }>();
    const draft = {
      files: ['first', 'second'].map((name) => ({
        file: new File([name], name),
        fileExtension: 'image/png',
      })),
    };
    const upload = vi
      .spyOn<LogbookItemDataService, any>(service, 'postFilesnippet')
      .mockRejectedValueOnce(new Error('offline'))
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue({ id: 'retried' });
    const post = vi
      .spyOn<LogbookItemDataService, any>(service, 'postJson')
      .mockResolvedValue({ id: 'entry' });
    await expect(service.uploadParagraph(draft)).rejects.toThrow('offline');
    const retry = service.uploadParagraph(draft);
    expect(upload).toHaveBeenCalledTimes(3);
    expect(post).not.toHaveBeenCalled();
    slow.resolve({ id: 'slow' });
    await retry;
    expect(post.mock.calls[0][1]).toMatchObject({
      files: [{ fileId: 'retried' }, { fileId: 'slow' }],
    });
  });

  it('cancels a stalled sibling shared across attempts and retries only its original file', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const http = TestBed.inject(HttpTestingController);
      const url = 'http://[::1]:3000/filesnippet/files';
      const draft = {
        files: ['first', 'second'].map((name) => ({
          file: new File([name], name),
          fileExtension: 'image/png',
        })),
      };
      const first = service.uploadParagraph(draft, 'entry');
      const [failed, stalled] = http.match(url);
      failed.flush('offline', { status: 503, statusText: 'Unavailable' });
      await expect(first).rejects.toMatchObject({ status: 503 });
      vi.advanceTimersByTime(60_000);
      const failure = expect(service.uploadParagraph(draft, 'entry')).rejects.toBeInstanceOf(
        TimeoutError,
      );
      http.expectOne(url).flush({ id: 'first' });
      expect(stalled.request.reportProgress).toBe(true);
      stalled.event({ type: HttpEventType.UploadProgress, loaded: 1, total: 4 });
      vi.advanceTimersByTime(119_999);
      expect(stalled.cancelled).toBe(false);
      vi.advanceTimersByTime(1);
      await failure;
      expect(stalled.cancelled).toBe(true);
      http.verify();

      const retry = service.uploadParagraph(draft, 'entry');
      const replacement = http.expectOne(url);
      expect(replacement.request.body.get('file')).toBe(draft.files[1].file);
      replacement.flush({ id: 'second' });
      await vi.advanceTimersByTimeAsync(0);
      const patch = http.expectOne({
        method: 'PATCH',
        url: 'http://[::1]:3000/basesnippets/entry',
      });
      expect(JSON.parse(patch.request.body).files).toMatchObject([
        { fileId: 'first' },
        { fileId: 'second' },
      ]);
      vi.advanceTimersByTime(120_000);
      expect(patch.cancelled).toBe(false);
      patch.flush(null);
      await retry;
      http.verify();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the source file on upload failure and never posts an incomplete entry', async () => {
    const file = new File(['abc'], 'draft.png');
    const draft = { files: [{ file, fileExtension: 'image/png' }] };
    const failure = new Error('offline');
    vi.spyOn<LogbookItemDataService, any>(service, 'postFilesnippet').mockRejectedValue(failure);
    const post = vi.spyOn<LogbookItemDataService, any>(service, 'postJson');
    await expect(service.uploadParagraph(draft)).rejects.toBe(failure);
    expect(post).not.toHaveBeenCalled();
    expect(draft.files[0].file).toBe(file);
  });

  it('does not retry a quote under a different account', async () => {
    const session = vi.spyOn(service['session'], 'token', 'get').mockReturnValue('first');
    const post = vi
      .spyOn<LogbookItemDataService, any>(service, 'postJson')
      .mockResolvedValueOnce({ id: 'saved' })
      .mockRejectedValueOnce(new Error('offline'));
    const failure = await service
      .uploadParagraph({ textcontent: 'reply', subsnippets: [{ snippetType: 'paragraph' }] })
      .catch((error) => error);
    session.mockReturnValue('second');
    await expect(failure.retry()).rejects.toThrow('session has ended');
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('retries only the serialized quote after its parent has been saved', async () => {
    const http = TestBed.inject(HttpTestingController);
    const request = () => http.expectOne({ method: 'POST', url: 'http://[::1]:3000/basesnippets' });
    const draft = {
      textcontent: 'reply',
      subsnippets: [{ snippetType: 'paragraph', textcontent: 'quoted' }],
    };
    const saving = service.uploadParagraph(draft).catch((error) => error);
    const parent = await vi.waitFor(request);
    expect(JSON.parse(parent.request.body)).toEqual({ textcontent: 'reply' });
    parent.flush({ id: 'created' });
    const quote = await vi.waitFor(request);
    expect(JSON.parse(quote.request.body)).toEqual({
      snippetType: 'paragraph',
      textcontent: 'quoted',
      parentId: 'created',
      linkType: 'quote',
    });
    quote.flush('offline', { status: 503, statusText: 'Unavailable' });
    const failure = await saving;
    expect(failure).toBeInstanceOf(QuoteSaveError);
    expect(draft.subsnippets).toEqual([{ snippetType: 'paragraph', textcontent: 'quoted' }]);
    draft.subsnippets[0].textcontent = 'new draft';
    const pending = failure.retry();
    const retry = request();
    expect(retry.request.body).toBe(quote.request.body);
    retry.flush({ id: 'quote' });
    await pending;
    http.verify();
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
        tagConditions: [],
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
        tagConditions: [
          { mode: 'any' as const, tags: ['a', 'b'] },
          { mode: 'none' as const, tags: ['c', 'd'] },
        ],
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
        tagConditions: [{ mode: 'any' as const, tags: ['includeTag1'] }],
      },
      view: {
        order: ['defaultOrder ASC'],
        hideMetadata: false,
        showSnippetHeader: false,
      },
    };
    let filter = service['_prepareFilters'](config);
    expect(filter['where'].and[2]).toEqual({ tags: { inq: config.filter.tagConditions[0].tags } });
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
        tagConditions: [{ mode: 'any' as const, tags: ['includeTag1', 'includeTag2'] }],
      },
      view: {
        order: ['defaultOrder ASC'],
        hideMetadata: false,
        showSnippetHeader: false,
      },
    };
    let filter = service['_prepareFilters'](config);
    expect(filter['where'].and[2]).toEqual({ tags: { inq: config.filter.tagConditions[0].tags } });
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
        tagConditions: [
          { mode: 'any' as const, tags: ['includeTag1'] },
          { mode: 'none' as const, tags: ['excludeTag1'] },
        ],
      },
      view: {
        order: ['defaultOrder ASC'],
        hideMetadata: false,
        showSnippetHeader: false,
      },
    };
    let filter = service['_prepareFilters'](config);
    expect(filter['where'].and[3]).toEqual({ tags: { nin: config.filter.tagConditions[1].tags } });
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
        tagConditions: [
          { mode: 'any' as const, tags: ['includeTag1'] },
          { mode: 'none' as const, tags: ['excludeTag1', 'excludeTag2'] },
        ],
      },
      view: {
        order: ['defaultOrder ASC'],
        hideMetadata: false,
        showSnippetHeader: false,
      },
    };
    let filter = service['_prepareFilters'](config);
    expect(filter['where'].and[2]).toEqual({ tags: { inq: config.filter.tagConditions[0].tags } });
    expect(filter['where'].and[3]).toEqual({ tags: { nin: config.filter.tagConditions[1].tags } });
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
      input: {
        tagConditions: [
          { mode: 'any' as const, tags: ['a', 'b'] },
          { mode: 'none' as const, tags: ['c', 'd'] },
        ],
      },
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
      input: { tagConditions: [{ mode: 'any' as const, tags: ['a', 'b'] }] },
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
      input: { tagConditions: [{ mode: 'none' as const, tags: ['c', 'd'] }] },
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
        tagConditions: [
          { mode: 'any' as const, tags: ['a', 'b'] },
          { mode: 'none' as const, tags: ['c', 'd'] },
        ],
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

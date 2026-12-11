import { TestBed } from '@angular/core/testing';

import { RemoteDataService } from '@shared/remote-data.service';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { AppConfigService } from '../app-config.service';
import {
  LogbookDataService,
  LogbookItemDataService,
  QuoteNotSavedError,
  SearchDataService,
} from './remote-data.service';
import { of } from 'rxjs';
import { WidgetItemConfig } from './model/config';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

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

  it('says which reply was saved when its quote was not', async () => {
    const http = TestBed.inject(HttpTestingController);
    const nextPost = async () => {
      let posts: TestRequest[] = [];
      await vi.waitFor(() => {
        posts = http.match(() => true);
        expect(posts.map(({ request }) => [request.method, request.url])).toEqual([
          ['POST', expect.stringMatching(/\/basesnippets$/)],
        ]);
      });
      return { answer: posts[0], entry: JSON.parse(posts[0].request.body) };
    };
    const quoted = { textcontent: '<p>Beam is back</p>' };
    const sent = service
      .uploadParagraph({ textcontent: '<p>Agreed</p>', subsnippets: [quoted] } as any)
      .catch((error) => error);
    const reply = await nextPost();
    expect(reply.entry.textcontent).toBe('<p>Agreed</p>');
    reply.answer.flush({ id: 'reply-1' });
    const quote = await nextPost();
    expect(quote.entry).toEqual({ ...quoted, parentId: 'reply-1', linkType: 'quote' });
    quote.answer.flush('down', { status: 500, statusText: 'Server Error' });
    const error = await sent;
    expect(error).toBeInstanceOf(QuoteNotSavedError);
    expect(error.entryId).toBe('reply-1');

    const again = service.uploadQuote({ subsnippets: [quoted] } as any, 'reply-1');
    const retry = await nextPost();
    expect(retry.entry).toEqual({ ...quoted, parentId: 'reply-1', linkType: 'quote' });
    retry.answer.flush({});
    await again;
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

  it('should delete all edit snippets', () => {
    const spyDeleteSnippet = vi
      .spyOn<LogbookItemDataService, any>(service, 'deleteSnippet')
      .mockReturnValue(of([]));
    service.deleteAllInProgressEditing('1');
    expect(vi.mocked(spyDeleteSnippet).mock.lastCall).toEqual(['edits/paragraphs-to-delete', '1']);
  });

  [
    {
      input: undefined,
      expected: {
        scope: {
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
          where: { or: [{ snippetType: 'edit' }, { and: [{ tags: { inq: ['a', 'b'] } }] }] },
        },
      },
    },
    {
      input: { excludeTags: ['c', 'd'] },
      expected: {
        scope: {
          include: [{ relation: 'subsnippets', scope: { where: { snippetType: 'edit' } } }],
          where: { or: [{ snippetType: 'edit' }, { and: [{ tags: { nin: ['c', 'd'] } }] }] },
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

  it('should call getSnippet with id', () => {
    const spyGetSnippets = vi
      .spyOn<LogbookDataService, any>(service, 'getSnippets')
      .mockReturnValue(of([]));
    service.getLogbookInfo('1');
    expect(vi.mocked(spyGetSnippets).mock.lastCall[0]).toEqual('logbooks/1');
  });

  it('should call getSnippets with list of ids', () => {
    const spyGetSnippets = vi
      .spyOn<LogbookDataService, any>(service, 'getSnippets')
      .mockReturnValue(of([]));
    service.getLogbooksInfo(['1', '2', '3']);
    expect(vi.mocked(spyGetSnippets).mock.lastCall[1]['params'].toString()).toEqual(
      'filter=%7B%22where%22:%7B%22id%22:%7B%22inq%22:%5B%221%22,%222%22,%223%22%5D%7D%7D%7D',
    );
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
    service.searchString = '50 % A/B?';
    const getSnippetSpy = vi.spyOn<any, any>(service, 'getSnippets').mockReturnValue(of([]));
    service.getDataBuffer(0, 20, { general: {}, filter: {}, view: {} });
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
      service.searchString = t[0];
      const getSnippetSpy = vi.spyOn<any, any>(service, 'getSnippets').mockReturnValue({
        toPromise: () => {},
      });
      vi.spyOn<any, any>(service, '_prepareParams').mockReturnValue(undefined);
      service.getDataBuffer(0, 0, {} as WidgetItemConfig);
      expect(vi.mocked(getSnippetSpy).mock.lastCall[0]).toEqual(`basesnippets/search=${t[1]}`);
    });
  });
});

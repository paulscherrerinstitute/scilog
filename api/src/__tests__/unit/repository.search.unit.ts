import {
  DefaultCrudRepository,
  Filter,
  model,
  property,
} from '@loopback/repository';
import {securityId, SecurityBindings} from '@loopback/security';
import {
  expect,
  createRestAppClient,
  givenHttpServerConfig,
} from '@loopback/testlab';
import {RestApplication} from '@loopback/rest';
import {BasesnippetController} from '../../controllers/basesnippet.controller';
import {
  createSearchRegExp,
  SearchOptions,
} from '../../mixins/basesnippet.repository-mixin';
import {createSandbox, SinonSandbox, SinonStub} from 'sinon';
import {MongoDataSource} from '../../datasources';
import {Basesnippet} from '../../models';
import {BasesnippetRepository} from '../../repositories';

@model({settings: {strict: false}})
class SearchEntry extends Basesnippet {
  name?: string;
  linkType?: string;
  @property({type: 'string', id: true, generated: false})
  id: string;
}

describe('Repository search results', () => {
  let datasource: MongoDataSource;
  let repository: BasesnippetRepository;
  let storage: DefaultCrudRepository<SearchEntry, string>;
  let sandbox: SinonSandbox;
  let app: RestApplication | undefined;
  const user = {[securityId]: 'admin', roles: ['admin']};

  beforeEach(async () => {
    sandbox = createSandbox();
    datasource = new MongoDataSource({name: 'mongo', connector: 'memory'});
    repository = new BasesnippetRepository(datasource);
    storage = new DefaultCrudRepository(SearchEntry, datasource);
    await storage.create({id: 'book', snippetType: 'logbook'});
    const entries = [
      {
        id: 'literal',
        name: 'Scan.42 A/B? [',
        description: 'Beam alignment complete',
        tags: ['alignment'],
        readACL: ['alice'],
        parentId: 'book',
        defaultOrder: 1,
      },
      {
        id: 'lowercase',
        description: 'scan.42 A/B?',
        tags: ['alignment'],
        readACL: ['alice'],
        parentId: 'book',
        defaultOrder: 2,
      },
      {
        id: 'regex',
        htmlTextcontent: 'ScanX42 A/ Si110',
        tags: ['other'],
        readACL: ['bob'],
        parentId: 'book',
        defaultOrder: 3,
      },
      {
        id: 'other-book',
        name: 'Scan.42',
        tags: ['alignment'],
        readACL: ['alice'],
        parentId: 'other-book',
        defaultOrder: 4,
      },
    ];
    await storage.createAll(
      entries.map(entry => ({...entry, snippetType: 'paragraph'})),
    );
    // Keep real query evaluation; bypass unrelated permission/inclusion infrastructure.
    sandbox
      .stub(repository, 'find')
      .callsFake((...args: unknown[]) =>
        storage.find({...(args[0] as Filter<Basesnippet>), include: undefined}),
      );
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    sandbox.restore();
    await datasource.disconnect();
  });

  async function search(text: string, regex = false, caseSensitive = false) {
    const result: Basesnippet[] = await repository.findWithSearch(
      text,
      user,
      {where: {parentId: 'book'}},
      {regex, caseSensitive},
    );
    return result.map(snippet => snippet.id);
  }

  async function requestSearch(text: string, options: SearchOptions = {}) {
    if (!app) {
      app = new RestApplication({rest: givenHttpServerConfig()});
      // Exercise real routing and repository search; authentication is outside this fixture.
      app.bind(SecurityBindings.USER).to(user);
      app.bind('repositories.BasesnippetRepository').to(repository);
      app.controller(BasesnippetController);
      await app.start();
    }
    return createRestAppClient(app)
      .get(`/basesnippets/search=${encodeURIComponent(text)}`)
      .query({
        ...(options.fuzzy
          ? {logbookId: 'book'}
          : {filter: JSON.stringify({where: {parentId: 'book'}})}),
        ...options,
      });
  }

  it('limits fuzzy searches to one logbook and keeps selectors exact', async () => {
    const result = await repository.findWithSearch(
      'Scna #alignment @alice',
      user,
      {
        where: {and: [{parentId: {inq: ['book']}}]},
        include: [{relation: 'subsnippets'}],
      },
      {fuzzy: true, logbookId: 'book'},
    );
    expect(result.map((row: Basesnippet) => row.id)).to.eql([
      'literal',
      'lowercase',
    ]);
    const options = (repository.find as SinonStub).secondCall.args[1];
    expect(options.maxTimeMS).to.be.within(1, 1000);
    expect(options.hint).to.eql({parentId: 1});
    const response = await requestSearch('Scna #alignmant', {fuzzy: true});
    expect(response.status).to.equal(200);
    expect(response.body).to.eql([]);
    const hits = await requestSearch('Scna', {fuzzy: true});
    expect(hits.body.map((row: Basesnippet) => row.id)).to.eql([
      'literal',
      'lowercase',
      'regex',
    ]);
  });

  it('prevents filters from reaching another logbook', async () => {
    const result = await repository.findWithSearch(
      'Scan',
      user,
      {where: {parentId: 'other-book'}},
      {fuzzy: true, logbookId: 'book'},
    );
    expect(result).to.eql([]);
  });

  it('returns each matching thread once and paginates in parent order', async () => {
    const common = {
      snippetType: 'paragraph',
      htmlTextcontent: 'Detector ready',
      tags: ['sensor'],
    };
    await storage.createAll([
      {...common, id: 'comment', parentId: 'literal', linkType: 'comment'},
      {...common, id: 'second', parentId: 'literal', linkType: 'comment'},
      {...common, id: 'legacy', parentId: 'lowercase'},
      {...common, id: 'quote', parentId: 'regex', linkType: 'quote'},
      {
        ...common,
        id: 'reply',
        parentId: 'book',
        linkType: 'quote',
        defaultOrder: 4,
      },
      {...common, id: 'foreign', parentId: 'other-book', linkType: 'comment'},
    ]);
    const filter = {where: {parentId: 'book'}, order: ['defaultOrder ASC']};
    const run = async (query: string, page: Filter<Basesnippet> = {}) => {
      const rows: Basesnippet[] = await repository.findWithSearch(
        query,
        user,
        {...filter, ...page},
        {fuzzy: true, logbookId: 'book'},
      );
      return rows.map(row => row.id);
    };
    expect(await run('detecotr raedy #sensor')).to.eql([
      'literal',
      'lowercase',
      'regex',
      'reply',
    ]);
    expect(await run('detecotr', {skip: 1, limit: 2})).to.eql([
      'lowercase',
      'regex',
    ]);
    expect(
      await run('detecotr', {
        where: {parentId: 'book', id: 'regex'},
      }),
    ).to.eql(['regex']);
    expect(
      await run('detecotr', {
        include: [
          {relation: 'subsnippets', scope: {where: {linkType: 'comment'}}},
        ],
      }),
    ).to.eql(['literal', 'reply']);
    expect(await run('detecotr #alignment')).to.eql([]);
    expect(await run('beam detector')).to.eql([]);
  });

  it('ignores deleted comments, edit records, and entries in a nested logbook', async () => {
    const common = {
      parentId: 'literal',
      htmlTextcontent: 'Detector',
      snippetType: 'paragraph',
    };
    await storage.createAll([
      {...common, id: 'removed', deleted: true},
      {...common, id: 'edit', snippetType: 'edit'},
      {...common, id: 'history', snippetType: 'history'},
      {id: 'nested', parentId: 'book', snippetType: 'logbook'},
      {...common, id: 'foreign', parentId: 'nested'},
    ]);
    const result = await requestSearch('detecotr', {fuzzy: true});
    expect(result.status).to.equal(200);
    expect(result.body).to.eql([]);
  });

  it('continues to the next batch when the first has no matches', async () => {
    await storage.createAll(
      Array.from({length: 1025}, (_, i) => ({
        id: 'row' + i,
        parentId: 'book',
        snippetType: 'paragraph',
        defaultOrder: 10 + i,
        name: i === 1024 ? 'monochromator' : 'other',
      })),
    );
    const rows: Basesnippet[] = await repository.findWithSearch(
      'monochromator',
      user,
      {order: ['defaultOrder ASC'], limit: 1},
      {fuzzy: true, logbookId: 'book'},
    );
    expect(rows.map(row => row.id)).to.eql(['row1024']);
  });

  it('allows digit edits only when fuzzy search is enabled', async () => {
    expect((await requestSearch('Si111')).body).to.eql([]);
    expect((await requestSearch('Si111', {fuzzy: false})).body).to.eql([]);
    const response = await requestSearch('Si111', {fuzzy: true});
    expect(response.status).to.equal(200);
    expect(response.body.map((row: Basesnippet) => row.id)).to.eql(['regex']);
    expect((await requestSearch('Si122', {fuzzy: true})).body[0].id).to.equal(
      'regex',
    );
  });

  it('requires every fuzzy word in the same entry, in any order and across fields', async () => {
    for (const text of [
      'beem alignmnt',
      'alignmnt   beem',
      'alignmnt scna #alignment @alice',
      'Scna Scna beem',
    ]) {
      const response = await requestSearch(text, {fuzzy: true});
      expect(response.status).to.equal(200);
      expect(response.body.map((row: Basesnippet) => row.id)).to.eql([
        'literal',
      ]);
    }
    for (const text of [
      'beam detector',
      'beam Si111',
      'beam alignmnt #alignmnt',
      'beam alignmnt @bob',
      'beam soon',
    ]) {
      const response = await requestSearch(text, {fuzzy: true});
      expect(response.status).to.equal(200);
      expect(response.body).to.eql([]);
    }
    expect((await requestSearch('alignment beam')).body).to.eql([]);
    const sensitive = await requestSearch('BEAM alignment', {
      fuzzy: true,
      caseSensitive: true,
    });
    expect(sensitive.status).to.equal(200);
    expect(sensitive.body).to.eql([]);
  });

  it('accepts short, long and Unicode search terms', async () => {
    await storage.create({
      id: 'unicode',
      parentId: 'book',
      snippetType: 'paragraph',
      name: 'XAS Zürich abcdefghijklmnopqrstuvwxyz',
    });
    const response = await requestSearch(
      'Zürich XAS abcdefghijklmnopqrstuvwxyz',
      {fuzzy: true},
    );
    expect(response.body.map((row: Basesnippet) => row.id)).to.eql(['unicode']);
  });

  it('requires a logbook and rejects incompatible modes', async () => {
    expect(
      (await requestSearch('scan', {fuzzy: true, regex: true})).status,
    ).to.equal(400);
    await expect(
      repository.findWithSearch(
        'scan',
        user,
        {where: {parentId: 'book'}},
        {fuzzy: true},
      ),
    ).to.be.rejectedWith('Fuzzy search requires a logbookId.');
    for (const logbookId of ['literal', 'missing']) {
      expect(
        (await requestSearch('scan', {fuzzy: true, logbookId})).status,
      ).to.equal(404);
    }
  });

  it('decodes special characters and returns literal matches over HTTP', async () => {
    const response = await requestSearch('A/B?');
    expect(response.status).to.equal(200);
    expect(response.body.map((snippet: Basesnippet) => snippet.id)).to.eql([
      'literal',
      'lowercase',
    ]);
  });

  it('passes independent search options from HTTP to query evaluation', async () => {
    for (const [options, expected] of [
      [{regex: false, caseSensitive: false}, ['literal', 'lowercase']],
      [{regex: false, caseSensitive: true}, ['literal']],
      [{regex: true, caseSensitive: false}, ['literal', 'lowercase', 'regex']],
      [{regex: true, caseSensitive: true}, ['literal', 'regex']],
    ] as [SearchOptions, string[]][]) {
      const response = await requestSearch('Scan.42', options);
      expect(response.status).to.equal(200);
      expect(response.body.map((snippet: Basesnippet) => snippet.id)).to.eql(
        expected,
      );
    }
  });

  it('returns HTTP 400 only when an invalid pattern is explicitly a regex', async () => {
    expect((await requestSearch('[')).status).to.equal(200);
    const response = await requestSearch('[', {regex: true});
    expect(response.status).to.equal(400);
    expect(response.body.error.message).to.equal(
      'Invalid search regular expression.',
    );
  });

  it('returns literal occurrences and preserves the logbook filter by default', async () => {
    expect(await search('Scan.42')).to.eql(['literal', 'lowercase']);
    expect(await search('A/B?')).to.eql(['literal', 'lowercase']);
    expect(await search('[')).to.eql(['literal']);
  });

  it('supports case-sensitive literal searches', async () => {
    expect(await search('Scan.42', false, true)).to.eql(['literal']);
  });

  it('supports case-insensitive regex searches', async () => {
    expect(await search('scan.42', true)).to.eql([
      'literal',
      'lowercase',
      'regex',
    ]);
  });

  it('supports case-sensitive regex searches', async () => {
    expect(await search('Scan.42', true, true)).to.eql(['literal', 'regex']);
  });

  it('retains exact tag and access-list selectors alongside text', async () => {
    expect(await search('#alignment @alice scan.42', true)).to.eql([
      'literal',
      'lowercase',
    ]);
    expect(await search('-#alignment -@alice scan.42', true)).to.eql(['regex']);
    expect(await search('#align.*', true)).to.eql([]);
    expect(await search('@ali.*', true)).to.eql([]);
  });

  it('rejects invalid regex before querying the database', async () => {
    await expect(search('[', true)).to.be.rejectedWith(
      'Invalid search regular expression.',
    );
    expect((repository.find as SinonStub).called).to.be.false();
  });
});

describe('Search text matching', () => {
  for (const text of [
    'A/B?',
    '50 %',
    'sample.txt',
    '[',
    'scan(42)',
    'a+b',
    'a|b',
    '^scan$',
    'a{2}',
    'a*b',
    'a\\b',
  ]) {
    it(`matches ${JSON.stringify(text)} literally by default`, () => {
      const pattern = createSearchRegExp(text);
      expect(pattern.test(`before ${text} after`)).to.be.true();
      expect(pattern.test('unrelated text')).to.be.false();
    });
  }

  for (const regex of [false, true]) {
    for (const caseSensitive of [false, true]) {
      it(`supports regex=${regex}, caseSensitive=${caseSensitive}`, () => {
        const pattern = createSearchRegExp('Scan.42', {regex, caseSensitive});
        expect(pattern.test('before Scan.42 after')).to.be.true();
        expect(pattern.test('scan.42')).to.equal(!caseSensitive);
        expect(pattern.test('ScanX42')).to.equal(regex);
        expect(pattern.test('scanX42')).to.equal(regex && !caseSensitive);
      });
    }
  }

  it('requires the question mark and dot in literal mode', () => {
    expect(createSearchRegExp('A/B?').test('A/')).to.be.false();
    expect(createSearchRegExp('sample.txt').test('sampleXtxt')).to.be.false();
  });

  it('accepts regex anchors and alternation without extra wrapping', () => {
    const pattern = createSearchRegExp('^scan$|^alignment$', {regex: true});
    expect(pattern.test('scan')).to.be.true();
    expect(pattern.test('alignment')).to.be.true();
    expect(pattern.test('before scan after')).to.be.false();
  });

  it('returns a client error for an invalid explicit regex', () => {
    expect(() => createSearchRegExp('[', {regex: true})).to.throw(
      'Invalid search regular expression.',
    );
    try {
      createSearchRegExp('[', {regex: true});
    } catch (error) {
      expect((error as {statusCode: number}).statusCode).to.equal(400);
    }
  });
});

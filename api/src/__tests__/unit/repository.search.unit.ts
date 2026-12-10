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
  @property({type: 'string', id: true, generated: false})
  id: string;
}

describe('Repository search results', () => {
  let datasource: MongoDataSource;
  let repository: BasesnippetRepository;
  let sandbox: SinonSandbox;
  let app: RestApplication | undefined;
  const user = {[securityId]: 'admin', roles: ['admin']};

  beforeEach(async () => {
    sandbox = createSandbox();
    datasource = new MongoDataSource({name: 'mongo', connector: 'memory'});
    repository = new BasesnippetRepository(datasource);
    const storage = new DefaultCrudRepository(SearchEntry, datasource);
    const entries = [
      {
        id: 'literal',
        name: 'Scan.42 A/B? [',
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
        htmlTextcontent: 'ScanX42 A/',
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
    await storage.createAll(entries);
    // Keep real query evaluation; bypass unrelated permission/inclusion infrastructure.
    sandbox
      .stub(repository, 'find')
      .callsFake((...args: unknown[]) =>
        storage.find(args[0] as Filter<Basesnippet>),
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
      .query({filter: JSON.stringify({where: {parentId: 'book'}}), ...options});
  }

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

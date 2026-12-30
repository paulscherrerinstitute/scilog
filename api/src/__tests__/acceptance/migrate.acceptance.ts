import {
  createRestAppClient,
  expect,
  givenHttpServerConfig,
  sinon,
} from '@loopback/testlab';
import {Suite} from 'mocha';
import {juggler} from '@loopback/repository';
import {SciLogDbApplication, SciLogApplicationConfig} from '../..';
import {clearDatabase, createUserToken, setupApplication} from './test-helper';
import {ParagraphRepository} from '../../repositories';
import ViewConfigurationMigration from '../../migrations/004-view-configuration';
import ParagraphSearchTextMigration from '../../migrations/001-paragraph-search-text';
import ImageSizesMigration from '../../migrations/002-image-sizes';
import {migrations} from '../../migrations/registry.generated';
import {runMigrations} from '../../migrations/runner';
import FileMetadataMigration from '../../migrations/003-file-metadata';
import IntrinsicImageDimensionsMigration from '../../migrations/005-intrinsic-image-dimensions';
import {createHash} from 'node:crypto';
import {strict as assert} from 'assert';
import {Db, ObjectId, GridFSBucket} from 'mongodb';
import fs from 'fs';
import {testdb} from '../testdb.datasource';
import path from 'path';

describe('Migrate', function (this: Suite) {
  this.timeout(5000);
  let app: SciLogDbApplication;

  before('setupApplication', async () => {
    app = (await setupApplication()).app;
    await clearDatabase(app);
  });

  after(async () => app.stop());

  describe('numbered migrations', () => {
    let db: Db;
    beforeEach(async () => {
      db = testdb.connector!.db;
      await db.collection('Migration').deleteMany({});
      await db.collection('MigrationState').deleteMany({});
    });
    afterEach(async () => {
      await clearDatabase(app);
      await db.collection('Migration').deleteMany({});
      await db.collection('MigrationState').deleteMany({});
    });

    async function startupApp(
      migrationMode?: SciLogApplicationConfig['migrationMode'],
      source = testdb,
    ) {
      const candidate = new SciLogDbApplication({
        rest: givenHttpServerConfig(),
        sessionSecret: 'test-session-secret',
        migrationMode,
      });
      await candidate.boot();
      candidate.dataSource(source);
      return candidate;
    }

    it('checks the database before listening without applying any migrations', async () => {
      const candidate = await startupApp('manual');
      const listen = sinon.spy(candidate.restServer, 'start');
      const history = db.collection<{
        _id: number;
        name: string;
        status: string;
      }>('Migration');
      const locks = db.collection<{_id: string}>('MigrationLock');
      try {
        await assert.rejects(
          candidate.start(),
          /001-paragraph-search-text[\s\S]*npm run migrate/,
        );
        assert.equal(await history.countDocuments(), 0);
        assert.equal(await locks.countDocuments(), 0);
        await app.migrateSchema();
        const current = await history.find().sort({_id: 1}).toArray();
        await locks.insertOne({_id: 'schema'});
        try {
          await assert.rejects(candidate.start(), /MigrationLock/);
          assert.equal(await locks.countDocuments(), 1);
        } finally {
          await locks.deleteOne({_id: 'schema'});
        }
        const latest = migrations.length;
        const future = latest + 1;
        await history.insertOne({
          _id: future,
          name: 'future',
          status: 'completed',
        });
        await assert.rejects(
          candidate.start(),
          /Missing or invalid breaking flag/,
        );
        await history.deleteOne({_id: future});
        for (const status of ['failed', 'running']) {
          await history.updateOne({_id: latest}, {$set: {status}});
          await assert.rejects(candidate.start(), /npm run migrate/);
          assert.equal((await history.findOne({_id: latest}))?.status, status);
        }
        await history.updateOne({_id: latest}, {$set: {status: 'completed'}});
        await history.deleteOne({_id: 2});
        await assert.rejects(candidate.start(), /Unexpected migration 3/);
        await history.insertOne(current[1]);
        assert.equal(listen.callCount, 0);
        await candidate.start();
        assert.equal(listen.callCount, 1);
        assert.deepEqual(
          await history.find().sort({_id: 1}).toArray(),
          current,
        );
      } finally {
        listen.restore();
        await candidate.stop();
      }
    });

    it('rejects manual startup if an upgrade finishes after reading history', async () => {
      await app.migrateSchema();
      const candidate = await startupApp('manual');
      const locks = db.collection('MigrationLock');
      const collection = sinon.stub(db, 'collection').callThrough();
      collection.withArgs('MigrationLock').returns(locks);
      // Let a newer runner finish between the history and lock reads.
      const read = sinon.stub(locks, 'findOne').callThrough();
      read.onFirstCall().callsFake(async () => {
        await runMigrations(db, async () => {
          await db
            .collection<{
              _id: number;
              name: string;
              status: string;
              breaking: boolean;
            }>('Migration')
            .insertOne({
              _id: migrations.length + 1,
              name: 'future',
              status: 'completed',
              breaking: true,
            });
        });
        return null;
      });
      try {
        await assert.rejects(candidate.start(), /changed during startup/);
        assert.equal(read.callCount, 1);
        await assert.rejects(candidate.start(), /newer breaking migration/);
      } finally {
        read.restore();
        collection.restore();
        await candidate.stop();
      }
    });

    for (const mode of ['manual', 'auto', 'all'] as const) {
      it(`allows compatible rollback in ${mode} mode without changing migration state`, async () => {
        await app.migrateSchema();
        const history = db.collection<{
          _id: number;
          breaking: boolean;
          name: string;
          status: string;
        }>('Migration');
        const records = await history.find().sort({_id: 1}).toArray();
        assert.deepEqual(
          records.map(r => r.breaking),
          migrations.map(step => new step.MigrationClass().breaking),
        );
        const future = migrations.length + 1;
        await history.insertMany(
          [future, future + 1].map(_id => ({
            _id,
            name: 'future',
            breaking: false,
            status: 'completed',
          })),
        );
        const state = db.collection('MigrationState');
        const before = await state.findOne({});
        const candidate = await startupApp(mode);
        const warn = sinon.spy(console, 'warn');
        try {
          await candidate.start();
          assert.ok(warn.calledWithMatch(/newer than this release/));
          assert.deepEqual(await state.findOne({}), before);
        } finally {
          warn.restore();
          await candidate.stop();
        }
      });
    }

    it('checks every newer migration and rejects incomplete or incompatible history', async () => {
      await app.migrateSchema();
      const history = db.collection<{
        _id: number;
        breaking: boolean;
        name: string;
        status: string;
      }>('Migration');
      const future = migrations.length + 1;
      const next = {
        _id: future,
        name: 'future',
        breaking: true,
        status: 'completed',
      };
      const candidate = await startupApp();
      try {
        await history.insertOne({...next, _id: future + 1, breaking: false});
        await assert.rejects(candidate.start(), /Unexpected migration/);
        await history.insertOne(next);
        await assert.rejects(candidate.start(), /newer breaking migration/);
        await assert.rejects(app.migrateSchema(), /newer breaking migration/);
        for (const status of ['running', 'failed']) {
          await history.updateOne(
            {_id: future},
            {$set: {breaking: false, status}},
          );
          await assert.rejects(candidate.start(), /Incomplete newer migration/);
        }
        await history.updateOne({_id: future}, {$set: {status: 'completed'}});
        await history.updateOne({_id: 2}, {$set: {breaking: false}});
        await assert.rejects(candidate.start(), /Breaking flag mismatch/);
        await history.updateOne({_id: 2}, {$set: {breaking: true}});
        await db
          .collection('MigrationState')
          .updateOne({}, {$set: {status: 'failed'}});
        await assert.rejects(candidate.start(), /did not finish successfully/);
        await assert.rejects(
          app.migrateSchema(),
          /did not finish successfully/,
        );
      } finally {
        await candidate.stop();
      }
    });

    it('blocks manual startup after a failed schema update until a successful retry', async () => {
      const candidate = await startupApp('manual');
      const state = db.collection('MigrationState');
      try {
        await app.migrateSchema();
        const history = await db
          .collection('Migration')
          .find()
          .sort({_id: 1})
          .toArray();
        await assert.rejects(
          runMigrations(db, async () => {
            throw new Error('index build failed');
          }),
          /index build failed/,
        );
        assert.equal((await state.findOne({}))?.status, 'failed');
        await app.migrateSchema({dryRun: true});
        await assert.rejects(candidate.start(), /did not finish successfully/);
        await app.migrateSchema();
        assert.deepEqual(
          await db.collection('Migration').find().sort({_id: 1}).toArray(),
          history,
        );
        await candidate.start();
      } finally {
        await candidate.stop();
      }
    });

    it('invalidates old history before a destructive rebuild', async () => {
      await app.migrateSchema();
      const history = db.collection('Migration');
      assert.ok((await history.countDocuments()) > 0);
      await assert.rejects(
        runMigrations(
          db,
          async () => {
            assert.equal(await history.countDocuments(), 0);
            throw new Error('rebuild interrupted');
          },
          {existingSchema: 'drop'},
        ),
        /rebuild interrupted/,
      );
      assert.equal(await history.countDocuments(), 0);
      assert.equal(
        (await db.collection('MigrationState').findOne({}))?.status,
        'failed',
      );
    });

    it('lists only the pending steps in manual mode', async () => {
      const candidate = await startupApp('manual');
      try {
        await app.migrateSchema();
        await db
          .collection<{_id: number}>('Migration')
          .deleteMany({_id: {$gt: 2}});
        const pending = migrations
          .slice(2)
          .map(({id, name}) => String(id).padStart(3, '0') + '-' + name);
        assert.equal(pending[0], '003-file-metadata');
        assert.equal(pending[1], '004-view-configuration');
        const labels = pending.map((label, i) =>
          new migrations[i + 2].MigrationClass().breaking
            ? label + ' [BREAKING]'
            : label,
        );
        await assert.rejects(candidate.start(), {
          message: `Database schema is outdated.

Current migration: 002-image-sizes
Required migration: ${pending[pending.length - 1]}

Pending migrations:
  ${labels.join('\n  ')}

Run "npm run migrate" before starting SciLog.`,
        });
      } finally {
        await candidate.stop();
      }
    });

    it('initializes an empty database by default, including breaking steps', async () => {
      const database = 'fresh_' + new ObjectId().toHexString();
      const source = new juggler.DataSource({
        ...testdb.settings,
        url: '',
        database,
      });
      const candidate = await startupApp(undefined, source);
      try {
        await source.connect();
        assert.equal(source.connector!.db.databaseName, database);
        await candidate.start();
        const fresh: Db = source.connector!.db;
        assert.equal(
          await fresh
            .collection('Migration')
            .countDocuments({status: 'completed'}),
          migrations.length,
        );
      } finally {
        const fresh: Db | undefined = source.connector?.db;
        if (fresh?.databaseName === database) await fresh.dropDatabase();
        await candidate.stop();
      }
    });

    it('blocks the entire batch on existing data without history until an explicit run', async () => {
      const candidate = await startupApp();
      const snippets = db.collection('Basesnippet');
      const entry = {
        textcontent: '<p>unchanged</p><img title="h1">',
        files: [{fileHash: 'h1', style: {width: '50%'}}],
      };
      const {insertedId} = await snippets.insertOne(entry);
      try {
        await assert.rejects(
          candidate.start(),
          /Automatic migration blocked[\s\S]*001-paragraph-search-text[\s\S]*002-image-sizes \[BREAKING\][\s\S]*003-file-metadata[\s\S]*npm run migrate/,
        );
        assert.deepEqual(await snippets.findOne({_id: insertedId}), {
          ...entry,
          _id: insertedId,
        });
        for (const name of ['Migration', 'MigrationState', 'MigrationLock']) {
          assert.equal(await db.collection(name).countDocuments(), 0);
        }
        await app.migrateSchema();
        assert.equal(
          (await snippets.findOne({_id: insertedId}))?.htmlTextcontent,
          'unchanged',
        );
        await candidate.start();
      } finally {
        await snippets.deleteOne({_id: insertedId});
        await candidate.stop();
      }
    });

    it('records a breaking no-op and continues on existing data without history', async () => {
      const candidate = await startupApp();
      const snippets = db.collection('Basesnippet');
      const entry = {
        textcontent: '<p>caption</p><img title="h1">',
        files: [
          {fileHash: 'h1', style: {width: 'auto'}},
          {fileHash: 'unmatched', style: {width: '50%'}},
        ],
      };
      const {insertedId} = await snippets.insertOne(entry);
      const migrate = sinon.spy(ImageSizesMigration.prototype, 'migrate');
      try {
        await candidate.start();
        assert.equal(migrate.called, false);
        const history = db.collection<{
          _id: number;
          status: string;
          processed: number;
          breaking: boolean;
        }>('Migration');
        const step = await history.findOne({_id: 2});
        assert.equal(step?.status, 'completed');
        assert.equal(step?.processed, 0);
        assert.equal(step?.breaking, true);
        assert.equal(
          await history.countDocuments({status: 'completed'}),
          migrations.length,
        );
        assert.deepEqual(await snippets.findOne({_id: insertedId}), {
          ...entry,
          _id: insertedId,
          htmlTextcontent: 'caption',
        });
      } finally {
        migrate.restore();
        await snippets.deleteOne({_id: insertedId});
        await candidate.stop();
      }
    });

    it('checks search text and metadata without writing either backfill', async () => {
      const snippets = db.collection('Basesnippet');
      const search = new ParagraphSearchTextMigration();
      const metadata = new FileMetadataMigration();
      await snippets.insertOne({textcontent: '<p></p>'});
      assert.equal(await search.wouldChange(db), false);
      const {insertedId} = await snippets.insertOne({
        textcontent: '<p>caption</p>',
      });
      const file = await givenFileSnippet();
      assert.equal(await search.wouldChange(db), true);
      assert.equal(await metadata.wouldChange(db), true);
      assert.equal(
        (await snippets.findOne({_id: insertedId}))?.htmlTextcontent,
        undefined,
      );
      assert.equal(
        (await snippets.findOne({_id: file}))?.contentSize,
        undefined,
      );
      assert.equal(await search.migrate(db), 1);
      assert.equal(await metadata.migrate(db), 1);
      assert.equal(await search.wouldChange(db), false);
      assert.equal(await metadata.wouldChange(db), false);
    });

    it('leaves the batch pending when the impact check fails', async () => {
      const candidate = await startupApp('auto');
      const check = sinon
        .stub(ImageSizesMigration.prototype, 'wouldChange')
        .rejects(new Error('impact check failed'));
      try {
        await assert.rejects(candidate.start(), /impact check failed/);
        for (const name of ['Migration', 'MigrationState', 'MigrationLock']) {
          assert.equal(await db.collection(name).countDocuments(), 0);
        }
      } finally {
        check.restore();
        await candidate.stop();
      }
    });

    it('preflights all breaking steps and migrates only saved views', async () => {
      const snippets = db.collection('Basesnippet');
      const migration = new ViewConfigurationMigration();
      const widget = (id: string, filter: object) => ({
        id,
        config: {general: {type: 'logbook'}, filter, view: {}},
      });
      const legacy = {
        targetId: 'book',
        tags: ['red', 'blue', 'red'],
        excludeTags: ['blue', 'hidden'],
      };
      const modern = [{mode: 'all', tags: ['red', 'green']}];
      const other = {
        id: 'tasks',
        config: {general: {type: 'tasks'}, filter: {}, view: {}},
      };
      const configuration = {
        isTemplate: true,
        widgetConfig: [
          widget('feed0', legacy),
          widget('feed1', {tags: [], excludeTags: []}),
          widget('feed2', {tags: ['stale'], tagConditions: modern}),
          widget('feed3', {excludeTags: ['stale'], tagConditions: []}),
          widget('feed4', {excludeTags: ['private']}),
          other,
        ],
      };
      const view = {
        snippetType: 'view',
        name: 'shared',
        tags: ['keep'],
        configuration,
      };
      const paragraph = {
        snippetType: 'paragraph',
        textcontent: '<p>first step</p>',
        configuration,
      };
      const {insertedIds} = await snippets.insertMany([view, paragraph]);
      const candidate = await startupApp();
      try {
        assert.equal(await migration.wouldChange(db), true);
        await assert.rejects(
          candidate.start(),
          /004-view-configuration \[BREAKING\]/,
        );
        assert.equal(await db.collection('Migration').countDocuments(), 0);
        assert.deepEqual(await snippets.findOne({_id: insertedIds[0]}), {
          ...view,
          _id: insertedIds[0],
        });
        assert.equal(
          (await snippets.findOne({_id: insertedIds[1]}))?.htmlTextcontent,
          undefined,
        );
        await app.migrateSchema();
        const migrated = await snippets.findOne({_id: insertedIds[0]});
        assert.equal(
          migrated?.configuration.dockviewLayout.edgeGroups.left.group
            .activeView,
          'tasks',
        );
        assert.deepEqual(migrated, {
          ...view,
          _id: insertedIds[0],
          configuration: {
            ...configuration,
            dockviewLayout: migrated?.configuration.dockviewLayout,
            widgetConfig: [
              widget('feed0', {
                targetId: 'book',
                tagConditions: [
                  {mode: 'any', tags: ['red', 'blue']},
                  {mode: 'none', tags: ['blue', 'hidden']},
                ],
              }),
              widget('feed1', {tagConditions: []}),
              widget('feed2', {tagConditions: modern}),
              widget('feed3', {tagConditions: []}),
              widget('feed4', {
                tagConditions: [{mode: 'none', tags: ['private']}],
              }),
            ],
          },
        });
        assert.deepEqual(
          (await snippets.findOne({_id: insertedIds[1]}))?.configuration,
          configuration,
        );
        assert.equal(
          await db.collection('Migration').countDocuments({
            name: 'view-configuration',
            breaking: true,
            processed: 1,
          }),
          1,
        );
        assert.equal(await migration.wouldChange(db), false);
        assert.equal(await migration.migrate(db), 0);
        await candidate.start();
      } finally {
        await snippets.deleteMany({_id: {$in: Object.values(insertedIds)}});
        await candidate.stop();
      }
    });

    it('refuses to discard malformed saved filters', async () => {
      const snippets = db.collection('Basesnippet');
      const configuration = {
        widgetConfig: [{config: {filter: {tags: 'invalid'}}}],
      };
      const {insertedId} = await snippets.insertOne({
        snippetType: 'view',
        configuration,
      });
      try {
        const migration = new ViewConfigurationMigration();
        await assert.rejects(migration.wouldChange(db), /list of strings/);
        await assert.rejects(migration.migrate(db), /list of strings/);
        assert.deepEqual(
          (await snippets.findOne({_id: insertedId}))?.configuration,
          configuration,
        );
      } finally {
        await snippets.deleteOne({_id: insertedId});
      }
    });

    it('checks metadata changes even when image HTML already has a width', async () => {
      await app.migrateSchema();
      const history = db.collection<{_id: number}>('Migration');
      await history.deleteMany({_id: {$gte: 2}});
      const state = await db.collection('MigrationState').findOne({});
      const candidate = await startupApp('auto');
      const snippets = db.collection('Basesnippet');
      const {insertedId} = await snippets.insertOne({
        textcontent: '<img title="h1" style="width: 50%;">',
        files: [{fileHash: 'h1', style: {width: 'auto'}}],
      });
      try {
        await assert.rejects(candidate.start(), /002-image-sizes \[BREAKING\]/);
        assert.equal(await history.countDocuments(), 1);
        assert.deepEqual(
          await db.collection('MigrationState').findOne({}),
          state,
        );
        await snippets.deleteOne({_id: insertedId});
        await candidate.start();
        assert.equal(await history.countDocuments(), migrations.length);
      } finally {
        await snippets.deleteOne({_id: insertedId});
        await candidate.stop();
      }
    });

    it('requires explicit recovery if an interrupted breaking step has no work left', async () => {
      await app.migrateSchema();
      const history = db.collection<{_id: number; status: string}>('Migration');
      await history.deleteMany({_id: {$gt: 2}});
      const candidate = await startupApp('auto');
      try {
        for (const status of ['running', 'failed']) {
          await history.updateOne({_id: 2}, {$set: {status}});
          await assert.rejects(
            candidate.start(),
            /002-image-sizes \[BREAKING\]/,
          );
          assert.equal((await history.findOne({_id: 2}))?.status, status);
        }
      } finally {
        await candidate.stop();
      }
    });

    it('runs breaking steps in all mode only after acquiring the lock', async () => {
      const previous = process.env.MIGRATION_MODE;
      const candidate = await startupApp();
      const locks = db.collection<{_id: string}>('MigrationLock');
      const history = db.collection('Migration');
      const snippets = db.collection('Basesnippet');
      const legacy = {
        textcontent: '<img title="h1">',
        files: [{fileHash: 'h1', style: {width: '50%'}}],
      };
      const {insertedId} = await snippets.insertOne(legacy);
      await locks.insertOne({_id: 'schema'});
      try {
        process.env.MIGRATION_MODE = 'all';
        await assert.rejects(candidate.start(), /MigrationLock/);
        assert.equal(await history.countDocuments(), 0);
        assert.deepEqual(await snippets.findOne({_id: insertedId}), {
          _id: insertedId,
          ...legacy,
        });
        await locks.deleteOne({_id: 'schema'});
        await db
          .collection<{_id: string; status: string}>('MigrationState')
          .insertOne({_id: 'schema', status: 'failed'});
        await candidate.start();
        assert.equal(
          await history.countDocuments({status: 'completed'}),
          migrations.length,
        );
        assert.equal(
          await history.countDocuments({
            breaking: true,
            name: 'image-sizes',
            processed: 1,
          }),
          1,
        );
        assert.equal(
          (await snippets.findOne({_id: insertedId}))?.textcontent,
          '<img title="h1" style="width: 50%;" class="image_resized">',
        );
      } finally {
        if (previous === undefined) delete process.env.MIGRATION_MODE;
        else process.env.MIGRATION_MODE = previous;
        await locks.deleteOne({_id: 'schema'});
        await candidate.stop();
      }
    });

    it('auto mode blocks startup on failure and resumes after repair', async () => {
      await app.migrateSchema();
      await db
        .collection<{_id: number}>('Migration')
        .deleteMany({_id: {$gt: 2}});
      const candidate = await startupApp('auto');
      const snippets = db.collection('Basesnippet');
      const {insertedId} = await snippets.insertOne({
        snippetType: 'image',
        _fileId: new ObjectId(),
      });
      try {
        await assert.rejects(candidate.start(), /FileNotFound/);
        const history = db.collection('Migration');
        assert.equal(await history.countDocuments({status: 'completed'}), 2);
        await snippets.deleteOne({_id: insertedId});
        await candidate.start();
        assert.equal(
          await history.countDocuments({status: 'completed'}),
          migrations.length,
        );
      } finally {
        await candidate.stop();
      }
    });

    it('rejects an invalid environment mode before writing', async () => {
      const candidate = await startupApp();
      const previous = process.env.MIGRATION_MODE;
      try {
        process.env.MIGRATION_MODE = 'invalid';
        await assert.rejects(candidate.start(), /Invalid migrationMode/);
        assert.equal(await db.collection('Migration').countDocuments(), 0);
      } finally {
        if (previous === undefined) delete process.env.MIGRATION_MODE;
        else process.env.MIGRATION_MODE = previous;
        await candidate.stop();
      }
    });

    it('allows skip mode without creating history', async () => {
      const candidate = await startupApp('skip');
      try {
        await candidate.start();
        assert.equal(await db.collection('Migration').countDocuments(), 0);
      } finally {
        await candidate.stop();
      }
    });

    it('preserves display widths without file style metadata', async () => {
      const migration = new IntrinsicImageDimensionsMigration();
      const snippets = db.collection('Basesnippet');
      const files = [await givenImage()];
      const textcontent =
        '<p><img title="h1" width="50%"></p>' +
        '<figure class="image"><a href="#plot"><img title="h1" width="320px"></a></figure>' +
        '<img title="h1" width="50%" style="width:40%">';
      const {insertedId} = await snippets.insertOne({files, textcontent});
      assert.equal(await migration.wouldChange(db), true);
      assert.equal(await migration.migrate(db), 1);
      const result = await snippets.findOne({_id: insertedId});
      assert.deepEqual(result?.files, files);
      assert.equal(
        result?.textcontent,
        '<p><img title="h1" width="2" style="width: 50%;" class="image_resized" height="1"></p>' +
          '<figure class="image image_resized" style="width: 320px;"><a href="#plot"><img title="h1" width="2" height="1"></a></figure>' +
          '<img title="h1" width="2" style="width:40%" height="1">',
      );
      assert.equal(await migration.wouldChange(db), false);
      assert.equal(await migration.migrate(db), 0);
    });

    it('leaves height hints and ambiguous display sizes untouched', async () => {
      const migration = new IntrinsicImageDimensionsMigration();
      const snippets = db.collection('Basesnippet');
      const textcontent =
        '<img title="h1" height="200">' +
        '<img title="h1" height="50%">' +
        '<img title="h1" width="50%" height="200">' +
        '<img title="h1" width="12em">';
      const {insertedId} = await snippets.insertOne({
        files: [await givenImage()],
        textcontent,
      });
      assert.equal(await migration.wouldChange(db), false);
      assert.equal(await migration.migrate(db), 0);
      assert.equal(
        (await snippets.findOne({_id: insertedId}))?.textcontent,
        textcontent,
      );
    });

    it('matches repeated images by hash independently of attachment order', async () => {
      const snippets = db.collection('Basesnippet');
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jY1kAAAAASUVORK5CYII=',
        'base64',
      );
      const files = [
        await givenImage(),
        await givenImage('h2', png),
        await givenImage('bad', Buffer.from('unsupported')),
      ];
      const image = '<img title="h2">';
      const {insertedId} = await snippets.insertOne({
        files,
        textcontent: image + '<img title="h1"><img title="bad">' + image,
      });
      const migration = new IntrinsicImageDimensionsMigration();
      assert.equal(await migration.migrate(db), 1);
      const result = await snippets.findOne({_id: insertedId});
      assert.deepEqual(result?.files, files);
      assert.equal(
        result?.textcontent,
        '<img title="h2" width="1" height="1">' +
          '<img title="h1" width="2" height="1"><img title="bad">' +
          '<img title="h2" width="1" height="1">',
      );
      assert.equal(await migration.wouldChange(db), false);
    });

    it('automatically upgrades SDK entries after migrations 001–004', async () => {
      await app.migrateSchema();
      const history = db.collection<{_id: number; processed: number}>(
        'Migration',
      );
      await history.deleteMany({_id: {$gte: 5}});
      const previous = await history.find().sort({_id: 1}).toArray();
      const file = await givenImage();
      const snippets = db.collection('Basesnippet');
      const image = '<img src="" title="h1">';
      const complete = '<img src="" title="h1" width="55" height="44">';
      const unmatched = '<img src="" title="other">';
      const entries = [
        '<figure class="image">',
        '<figure class="image image_resized" style="width:35%;">',
      ].map(figure => ({
        snippetType: 'paragraph',
        files: [file],
        textcontent: figure + image + '</figure>' + complete + unmatched,
      }));
      const {insertedIds} = await snippets.insertMany(entries);
      const migration = new IntrinsicImageDimensionsMigration();
      assert.equal(await migration.wouldChange(db), true);
      assert.equal(
        (await snippets.findOne({_id: insertedIds[0]}))?.textcontent,
        entries[0].textcontent,
      );
      const candidate = await startupApp();
      try {
        await candidate.start();
      } finally {
        await candidate.stop();
      }
      for (const [i, entry] of entries.entries()) {
        assert.deepEqual(await snippets.findOne({_id: insertedIds[i]}), {
          _id: insertedIds[i],
          ...entry,
          textcontent: entry.textcontent.replace(
            image,
            '<img src="" title="h1" width="2" height="1">',
          ),
        });
      }
      assert.deepEqual(
        await history
          .find({_id: {$lt: 5}})
          .sort({_id: 1})
          .toArray(),
        previous,
      );
      assert.equal((await history.findOne({_id: 5}))?.processed, 2);
      assert.equal(await migration.wouldChange(db), false);
      assert.equal(await migration.migrate(db), 0);
    });

    it('persists progress, stops on missing files and skips completed steps on retry', async () => {
      const snippets = db.collection('Basesnippet');
      const history = db.collection<{_id: number; status: string}>('Migration');
      const original = {updatedAt: new Date(123), updatedBy: 'author'};
      const {insertedId} = await snippets.insertOne({
        ...original,
        snippetType: 'paragraph',
        textcontent: '<p>Hello</p>',
      });
      const broken = await snippets.insertOne({
        snippetType: 'image',
        _fileId: new ObjectId(),
      });
      await app.migrateSchema({dryRun: true});
      assert.equal(await history.countDocuments(), 0);
      assert.equal(
        (await snippets.findOne({_id: insertedId}))?.htmlTextcontent,
        undefined,
      );
      await assert.rejects(app.migrateSchema(), /FileNotFound/);
      const paragraph = await snippets.findOne({_id: insertedId});
      assert.equal(paragraph?.htmlTextcontent, 'Hello');
      assert.equal(paragraph?.updatedBy, original.updatedBy);
      assert.deepEqual(paragraph?.updatedAt, original.updatedAt);
      assert.deepEqual(
        (await history.find().sort({_id: 1}).toArray()).map(r => r.status),
        ['completed', 'completed', 'failed'],
      );
      await snippets.deleteOne({_id: broken.insertedId});
      const late = await snippets.insertOne({
        snippetType: 'paragraph',
        textcontent: 'late',
      });
      await app.migrateSchema();
      assert.equal(
        await history.countDocuments({status: 'completed'}),
        migrations.length,
      );
      assert.equal(
        (await snippets.findOne({_id: late.insertedId}))?.htmlTextcontent,
        undefined,
      );
      const completed = await history.find().sort({_id: 1}).toArray();
      await app.migrateSchema();
      assert.deepEqual(
        await history.find().sort({_id: 1}).toArray(),
        completed,
      );
    });

    it('skips file placeholders and derives metadata when bytes arrive later', async () => {
      const client = createRestAppClient(app);
      const auth = 'Bearer ' + (await createUserToken(app, client));
      const created = await client
        .post('/filesnippet')
        .set('Authorization', auth)
        .send({ownerGroup: 'p12345', name: 'Pending upload'})
        .expect(200);
      const url = '/filesnippet/' + created.body.id;
      const snippets = db.collection('Basesnippet');
      const key = {_id: new ObjectId(created.body.id)};
      const before = await snippets.findOne(key);
      assert.equal(before?.snippetType, 'image');
      assert.equal(before?._fileId, undefined);
      await snippets.insertOne({snippetType: 'image', _fileId: null});
      assert.equal(await new FileMetadataMigration().wouldChange(db), false);
      await app.migrateSchema({guardBreaking: true});
      assert.deepEqual(await snippets.findOne(key), before);
      assert.equal(
        await db.collection('Migration').countDocuments({
          name: 'file-metadata',
          status: 'completed',
          processed: 0,
        }),
        1,
      );
      const bytes = Buffer.from('uploaded later');
      await client
        .patch(url + '/files')
        .set('Authorization', auth)
        .attach('file', bytes, 'later.txt')
        .expect(204);
      const saved = await snippets.findOne(key);
      assert.equal(saved?.contentSize, bytes.length);
      assert.equal(
        saved?.contentSha256,
        createHash('sha256').update(bytes).digest('hex'),
      );
    });

    it('rejects stale metadata if the underlying file changes before the batch is written', async () => {
      const id = await givenFileSnippet();
      const snippets = db.collection('Basesnippet');
      const replacement = {
        _fileId: new ObjectId(),
      };
      // Replace the file after the cursor selected it, before the write.
      const original = snippets.bulkWrite.bind(snippets);
      const write = sinon
        .stub(snippets, 'bulkWrite')
        .callsFake(async operations => {
          await snippets.updateOne({_id: id}, {$set: replacement});
          return original(operations);
        });
      const collection = sinon.stub(db, 'collection').callThrough();
      collection.withArgs('Basesnippet').returns(snippets);
      try {
        await assert.rejects(
          new FileMetadataMigration().migrate(db),
          /changed during migration/,
        );
        assert.deepEqual(await snippets.findOne({_id: id}), {
          _id: id,
          snippetType: 'image',
          ...replacement,
        });
      } finally {
        collection.restore();
        write.restore();
      }
    });

    it('rejects gaps and later steps after an incomplete migration before writing', async () => {
      const history = db.collection<{
        _id: number;
        name: string;
        status: string;
      }>('Migration');
      const second = {_id: 2, name: 'image-sizes', status: 'completed'};
      await history.insertOne(second);
      await assert.rejects(app.migrateSchema(), /Unexpected migration 2/);
      assert.deepEqual(await history.find().toArray(), [second]);
      const first = {
        _id: 1,
        name: 'paragraph-search-text',
        breaking: false,
        status: 'failed',
      };
      await history.insertOne(first);
      await assert.rejects(app.migrateSchema(), /Unexpected migration 2/);
      assert.deepEqual(await history.find().sort({_id: 1}).toArray(), [
        first,
        second,
      ]);
    });

    it('leaves another runner’s lock intact', async () => {
      const locks = db.collection<{_id: string}>('MigrationLock');
      await locks.insertOne({_id: 'schema'});
      try {
        await assert.rejects(app.migrateSchema(), /MigrationLock/);
        assert.equal(await locks.countDocuments(), 1);
        assert.equal(await db.collection('Migration').countDocuments(), 0);
      } finally {
        await locks.deleteOne({_id: 'schema'});
      }
    });
  });

  it('test migrateHtmlTexcontent', async () => {
    const paragraph = await app.getRepository(ParagraphRepository);
    await paragraph.execute('Paragraph', 'insertOne', {
      id: '123',
      ownerGroup: 'paragraphAcceptance',
      textcontent: '<p></p>',
    });
    await paragraph.execute('Paragraph', 'insertOne', {
      id: '456',
      ownerGroup: 'paragraphAcceptance',
      textcontent: '<p>h &hearts;</p>',
    });
    await new ParagraphSearchTextMigration().migrate(testdb.connector!.db);
    expect(
      (
        await paragraph.execute('Paragraph', 'findOne', {
          id: '123',
        })
      ).htmlTextcontent,
    ).to.be.eql(undefined);
    expect(
      (
        await paragraph.execute('Paragraph', 'findOne', {
          id: '456',
        })
      ).htmlTextcontent,
    ).to.be.eql('h ♥');
  });

  it('test migrateFileMetadata', async () => {
    const id = await givenFileSnippet();
    await new FileMetadataMigration().migrate(testdb.connector!.db);
    const db: Db = testdb?.connector?.db;
    const updatedDoc = await db.collection('Basesnippet').findOne({_id: id});
    expect(updatedDoc).to.have.property('contentSize', 14);
    expect(updatedDoc).to.have.property(
      'contentSha256',
      'c98c24b677eff44860afea6f493bbaec5bb1c4cbb209c6fc2bbb47f66ff2ad31',
    );
  });

  describe('migrateImageSizes', () => {
    const figure = (img = '<img src="" title="h1">') =>
      `<figure class="image image_resized">${img}</figure>`;

    it('moves a px or % width to the figure', async () => {
      const px = await givenMigratedSnippet(figure(), {width: '302px'});
      expect(px.textcontent).to.equal(
        '<figure class="image image_resized" style="width: 302px;"><img src="" title="h1"></figure>',
      );
      expect(px.files).to.eql([
        {fileHash: 'h1', legacyStyle: {width: '302px', height: ''}},
      ]);

      const percent = await givenMigratedSnippet(
        '<figure class="image"><img src="" title="h1"></figure>',
        {width: '71.57%'},
      );
      expect(percent.textcontent).to.equal(
        '<figure class="image image_resized" style="width: 71.57%;"><img src="" title="h1"></figure>',
      );
    });

    it('keeps the natural size of the image', async () => {
      const img =
        '<img style="aspect-ratio:1546/480;" src="" width="1546" height="480" title="h1">';
      const doc = await givenMigratedSnippet(figure(img), {width: '76.86%'});
      expect(doc.textcontent).to.equal(
        `<figure class="image image_resized" style="width: 76.86%;">${img}</figure>`,
      );
    });

    it('removes a % width attribute from the image', async () => {
      const img = (width: string) =>
        `<img style="aspect-ratio:${width}/220;" src="" width="${width}" height="220" title="h1">`;
      const defaultWidth = await givenMigratedSnippet(figure(img('85%')), {
        width: '85%',
      });
      expect(defaultWidth.textcontent).to.equal(
        '<figure class="image"><img src="" title="h1"></figure>',
      );
      expect(defaultWidth.files[0]).to.not.have.property('style');

      const resized = await givenMigratedSnippet(figure(img('65.16%')), {
        width: '65.16%',
      });
      expect(resized.textcontent).to.equal(
        '<figure class="image image_resized" style="width: 65.16%;"><img src="" title="h1"></figure>',
      );
    });

    it('keeps other styles of the image and the figure', async () => {
      const doc = await givenMigratedSnippet(
        '<figure class="image image-style-side" style="float:left"><img style="aspect-ratio:85%/220;color:red" src="" width="85%" title="h1"></figure>',
        {width: '302px'},
      );
      expect(doc.textcontent).to.equal(
        '<figure class="image image-style-side image_resized" style="float: left; width: 302px;"><img style="color: red;" src="" title="h1"></figure>',
      );
    });

    it('drops a default or empty width', async () => {
      for (const width of ['82.25%', '85%', '']) {
        const doc = await givenMigratedSnippet(figure(), {width});
        expect(doc.textcontent).to.equal(
          '<figure class="image"><img src="" title="h1"></figure>',
        );
        expect(doc.files).to.eql([
          {fileHash: 'h1', legacyStyle: {width, height: ''}},
        ]);

        const inline = '<p>a <img src="" title="h1"></p>';
        const inlineDoc = await givenMigratedSnippet(inline, {width});
        expect(inlineDoc.textcontent).to.equal(inline);
        expect(inlineDoc.files).to.eql([
          {fileHash: 'h1', legacyStyle: {width, height: ''}},
        ]);
      }
      const natural =
        '<figure class="image"><img style="aspect-ratio:812/463;" src="" width="812" height="463" title="h1"></figure>';
      const doc = await givenMigratedSnippet(natural, {width: ''});
      expect(doc.textcontent).to.equal(natural);
    });

    it('keeps a width the HTML already has', async () => {
      const html =
        '<figure class="image image_resized" style="width:300px"><img src="" title="h1"></figure>';
      for (const width of ['600px', 'auto']) {
        const doc = await givenMigratedSnippet(html, {width});
        expect(doc.textcontent).to.equal(html);
        expect(doc.files).to.eql([
          {fileHash: 'h1', legacyStyle: {width, height: ''}},
        ]);
      }

      const inline =
        '<p><img class="image_resized" style="width:20px;" src="" title="h1"></p>';
      const doc = await givenMigratedSnippet(inline, {width: '85%'});
      expect(doc.textcontent).to.equal(inline);
    });

    it('moves a width to an image outside a figure', async () => {
      for (const width of ['13px', '50%']) {
        const doc = await givenMigratedSnippet(
          '<p>a <img src="" title="h1"></p>',
          {width},
        );
        expect(doc.textcontent).to.equal(
          `<p>a <img src="" title="h1" style="width: ${width};" class="image_resized"></p>`,
        );
      }
    });

    it('removes a % width attribute from an image outside a figure', async () => {
      const doc = await givenMigratedSnippet(
        '<p><img style="aspect-ratio:85%/220;" src="" width="85%" height="220" title="h1"></p>',
        {width: '85%'},
      );
      expect(doc.textcontent).to.equal('<p><img src="" title="h1"></p>');
    });

    it('removes image_resized from a target without a width', async () => {
      const inline = await givenMigratedSnippet(
        '<p><img class="image_resized" src="" title="h1"></p>',
        {width: ''},
      );
      expect(inline.textcontent).to.equal('<p><img src="" title="h1"></p>');

      const block = await givenMigratedSnippet(
        '<figure class="image image-style-side image_resized"><img src="" title="h1"></figure>',
        {width: '82.25%'},
      );
      expect(block.textcontent).to.equal(
        '<figure class="image image-style-side"><img src="" title="h1"></figure>',
      );
    });

    it('moves a bare number as a px width', async () => {
      const block = await givenMigratedSnippet(figure(), {width: '584'});
      expect(block.textcontent).to.equal(
        '<figure class="image image_resized" style="width: 584px;"><img src="" title="h1"></figure>',
      );

      const inline = await givenMigratedSnippet(
        '<p><img src="" title="h1" width="584" height="409"></p>',
        {width: '584'},
      );
      expect(inline.textcontent).to.equal(
        '<p><img src="" title="h1" width="584" height="409" style="width: 584px;" class="image_resized"></p>',
      );
    });

    it('migrates older versions of a snippet', async () => {
      const doc = await givenMigratedSnippet(
        figure(),
        {width: '302px'},
        'updated',
      );
      expect(doc.textcontent).to.equal(
        '<figure class="image image_resized" style="width: 302px;"><img src="" title="h1"></figure>',
      );
    });

    it('keeps the style of files no case covers', async () => {
      const cases: [string, string][] = [
        ['<p><img src="" title="h1"></p>', 'auto'],
        [figure(), 'auto'],
        ['<p><a class="fileLink" href="file:h1">a.ps</a></p>', '226px'],
      ];
      for (const [html, width] of cases) {
        const doc = await givenMigratedSnippet(html, {width});
        expect(doc.textcontent).to.equal(html);
        expect(doc.files).to.eql([
          {fileHash: 'h1', style: {width, height: ''}},
        ]);
      }
    });

    it('migrates every image of a file, or none', async () => {
      const both = await givenMigratedSnippet(figure() + figure(), {
        width: '302px',
      });
      const migrated =
        '<figure class="image image_resized" style="width: 302px;"><img src="" title="h1"></figure>';
      expect(both.textcontent).to.equal(migrated + migrated);
      expect(both.files[0]).to.have.property('legacyStyle');

      // `auto` is kept for a figure with a width, but not for one without.
      const partly =
        '<figure class="image" style="width:300px"><img src="" title="h1"></figure>' +
        figure();
      const doc = await givenMigratedSnippet(partly, {width: 'auto'});
      expect(doc.textcontent).to.equal(partly);
      expect(doc.files).to.eql([
        {fileHash: 'h1', style: {width: 'auto', height: ''}},
      ]);
    });

    it('keeps the other files and fields of the snippet', async () => {
      const updatedAt = new Date('2024-01-02T03:04:05Z');
      const attachment = {fileHash: 'a1', fileExtension: 'file/pdf'};
      const doc = await givenMigratedDoc({
        snippetType: 'paragraph',
        textcontent: figure(),
        updatedAt,
        updatedBy: 'someone@example.com',
        files: [
          attachment,
          {fileHash: 'h1', fileId: 'f1', style: {width: '302px', height: ''}},
        ],
      });
      expect(doc.updatedAt).to.eql(updatedAt);
      expect(doc.updatedBy).to.equal('someone@example.com');
      expect(doc.files).to.eql([
        attachment,
        {
          fileHash: 'h1',
          fileId: 'f1',
          legacyStyle: {width: '302px', height: ''},
        },
      ]);
    });

    it('restores intrinsic dimensions during width migration and on a later run', async () => {
      const db: Db = testdb.connector!.db;
      const file = await givenImage();
      async function migrateBoth(snippet: object) {
        const doc = await givenMigratedDoc(snippet);
        await new IntrinsicImageDimensionsMigration().migrate(db);
        return (await db.collection('Basesnippet').findOne({_id: doc._id}))!;
      }
      const style = {width: '50%', height: ''};
      const first = await migrateBoth({
        textcontent: figure(
          '<img title="h1" width="50%" height="123" style="aspect-ratio:50%/123;">',
        ),
        files: [{...file, style}],
      });
      expect(first.textcontent).to.equal(
        '<figure class="image image_resized" style="width: 50%;"><img title="h1" width="2" height="1"></figure>',
      );
      const edited =
        '<figure class="image image_resized" style="width: 35%;"><img title="h1"></figure>';
      const second = await migrateBoth({
        textcontent: edited,
        files: [{...file, legacyStyle: style}],
      });
      expect(second.textcontent).to.equal(
        edited.replace('title="h1"', 'title="h1" width="2" height="1"'),
      );
      expect(second.files).to.eql(first.files);

      const partial = await migrateBoth({
        textcontent:
          '<p><img title="h1" width="200"></p>' +
          figure('<img title="h1" width="320">') +
          edited.replace('title="h1"', 'title="h1" width="400"'),
        files: [{...file, legacyStyle: style}],
      });
      expect(partial.textcontent).to.equal(
        '<p><img title="h1" width="2" style="width: 200px;" class="image_resized" height="1"></p>' +
          '<figure class="image image_resized" style="width: 320px;"><img title="h1" width="2" height="1"></figure>' +
          second.textcontent,
      );
      assert.equal(
        await new IntrinsicImageDimensionsMigration().migrate(db),
        0,
      );
      expect(
        await db.collection('Basesnippet').findOne({_id: second._id}),
      ).to.eql(second);
    });

    it('changes nothing when it runs again', async () => {
      const first = await givenMigratedSnippet(figure(), {width: '302px'});
      await new ImageSizesMigration().migrate(testdb.connector!.db);
      const db: Db = testdb?.connector?.db;
      const second = await db
        .collection('Basesnippet')
        .findOne({_id: first._id});
      expect(second).to.eql(first);
    });

    async function givenMigratedSnippet(
      textcontent: string,
      style: {width: string},
      snippetType = 'paragraph',
    ) {
      return givenMigratedDoc({
        snippetType,
        textcontent,
        files: [{fileHash: 'h1', style: {...style, height: ''}}],
      });
    }

    async function givenMigratedDoc(snippet: object) {
      const db: Db = testdb?.connector?.db;
      const {insertedId} = await db
        .collection('Basesnippet')
        .insertOne(snippet);
      await new ImageSizesMigration().migrate(testdb.connector!.db);
      const doc = await db.collection('Basesnippet').findOne({_id: insertedId});
      return doc!;
    }
  });

  async function givenImage(
    fileHash = 'h1',
    bytes = Buffer.from(
      'R0lGODlhAgABAIAAAAAAAP///ywAAAAAAgABAAACAkwKADs=',
      'base64',
    ),
  ) {
    const db: Db = testdb?.connector?.db;
    const upload = new GridFSBucket(db).openUploadStream(fileHash);
    await new Promise<void>((resolve, reject) => {
      upload.on('finish', () => resolve());
      upload.on('error', reject);
      upload.end(bytes);
    });
    const {insertedId} = await db.collection('Basesnippet').insertOne({
      snippetType: 'image',
      _fileId: upload.id,
    });
    return {fileId: insertedId.toString(), fileHash};
  }

  async function givenFileSnippet() {
    const db: Db = testdb?.connector?.db;
    const bucket: GridFSBucket = new GridFSBucket(db);
    const uploadStream = bucket.openUploadStream('hello.txt');
    fs.createReadStream(
      path.resolve('src', '__tests__', 'test-data', 'hello.txt'),
    ).pipe(uploadStream);
    await new Promise((resolve, reject) => {
      uploadStream.on('error', (err: unknown) => {
        console.error('Error uploading file:', err);
        reject(err);
      });
      uploadStream.on('finish', () => {
        console.log('File uploaded successfully with id:', uploadStream.id);
        resolve(undefined);
      });
    });
    try {
      const doc = await db.collection('Basesnippet').insertOne({
        snippetType: 'image',
        _fileId: uploadStream.id,
      });
      console.log('File snippet inserted into Basesnippet collection');
      return doc.insertedId;
    } catch (error) {
      console.error('Error inserting file snippet:', error);
      throw error;
    }
  }
});

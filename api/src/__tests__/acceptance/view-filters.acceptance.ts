import {Client} from '@loopback/testlab';
import {Suite} from 'mocha';
import {strict as assert} from 'node:assert';
import {Db, ObjectId} from 'mongodb';
import {SciLogDbApplication} from '../..';
import ViewConfigurationMigration from '../../migrations/004-view-configuration';
import {testdb} from '../testdb.datasource';
import {clearDatabase, createAdminToken, setupApplication} from './test-helper';

describe('Saved view configuration', function (this: Suite) {
  this.timeout(5000);
  let app: SciLogDbApplication;
  let client: Client;
  let db: Db;
  let auth: string;

  before(async () => {
    ({app, client} = await setupApplication());
    db = testdb.connector!.db;
    auth = 'Bearer ' + (await createAdminToken(app, client));
  });

  beforeEach(async () => {
    await db.collection('Basesnippet').deleteMany({});
  });

  after(async () => {
    await clearDatabase(app);
    await app.stop();
  });

  const tasks = {
    id: 'tasks',
    config: {general: {type: 'tasks'}, filter: {}, view: {}},
  };

  function layout(filter: object) {
    return {
      isTemplate: false,
      widgetConfig: [
        {id: 'feed', config: {general: {type: 'logbook'}, filter, view: {}}},
      ],
    };
  }

  it('converts Gridster in saved order even without legacy tags and repairs IDs once', async () => {
    const snippets = db.collection('Basesnippet');
    const viewId = new ObjectId();
    const reserved = `widget-${viewId}-0`;
    const feed = {
      general: {type: 'logbook', title: 'Shift'},
      view: {custom: true},
      filter: {targetId: 'book'},
    };
    await snippets.insertOne({
      _id: viewId,
      snippetType: 'view',
      configuration: {
        widgetConfig: [
          {x: 8, y: 1, cols: 2, rows: 1, config: feed},
          {config: {general: {type: 'tasks'}}},
          {id: reserved, x: 0, config: feed},
          {id: reserved, config: feed},
          {id: 'graph', config: {general: {type: 'graph'}}},
        ],
      },
    });
    const migration = new ViewConfigurationMigration();
    assert.equal(await migration.wouldChange(db), true);
    assert.equal(await migration.migrate(db), 1);
    const saved = await snippets.findOne({_id: viewId});
    assert.ok(saved);
    const {widgetConfig, dockviewLayout, isTemplate} = saved.configuration;
    const [first, second, third] = widgetConfig;
    assert.equal(isTemplate, false);
    assert.equal(widgetConfig.length, 4);
    assert.deepEqual(first, {id: first.id, config: feed});
    assert.equal(second.id, reserved);
    assert.equal(new Set([first.id, second.id, third.id]).size, 3);
    const {grid, panels, edgeGroups} = dockviewLayout;
    assert.equal(grid.orientation, 'HORIZONTAL');
    assert.deepEqual(
      grid.root.data.map((leaf: {data: {views: string[]}}) => leaf.data.views),
      [[first.id], [second.id], [third.id]],
    );
    assert.equal(panels[first.id].title, 'Shift');
    assert.equal(panels.graph, undefined);
    assert.equal(edgeGroups.left.group.id, 'tasks');
    assert.equal(edgeGroups.left.group.activeView, `tasks-${viewId}`);
    assert.equal(edgeGroups.left.visible, true);
    assert.equal(await migration.wouldChange(db), false);
    assert.equal(await migration.migrate(db), 0);
    await client
      .patch('/views/' + viewId)
      .set('Authorization', auth)
      .send({configuration: saved.configuration})
      .expect(204);
    assert.deepEqual(
      (await snippets.findOne({_id: viewId}))?.configuration,
      saved.configuration,
    );
  });

  it('retains custom Dockview tabs and collapsed Tasks while upgrading filters', async () => {
    const configuration = layout({excludeTags: ['hidden']});
    const dockviewLayout = {
      grid: {
        width: 900,
        height: 700,
        orientation: 'VERTICAL',
        root: {
          type: 'branch',
          size: 900,
          data: [
            {
              type: 'leaf',
              size: 700,
              data: {
                id: 'custom',
                views: ['other', 'feed'],
                activeView: 'feed',
              },
            },
          ],
        },
      },
      activeGroup: 'custom',
      panels: Object.fromEntries(
        ['feed', 'other', 'tasks'].map(id => [
          id,
          {id, contentComponent: 'widget', title: id},
        ]),
      ),
      edgeGroups: {
        left: {
          size: 310,
          visible: false,
          group: {id: 'tasks', views: ['tasks'], activeView: 'tasks'},
        },
      },
    };
    configuration.widgetConfig.unshift(tasks);
    configuration.widgetConfig.push({
      ...configuration.widgetConfig[1],
      id: 'other',
    });
    const snippets = db.collection('Basesnippet');
    const {insertedId} = await snippets.insertOne({
      snippetType: 'view',
      configuration: {...configuration, dockviewLayout},
    });
    const migration = new ViewConfigurationMigration();
    assert.equal(await migration.migrate(db), 1);
    const saved = await snippets.findOne({_id: insertedId});
    assert.deepEqual(saved?.configuration.dockviewLayout, dockviewLayout);
    assert.deepEqual(saved?.configuration.widgetConfig[0].config.filter, {
      tagConditions: [{mode: 'none', tags: ['hidden']}],
    });
    assert.equal(await migration.wouldChange(db), false);
  });

  it('omits null Gridster targets without pinning templates or losing additional sources', async () => {
    const snippets = db.collection('Basesnippet');
    const {insertedIds} = await snippets.insertMany(
      [true, false].map(isTemplate => ({
        snippetType: 'view',
        configuration: {
          ...layout({
            targetId: null,
            additionalLogbooks: isTemplate ? [] : ['other'],
            tags: ['red'],
          }),
          isTemplate,
        },
      })),
    );
    const migration = new ViewConfigurationMigration();
    assert.equal(await migration.wouldChange(db), true);
    assert.equal(await migration.migrate(db), 2);
    for (const [index, id] of Object.entries(insertedIds)) {
      const saved = await snippets.findOne({_id: id});
      assert.deepEqual(saved?.configuration.widgetConfig[0].config.filter, {
        additionalLogbooks: index === '0' ? [] : ['other'],
        tagConditions: [{mode: 'any', tags: ['red']}],
      });
    }
    assert.equal(await migration.wouldChange(db), false);
  });

  it('keeps the first five distinct exactlyOne tags used by the old web client', async () => {
    const snippets = db.collection('Basesnippet');
    const tags = ['a', 'a', 'b', 'c', 'd', 'e', 'f'];
    const {insertedId} = await snippets.insertOne({
      snippetType: 'view',
      configuration: layout({
        tagConditions: [
          {mode: 'exactlyOne', tags},
          {mode: 'any', tags},
        ],
      }),
    });
    const migration = new ViewConfigurationMigration();
    assert.equal(await migration.migrate(db), 1);
    const saved = await snippets.findOne({_id: insertedId});
    assert.deepEqual(
      saved?.configuration.widgetConfig[0].config.filter.tagConditions,
      [
        {mode: 'exactlyOne', tags: ['a', 'b', 'c', 'd', 'e']},
        {mode: 'any', tags},
      ],
    );
    assert.equal(await migration.migrate(db), 0);
  });

  it('adds a collapsed sidebar without changing an existing main grid', async () => {
    const snippets = db.collection('Basesnippet');
    const grid = {
      width: 900,
      height: 600,
      orientation: 'VERTICAL',
      root: {
        type: 'branch',
        data: [
          {
            type: 'leaf',
            data: {id: 'custom', views: ['feed'], activeView: 'feed'},
          },
        ],
      },
    };
    const dockviewLayout = {
      grid,
      panels: {feed: {id: 'feed', contentComponent: 'widget'}},
      activeGroup: 'custom',
    };
    const {insertedId} = await snippets.insertOne({
      snippetType: 'view',
      configuration: {...layout({}), dockviewLayout},
    });
    const migration = new ViewConfigurationMigration();
    assert.equal(await migration.migrate(db), 1);
    const saved = await snippets.findOne({_id: insertedId});
    const converted = saved?.configuration.dockviewLayout;
    assert.deepEqual(converted.grid, grid);
    assert.equal(converted.activeGroup, 'custom');
    assert.equal(converted.edgeGroups.left.visible, false);
    assert.equal(
      converted.panels[converted.edgeGroups.left.group.activeView].title,
      'Tasks',
    );
    assert.equal(await migration.migrate(db), 0);
  });

  it('moves the first legacy Tasks identity and title into a single built-in sidebar', async () => {
    const snippets = db.collection('Basesnippet');
    const {insertedId} = await snippets.insertOne({
      snippetType: 'view',
      configuration: {
        widgetConfig: [
          {
            id: 'my-tasks',
            config: {general: {type: 'tasks', title: 'Shift tasks'}},
          },
          tasks,
        ],
      },
    });
    const migration = new ViewConfigurationMigration();
    assert.equal(await migration.migrate(db), 1);
    const saved = await snippets.findOne({_id: insertedId});
    assert.deepEqual(saved?.configuration.widgetConfig, []);
    const converted = saved?.configuration.dockviewLayout;
    assert.deepEqual(Object.keys(converted.panels), ['my-tasks']);
    assert.equal(converted.panels['my-tasks'].title, 'Shift tasks');
    assert.equal(converted.edgeGroups.left.visible, true);
    assert.equal(await migration.wouldChange(db), false);
  });

  for (const route of ['/views', '/basesnippets']) {
    it('rejects malformed configurations through ' + route, async () => {
      const configuration = layout({});
      const [feed] = configuration.widgetConfig;
      for (const invalid of [
        undefined,
        layout({targetId: 123}),
        layout({
          tagConditions: [
            {mode: 'exactlyOne', tags: ['a', 'b', 'c', 'd', 'e', 'f']},
          ],
        }),
        layout({tagConditions: [{mode: 'invalid', tags: ['red']}]}),
        layout({tagConditions: [{mode: 'all', tags: [3]}]}),
        {...configuration, widgetConfig: [feed, feed]},
        {...configuration, widgetConfig: [tasks]},
        {...configuration, widgetConfig: [{...feed, cols: 2}]},
        {...configuration, dockviewLayout: {panels: {}}},
      ]) {
        await client
          .post(route)
          .set('Authorization', auth)
          .send({name: 'invalid', snippetType: 'view', configuration: invalid})
          .expect(422);
      }
    });

    it('rejects stale creates and patches through ' + route, async () => {
      const snippets = db.collection('Basesnippet');
      const view = {
        snippetType: 'view',
        name: 'legacy',
        expiresAt: new Date(Date.now() + 60000),
        configuration: layout({tags: ['old']}),
      };
      const {insertedId} = await snippets.insertOne(view);
      const migration = new ViewConfigurationMigration();
      assert.equal(await migration.migrate(db), 1);
      const migrated = await snippets.findOne({_id: insertedId});
      assert.deepEqual(
        migrated?.configuration.widgetConfig,
        layout({tagConditions: [{mode: 'any', tags: ['old']}]}).widgetConfig,
      );

      const stale = {configuration: layout({tags: []})};
      const mixed = {
        configuration: layout({excludeTags: null, tagConditions: []}),
      };
      for (const request of [
        client.post(route).send({snippetType: 'view', name: 'stale', ...stale}),
        client
          .patch(route + '/' + insertedId)
          .send({configuration: view.configuration}),
        client
          .patch(route)
          .query({where: JSON.stringify({id: insertedId})})
          .send(mixed),
        client
          .patch(route + '/' + insertedId)
          .send({'configuration.widgetConfig.1.config.filter.tags': []}),
      ]) {
        const response = await request.set('Authorization', auth).expect(422);
        assert.match(response.body.error.message, /refresh/i);
      }
      assert.equal(await snippets.countDocuments({name: 'stale'}), 0);
      assert.deepEqual(await snippets.findOne({_id: insertedId}), migrated);
    });
  }

  it('allows entry tags, grouped filters and metadata-only edits', async () => {
    const configuration = layout({
      tagConditions: [{mode: 'none', tags: ['hidden']}],
    });
    const saved = await client
      .post('/views')
      .set('Authorization', auth)
      .send({
        name: 'modern',
        tags: ['entry'],
        configuration: layout({tagConditions: []}),
      })
      .expect(200);
    const url = '/views/' + saved.body.id;
    await client
      .patch(url)
      .set('Authorization', auth)
      .send({configuration})
      .expect(204);
    await client
      .patch(url)
      .set('Authorization', auth)
      .send({name: 'renamed'})
      .expect(204);
    const stored = await db
      .collection('Basesnippet')
      .findOne({_id: new ObjectId(saved.body.id)});
    assert.ok(stored);
    assert.equal(stored.name, 'renamed');
    assert.deepEqual(stored.tags, ['entry']);
    assert.deepEqual(stored.configuration, configuration);
  });
});

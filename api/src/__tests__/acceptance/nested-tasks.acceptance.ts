import {HttpErrors} from '@loopback/rest';
import {securityId} from '@loopback/security';
import {Options} from '@loopback/repository';
import {Client, expect, sinon} from '@loopback/testlab';
import {Suite} from 'mocha';
import {SciLogDbApplication} from '../..';
import {BasesnippetRepository, TaskRepository} from '../../repositories';
import {Task} from '../../models';
import {
  clearDatabase,
  createUserToken,
  setupApplication,
  userData,
} from './test-helper';
import {testdb} from '../testdb.datasource';

describe('Nested task hierarchy', function (this: Suite) {
  this.timeout(15000);
  let app: SciLogDbApplication;
  let client: Client;
  let token: string;
  let tasks: TaskRepository;
  const admin = {currentUser: {roles: ['admin'], [securityId]: 'admin'}};
  const permissions = {
    readACL: ['task-writer'],
    updateACL: ['task-writer'],
    deleteACL: ['task-writer'],
    createACL: ['task-writer'],
    shareACL: ['admin'],
    adminACL: ['admin'],
  };
  before(async () => {
    await testdb.connect();
    ({app, client} = await setupApplication());
    token = await createUserToken(app, client, ['task-writer']);
    tasks = await app.getRepository(TaskRepository);
  });
  after(async () => {
    if (app) {
      await clearDatabase(app);
      await app.stop();
    }
  });
  beforeEach(async () => {
    const snippets = await app.getRepository(BasesnippetRepository);
    await snippets.deleteAll({}, admin);
  });
  const create = (parentId?: string, extra: Partial<Task> = {}) =>
    tasks.create(
      {
        ...permissions,
        content: 'Task',
        isDone: false,
        parentId,
        versionable: false,
        ...extra,
      },
      admin,
    );

  it('inherits access from a task parent when creating a subtask', async () => {
    const root = await create();
    const response = await client
      .post('/tasks')
      .set('Authorization', `Bearer ${token}`)
      .send({parentId: String(root.id), content: 'Child', isDone: false})
      .expect(200);
    expect(response.body.parentId).to.equal(String(root.id));
    expect(response.body.readACL).to.containEql('task-writer');
    expect(response.body.deleteACL).to.eql(root.deleteACL);
  });

  it('shares existing sections and their current and future tasks with a new group', async () => {
    const snippets = await app.getRepository(BasesnippetRepository);
    const book = await snippets.create(
      {...permissions, snippetType: 'logbook'},
      admin,
    );
    const section = await create(book.id, {kind: 'section'});
    const parent = await create(section.id);
    const reader = await createUserToken(app, client, ['task-reader'], {
      ...userData,
      email: 'reader@loopback.io',
    });
    const visibleIds = async () => {
      const response = await client
        .get('/tasks')
        .set('Authorization', `Bearer ${reader}`)
        .expect(200);
      return response.body.map((task: Task) => task.id).sort();
    };
    expect(await visibleIds()).to.eql([]);

    await client
      .patch(`/logbooks/${book.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({readACL: ['task-writer', 'task-reader']})
      .expect(204);
    const child = await client
      .post('/tasks')
      .set('Authorization', `Bearer ${token}`)
      .send({parentId: String(parent.id), content: 'Child', isDone: false})
      .expect(200);
    expect(await visibleIds()).to.eql(
      [String(section.id), String(parent.id), child.body.id].sort(),
    );
  });

  it('rejects subtask creation for a read-only task parent', async () => {
    const root = await create(undefined, {updateACL: ['admin']});
    await client
      .post('/tasks')
      .set('Authorization', `Bearer ${token}`)
      .send({
        parentId: String(root.id),
        content: 'Forbidden child',
        isDone: false,
      })
      .expect(403);
    expect((await tasks.count({}, admin)).count).to.equal(1);
  });

  it('deletes all descendants and leaves unrelated tasks intact', async () => {
    const root = await create();
    const child = await create(root.id);
    await create(child.id);
    await create(root.id);
    const unrelated = await create();
    await client
      .del(`/tasks/${root.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);
    const remaining: Task[] = await tasks.find({}, admin);
    expect(remaining.map(task => task.id)).to.eql([String(unrelated.id)]);
  });

  it('rejects a protected descendant before deleting anything', async () => {
    const root = await create();
    await create(root.id);
    await create(root.id, {deleteACL: ['admin']});
    await client
      .del(`/tasks/${root.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect((await tasks.count({}, admin)).count).to.equal(3);
  });

  it('also preflights descendants the caller cannot read', async () => {
    const root = await create();
    await create(root.id, {readACL: ['admin'], deleteACL: ['admin']});
    await client
      .del(`/tasks/${root.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect((await tasks.count({}, admin)).count).to.equal(2);
  });

  it('uses existing history semantics for versionable descendants', async () => {
    const root = await create();
    const child = await create(root.id, {versionable: true});
    await client
      .del(`/tasks/${root.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);
    expect((await tasks.findById(child.id, {}, admin)).deleted).to.be.true();
  });
  const completion = (id: string, isDone: boolean, confirmed = false) =>
    client
      .patch(`/tasks/${id}/completion`)
      .set('Authorization', `Bearer ${token}`)
      .send({isDone, confirmed});

  it('requires confirmation to close the tree and leaves descendants done when reopening the parent', async () => {
    const root = await create();
    const child = await create(root.id);
    const alreadyDone = await create(root.id, {isDone: true});
    await completion(root.id, true).expect(409);
    expect((await tasks.findById(root.id, {}, admin)).isDone).to.be.false();
    expect((await tasks.findById(child.id, {}, admin)).isDone).to.be.false();
    await completion(root.id, true, true).expect(204);
    for (const id of [root.id, child.id, alreadyDone.id])
      expect((await tasks.findById(id, {}, admin)).isDone).to.be.true();
    await completion(root.id, false).expect(204);
    expect((await tasks.findById(root.id, {}, admin)).isDone).to.be.false();
    for (const id of [child.id, alreadyDone.id])
      expect((await tasks.findById(id, {}, admin)).isDone).to.be.true();
  });

  it('reopens ancestors but leaves siblings done and does not auto-complete a parent', async () => {
    const root = await create(undefined, {isDone: true});
    const child = await create(root.id, {isDone: true});
    const leaf = await create(child.id, {isDone: true});
    const sibling = await create(root.id, {isDone: true});
    await completion(leaf.id, false).expect(204);
    for (const id of [root.id, child.id, leaf.id])
      expect((await tasks.findById(id, {}, admin)).isDone).to.be.false();
    expect((await tasks.findById(sibling.id, {}, admin)).isDone).to.be.true();
    await completion(leaf.id, true).expect(204);
    expect((await tasks.findById(child.id, {}, admin)).isDone).to.be.false();
  });

  it('preflights protected and hidden descendants before any completion write', async () => {
    const root = await create();
    await create(root.id);
    await create(root.id, {readACL: ['admin'], updateACL: ['admin']});
    await completion(root.id, true, true).expect(403);
    expect(
      (await tasks.find({}, admin)).every((task: Task) => !task.isDone),
    ).to.be.true();
  });

  it('preflights ancestors when reopening a child', async () => {
    const root = await create(undefined, {isDone: true, updateACL: ['admin']});
    const child = await create(root.id, {isDone: true});
    await completion(child.id, false).expect(403);
    expect((await tasks.findById(child.id, {}, admin)).isDone).to.be.true();
  });

  it('rejects moves under a descendant regardless of ObjectId casing', async () => {
    const snippets = await app.getRepository(BasesnippetRepository);
    const book = await snippets.create(
      {...permissions, snippetType: 'logbook'},
      admin,
    );
    const root = await create(book.id);
    const child = await create(root.id);
    for (const parentId of [String(child.id), String(child.id).toUpperCase()]) {
      await client
        .patch(`/tasks/${root.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({parentId})
        .expect(422);
      expect(
        String((await tasks.findById(root.id, {}, admin)).parentId),
      ).to.equal(String(book.id));
    }
  });

  it('rejects moves into completed tasks and trees without a logbook', async () => {
    const root = await create();
    const child = await create(root.id);
    const destination = await create(undefined, {isDone: true});
    await client
      .patch(`/tasks/${root.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({parentId: destination.id})
      .expect(409);
    // No logbook ancestry in these isolated fixture trees: a move must fail safely.
    await client
      .patch(`/tasks/${child.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({parentId: root.id})
      .expect(422);
    expect(
      String((await tasks.findById(child.id, {}, admin)).parentId),
    ).to.equal(String(root.id));
  });

  it('moves an entire subtree within a logbook, preserving order, and rejects cross-book moves', async () => {
    const snippets = await app.getRepository(BasesnippetRepository);
    const book = await snippets.create(
      {...permissions, snippetType: 'logbook'},
      admin,
    );
    const otherBook = await snippets.create(
      {...permissions, snippetType: 'logbook'},
      admin,
    );
    const root = await create(book.id);
    const child = await create(root.id);
    const childOrder = child.defaultOrder;
    const destination = await create(book.id);
    await client
      .patch(`/tasks/${root.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({parentId: String(destination.id), defaultOrder: 100})
      .expect(204);
    expect(
      String((await tasks.findById(root.id, {}, admin)).parentId),
    ).to.equal(String(destination.id));
    expect(
      String((await tasks.findById(child.id, {}, admin)).parentId),
    ).to.equal(String(root.id));
    expect((await tasks.findById(root.id, {}, admin)).defaultOrder).to.equal(
      100,
    );
    expect((await tasks.findById(child.id, {}, admin)).defaultOrder).to.equal(
      childOrder,
    );
    await client
      .patch(`/tasks/${root.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({parentId: String(otherBook.id)})
      .expect(422);
  });
  it('accepts the latest title while keeping fields omitted by the editor', async () => {
    const task = await create();
    const url = `/tasks/${task.id}`;
    const auth = `Bearer ${token}`;
    await client
      .patch(url)
      .set('Authorization', auth)
      .send({content: 'Other edit', tags: ['beam']})
      .expect(204);
    await client
      .patch(url)
      .set('Authorization', auth)
      .send({content: 'My title'})
      .expect(204);
    const saved = await tasks.findById(task.id, {}, admin);
    expect(saved.content).to.equal('My title');
    expect(saved.tags).to.eql(['beam']);
  });

  it('saves ordinary edits with snippet history without starting a transaction', async () => {
    const task = await create(undefined, {versionable: true});
    const begin = sinon.spy(tasks.dataSource, 'beginTransaction');
    try {
      await tasks.patchTask(task.id, {content: 'Edited'}, admin.currentUser);
      expect(begin.called).to.be.false();
    } finally {
      begin.restore();
    }
    expect((await tasks.findById(task.id, {}, admin)).content).to.equal(
      'Edited',
    );
    const snippets = await app.getRepository(BasesnippetRepository);
    const folder = await snippets.findOne(
      {where: {parentId: task.id, snippetType: 'history'}},
      admin,
    );
    const versions = await snippets.find(
      {where: {parentId: folder!.id, snippetType: 'updated'}},
      admin,
    );
    expect(versions).to.have.length(1);
    expect(versions[0].content).to.equal('Task');
  });

  it('keeps write permissions on task bulk updates', async () => {
    const allowed = await create();
    const denied = await create(undefined, {
      updateACL: ['admin'],
      tags: ['original'],
    });
    const result = await client
      .patch('/tasks')
      .set('Authorization', `Bearer ${token}`)
      .send({tags: ['shared']})
      .expect(200);
    expect(result.body.count).to.equal(1);
    expect((await tasks.findById(allowed.id, {}, admin)).tags).to.eql([
      'shared',
    ]);
    expect((await tasks.findById(denied.id, {}, admin)).tags).to.eql([
      'original',
    ]);
  });

  it('rejects task type changes without writing other fields', async () => {
    const task = await create();
    await client
      .patch(`/tasks/${task.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({snippetType: 'paragraph', content: 'Changed'})
      .expect(422);
    const saved = await tasks.findById(task.id, {}, admin);
    expect(saved.snippetType).to.equal('task');
    expect(saved.content).to.equal('Task');
  });

  it('reports a bulk write conflict without retrying', async () => {
    const task = await create();
    const write = sinon
      .stub(tasks, 'updateAll')
      .rejects(Object.assign(new Error('Write conflict'), {code: 112}));
    try {
      const result = tasks.updateTasks(
        {content: 'New'},
        {id: task.id},
        admin.currentUser,
      );
      await expect(result).to.be.rejectedWith(HttpErrors.Conflict);
      expect(write.callCount).to.equal(1);
    } finally {
      write.restore();
    }
  });

  it('rolls back task states on a late completion conflict', async () => {
    const root = await create(undefined, {versionable: true});
    const child = await create(root.id, {versionable: true});
    const user = {...admin.currentUser, [securityId]: 'admin'};
    const original = tasks.updateByIdWithHistory;
    let writes = 0;
    tasks.updateByIdWithHistory = async (
      id: string,
      patch: Partial<Task>,
      options?: Options,
      check?: boolean,
    ) => {
      if (++writes === 2) {
        await original.call(
          tasks,
          id,
          {content: 'Concurrent rename'},
          admin,
          false,
        );
      }
      return original.call(tasks, id, patch, options, check);
    };
    try {
      const operation = tasks.setCompletion(root.id, true, true, user);
      await expect(operation).to.be.rejectedWith(/changed during/);
    } finally {
      tasks.updateByIdWithHistory = original;
    }
    expect(writes).to.equal(2);
    for (const task of [root, child])
      expect((await tasks.findById(task.id, {}, admin)).isDone).to.be.false();
    expect((await tasks.findById(root.id, {}, admin)).content).to.equal(
      'Concurrent rename',
    );
  });

  it('persists section headings, task dates and tags with inherited permissions', async () => {
    const snippets = await app.getRepository(BasesnippetRepository);
    const book = await snippets.create(
      {...permissions, snippetType: 'logbook'},
      admin,
    );
    const section = await client
      .post('/tasks')
      .set('Authorization', `Bearer ${token}`)
      .send({
        parentId: String(book.id),
        kind: 'section',
        content: 'Preparation',
      })
      .expect(200);
    const child = await client
      .post('/tasks')
      .set('Authorization', `Bearer ${token}`)
      .send({
        parentId: section.body.id,
        content: 'Align detector',
        dueAt: '2026-12-10T13:00:00.000Z',
        dueHasTime: true,
        tags: ['beamline'],
      })
      .expect(200);
    expect(child.body.tags).to.eql(['beamline']);
    expect(child.body.dueAt).to.equal('2026-12-10T13:00:00.000Z');
    expect(child.body.readACL).to.containEql('task-writer');
    await completion(section.body.id, true, true).expect(422);
    await completion(child.body.id, true).expect(204);
    await completion(child.body.id, false).expect(204);
    expect(
      (await tasks.findById(section.body.id, {}, admin)).isDone,
    ).to.be.false();
    await client
      .patch(`/tasks/${child.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({dueAt: null, tags: []})
      .expect(204);
    const cleared = await tasks.findById(child.body.id, {}, admin);
    expect(cleared.dueAt).to.be.null();
    expect(cleared.tags).to.eql([]);
  });

  it('rejects nested or completable sections and invalid task metadata', async () => {
    const snippets = await app.getRepository(BasesnippetRepository);
    const book = await snippets.create(
      {...permissions, snippetType: 'logbook'},
      admin,
    );
    const section = await create(book.id, {kind: 'section'});
    await client
      .post('/tasks')
      .set('Authorization', `Bearer ${token}`)
      .send({parentId: String(section.id), kind: 'section', content: 'Nested'})
      .expect(422);
    await client
      .patch(`/tasks/${section.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({isDone: true})
      .expect(422);
    await client
      .patch(`/tasks/${section.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({kind: 'task'})
      .expect(422);
    const task = await create(book.id);
    await client
      .patch(`/tasks/${task.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({dueAt: 'not a date'})
      .expect(422);
    await client
      .patch(`/tasks/${section.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({parentId: String(task.id)})
      .expect(422);
  });

  it('moves a parent and its entire subtree between sections', async () => {
    const snippets = await app.getRepository(BasesnippetRepository);
    const book = await snippets.create(
      {...permissions, snippetType: 'logbook'},
      admin,
    );
    const first = await create(book.id, {kind: 'section'});
    const second = await create(book.id, {kind: 'section'});
    const task = await create(first.id);
    const child = await create(task.id);
    await client
      .patch(`/tasks/${task.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({parentId: String(second.id), defaultOrder: 100})
      .expect(204);
    expect(
      String((await tasks.findById(task.id, {}, admin)).parentId),
    ).to.equal(String(second.id));
    expect(
      String((await tasks.findById(child.id, {}, admin)).parentId),
    ).to.equal(String(task.id));
  });
  it('rejects direct deletion patches without modifying the task', async () => {
    const root = await create();
    await expect(
      tasks.patchTask(
        root.id,
        {deleted: true, content: 'Changed'},
        admin.currentUser,
      ),
    ).to.be.rejectedWith(/delete or restore/);
    const saved = await tasks.findById(root.id, {}, admin);
    expect(saved.content).to.equal('Task');
    expect(saved.deleted).not.to.be.true();
  });

  it('saves two simultaneous additions in one logbook', async () => {
    const snippets = await app.getRepository(BasesnippetRepository);
    const book = await snippets.create(
      {...permissions, snippetType: 'logbook'},
      admin,
    );
    const parentId = String(book.id);
    await Promise.all(
      ['A', 'B'].map(content =>
        client
          .post('/tasks')
          .set('Authorization', `Bearer ${token}`)
          .send({parentId, content})
          .expect(200),
      ),
    );
    const saved = await tasks.find(
      {where: {parentId}, order: ['content ASC']},
      admin,
    );
    expect(saved.map((item: Task) => item.content)).to.eql(['A', 'B']);
  });

  it('allows overlapping changes to different branches in one logbook', async () => {
    const snippets = await app.getRepository(BasesnippetRepository);
    const book = await snippets.create(
      {...permissions, snippetType: 'logbook'},
      admin,
    );
    const first = await create(book.id);
    const second = await create(book.id);
    const child = await create(second.id);

    // Complete the second branch after the first transaction reads its descendants.
    const find = tasks.find.bind(tasks);
    const read = sinon.stub(tasks, 'find').callsFake(find);
    read.onFirstCall().callsFake(async (filter, options) => {
      const rows = await find(filter, options);
      await tasks.setCompletion(second.id, true, true, admin.currentUser);
      return rows;
    });
    try {
      await tasks.setCompletion(first.id, true, true, admin.currentUser);
    } finally {
      read.restore();
    }
    for (const task of [first, second, child])
      expect((await tasks.findById(task.id, {}, admin)).isDone).to.be.true();
  });

  it('rejects an unfinished subtask when the parent is already completed', async () => {
    const root = await create();
    await tasks.setCompletion(root.id, true, true, admin.currentUser);
    await client
      .post('/tasks')
      .set('Authorization', `Bearer ${token}`)
      .send({parentId: String(root.id), content: 'Late child'})
      .expect(409);
    expect((await tasks.count({parentId: root.id}, admin)).count).to.equal(0);
  });

  it('routes legacy completion patches through hierarchy checks and rejects structural bulk writes', async () => {
    const root = await create();
    const child = await create(root.id);
    await client
      .patch(`/tasks/${root.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({isDone: true, content: 'Should roll back'})
      .expect(409);
    const unchanged = await tasks.findById(root.id, {}, admin);
    expect(unchanged.isDone).to.be.false();
    expect(unchanged.content).to.equal('Task');
    await client
      .patch(`/tasks/${child.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({isDone: true})
      .expect(204);
    expect((await tasks.findById(child.id, {}, admin)).isDone).to.be.true();
    for (const patch of [{isDone: true}, {parentId: child.id}, {deleted: true}])
      await client
        .patch('/tasks')
        .set('Authorization', `Bearer ${token}`)
        .send(patch)
        .expect(422);
  });

  it('does not restore unfinished work beneath a completed parent', async () => {
    const root = await create();
    const child = await create(root.id, {versionable: true});
    await tasks.deleteTreeWithHistory(child.id, admin.currentUser);
    await tasks.setCompletion(root.id, true, false, admin.currentUser);
    await client
      .patch(`/tasks/${child.id}/restore`)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);
    expect((await tasks.findById(child.id, {}, admin)).deleted).to.be.true();
    await tasks.setCompletion(root.id, false, false, admin.currentUser);
    await client
      .patch(`/tasks/${child.id}/restore`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);
    const restored = await tasks.findById(child.id, {}, admin);
    expect(restored.deleted).to.be.false();
    expect(String(restored.parentId)).to.equal(String(root.id));
  });
  it('rejects edits to a deleted task and preserves its content on restore', async () => {
    const root = await create();
    const child = await create(root.id, {versionable: true});
    await tasks.deleteTreeWithHistory(child.id, admin.currentUser);
    await client
      .patch(`/tasks/${child.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({content: 'Late edit'})
      .expect(409);
    await tasks.restoreDeletedId(child.id, admin.currentUser);
    const restored = await tasks.findById(child.id, {}, admin);
    expect(restored.deleted).to.be.false();
    expect(restored.content).to.equal('Task');
  });

  it('excludes sections from bulk due date changes', async () => {
    const snippets = await app.getRepository(BasesnippetRepository);
    const book = await snippets.create(
      {...permissions, snippetType: 'logbook'},
      admin,
    );
    const section = await create(book.id, {kind: 'section'});
    const child = await create(section.id);
    const date = '2026-12-20T13:00:00.000Z';
    await client
      .patch('/tasks')
      .set('Authorization', `Bearer ${token}`)
      .query({
        where: JSON.stringify({
          id: {inq: [String(section.id), String(child.id)]},
        }),
      })
      .send({dueAt: date})
      .expect(200);
    expect(
      (await tasks.findById(section.id, {}, admin)).dueAt,
    ).to.be.undefined();
    expect(
      (await tasks.findById(child.id, {}, admin)).dueAt.toISOString(),
    ).to.equal(date);
  });
});

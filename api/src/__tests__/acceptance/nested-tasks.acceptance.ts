import {Client, expect} from '@loopback/testlab';
import {Suite} from 'mocha';
import {SciLogDbApplication} from '../..';
import {BasesnippetRepository, TaskRepository} from '../../repositories';
import {Task} from '../../models';
import {clearDatabase, createUserToken, setupApplication} from './test-helper';
import {testdb} from '../testdb.datasource';

describe('Nested task hierarchy', function (this: Suite) {
  this.timeout(15000);
  let app: SciLogDbApplication;
  let client: Client;
  let token: string;
  let tasks: TaskRepository;
  const admin = {currentUser: {roles: ['admin']}};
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

  it('requires confirmation, completes descendants, and undoes only changed states', async () => {
    const root = await create();
    const child = await create(root.id);
    const alreadyDone = await create(root.id, {isDone: true});
    await completion(root.id, true).expect(409);
    expect((await tasks.findById(root.id, {}, admin)).isDone).to.be.false();
    const response = await completion(root.id, true, true).expect(200);
    expect(response.body.length).to.equal(2);
    for (const id of [root.id, child.id, alreadyDone.id])
      expect((await tasks.findById(id, {}, admin)).isDone).to.be.true();
    await client
      .post('/tasks/completion/undo')
      .set('Authorization', `Bearer ${token}`)
      .send(response.body)
      .expect(204);
    expect((await tasks.findById(root.id, {}, admin)).isDone).to.be.false();
    expect((await tasks.findById(child.id, {}, admin)).isDone).to.be.false();
    expect(
      (await tasks.findById(alreadyDone.id, {}, admin)).isDone,
    ).to.be.true();
  });

  it('reopens ancestors but leaves siblings done and does not auto-complete a parent', async () => {
    const root = await create(undefined, {isDone: true});
    const child = await create(root.id, {isDone: true});
    const leaf = await create(child.id, {isDone: true});
    const sibling = await create(root.id, {isDone: true});
    await completion(leaf.id, false).expect(200);
    for (const id of [root.id, child.id, leaf.id])
      expect((await tasks.findById(id, {}, admin)).isDone).to.be.false();
    expect((await tasks.findById(sibling.id, {}, admin)).isDone).to.be.true();
    await completion(leaf.id, true).expect(200);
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

  it('refuses Undo after a later edit without changing other tasks', async () => {
    const root = await create();
    const child = await create(root.id);
    const response = await completion(root.id, true, true).expect(200);
    await new Promise(resolve => setTimeout(resolve, 5));
    await tasks.updateByIdWithHistory(
      child.id,
      {content: 'Remote edit'},
      admin,
      false,
    );
    await client
      .post('/tasks/completion/undo')
      .set('Authorization', `Bearer ${token}`)
      .send(response.body)
      .expect(409);
    expect((await tasks.findById(root.id, {}, admin)).isDone).to.be.true();
  });

  it('preflights ancestors when reopening a child', async () => {
    const root = await create(undefined, {isDone: true, updateACL: ['admin']});
    const child = await create(root.id, {isDone: true});
    await completion(child.id, false).expect(403);
    expect((await tasks.findById(child.id, {}, admin)).isDone).to.be.true();
  });

  it('rejects cyclic moves and moves into completed tasks', async () => {
    const root = await create();
    const child = await create(root.id);
    await client
      .patch(`/tasks/${root.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({parentId: child.id})
      .expect(422);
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
    await client
      .patch(`/tasks/${root.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({parentId: String(otherBook.id)})
      .expect(422);
  });
  it('uses a conditional write to reject an edit made after the completion snapshot', async () => {
    const root = await create();
    const snapshot = await tasks.findById(root.id, {}, admin);
    await new Promise(resolve => setTimeout(resolve, 5));
    await tasks.updateByIdWithHistory(
      root.id,
      {content: 'Later edit'},
      admin,
      false,
    );
    await expect(
      tasks.updateByIdWithHistory(
        root.id,
        {isDone: true},
        {
          ...admin,
          expectedUpdatedAt: snapshot.updatedAt,
        },
        false,
      ),
    ).to.be.rejectedWith(/changed during/);
    const saved = await tasks.findById(root.id, {}, admin);
    expect(saved.content).to.equal('Later edit');
    expect(saved.isDone).to.be.false();
  });

  it('refuses to undo reopening when new unfinished work was added', async () => {
    const root = await create(undefined, {isDone: true});
    const child = await create(root.id, {isDone: true});
    const response = await completion(child.id, false).expect(200);
    await create(root.id);
    await client
      .post('/tasks/completion/undo')
      .set('Authorization', `Bearer ${token}`)
      .send(response.body)
      .expect(409);
    expect((await tasks.findById(child.id, {}, admin)).isDone).to.be.false();
  });
  it('persists section headings, task dates, priorities and tags with inherited permissions', async () => {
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
        priority: 2,
        tags: ['beamline'],
      })
      .expect(200);
    expect(child.body.tags).to.eql(['beamline']);
    expect(child.body.priority).to.equal(2);
    expect(child.body.dueAt).to.equal('2026-12-10T13:00:00.000Z');
    expect(child.body.readACL).to.containEql('task-writer');
    await completion(section.body.id, true, true).expect(422);
    await completion(child.body.id, true).expect(200);
    await completion(child.body.id, false).expect(200);
    expect(
      (await tasks.findById(section.body.id, {}, admin)).isDone,
    ).to.be.false();
    await client
      .patch(`/tasks/${child.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({dueAt: null, priority: 4, tags: []})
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
      .send({priority: 7})
      .expect(422);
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
});

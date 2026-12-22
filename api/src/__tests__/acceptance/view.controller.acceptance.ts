import {Client, expect} from '@loopback/testlab';
import {Suite} from 'mocha';
import {ObjectId} from 'mongodb';
import {SciLogDbApplication} from '../../application';
import {testdb} from '../testdb.datasource';
import {
  clearDatabase,
  createAdminToken,
  createUserToken,
  setupApplication,
  userData,
} from './test-helper';

describe('ViewController (HTTP)', function (this: Suite) {
  this.timeout(10000);
  let app: SciLogDbApplication;
  let client: Client;
  let alice: {Authorization: string};
  let bob: {Authorization: string};
  let admin: {Authorization: string};
  let forbidden: string;
  const view = {name: 'Test view', configuration: {}};
  const owner = 'alice@example.org';
  const reader = 'bob@example.org';

  before(async () => {
    ({app, client} = await setupApplication({databaseSeeding: false}));
    async function user(email: string, roles = ['any-authenticated-user']) {
      const token = await createUserToken(app, client, [], {
        ...userData,
        email,
        roles,
      });
      return {Authorization: 'Bearer ' + token};
    }
    alice = await user(owner);
    bob = await user(reader);
    admin = {Authorization: 'Bearer ' + (await createAdminToken(app, client))};
    forbidden = (await user('other@example.org', [])).Authorization;
  });

  afterEach(async () => {
    await testdb
      .connector!.db.collection('Basesnippet')
      .deleteMany({snippetType: 'view'});
  });

  after(async () => {
    await clearDatabase(app);
    await app.stop();
  });

  it('requires authentication for every view operation', async () => {
    await client.get('/views').expect(401);
    await client.get('/views/count').expect(401);
    await client.get('/views/1').expect(401);
    await client.post('/views').send(view).expect(401);
    await client.patch('/views').send(view).expect(401);
    await client.patch('/views/1').send(view).expect(401);
    await client.delete('/views/1').expect(401);
  });

  it('rejects a token without the required role', async () => {
    await client.get('/views').set('Authorization', forbidden).expect(403);
  });

  it('keeps personal layouts private and preserves the dashboard username', async () => {
    const parentId = new ObjectId();
    await testdb.connector!.db.collection('Basesnippet').insertOne({
      _id: parentId,
      snippetType: 'logbook',
      readACL: [owner, reader],
      updateACL: [owner, reader],
    });
    const personal = {
      ...view,
      parentId: parentId.toHexString(),
      name: 'alice_personal',
      ownerGroup: 'alice',
    };
    const {body} = await client
      .post('/views')
      .set(alice)
      .send(personal)
      .expect(200);
    const path = '/views/' + body.id;
    const saved = await client.get(path).set(alice).expect(200);
    expect(saved.body).to.containEql({...personal, createdBy: owner});
    await client.get('/views').set(bob).expect(200, []);
    await client.get('/views/count').set(bob).expect(200, {count: 0});
    await client.get(path).set(bob).expect(404);
    await client.patch(path).set(bob).send({description: 'other'}).expect(404);
    await client.delete(path).set(bob).expect(404);
    await client
      .patch(path)
      .set(alice)
      .send({configuration: {saved: true}})
      .expect(204);
    await client.delete(path).set(alice).expect(204);
  });

  it('inherits the logbook ACL rather than the wider location ACL for named views', async () => {
    const parentId = new ObjectId();
    const location = new ObjectId();
    await testdb.connector!.db.collection('Basesnippet').insertMany([
      {
        _id: location,
        snippetType: 'location',
        readACL: ['any-authenticated-user'],
      },
      {
        _id: parentId,
        snippetType: 'logbook',
        readACL: [owner],
        updateACL: [owner],
      },
    ]);
    const {body} = await client
      .post('/views')
      .set(alice)
      .send({
        ...view,
        parentId: parentId.toHexString(),
        location: location.toHexString(),
      })
      .expect(200);
    expect(body.readACL).to.eql([owner]);
    await client
      .get('/views/' + body.id)
      .set(bob)
      .expect(404);
  });

  it('limits bulk updates and deletes even when another user can read', async () => {
    const {body} = await client
      .post('/views')
      .set(alice)
      .send({
        ...view,
        readACL: [owner, reader],
        updateACL: [owner],
        deleteACL: [owner],
      })
      .expect(200);
    const path = '/views/' + body.id;
    await client.get(path).set(bob).expect(200);
    await client
      .post('/views')
      .set(bob)
      .send({...view, name: 'Bob'})
      .expect(200);
    await client
      .patch('/views')
      .set(bob)
      .send({description: 'changed'})
      .expect(200, {count: 1});
    await client.patch(path).set(bob).send({description: 'other'}).expect(404);
    await client.delete(path).set(bob).expect(404);
    const saved = await client.get(path).set(alice).expect(200);
    expect(saved.body.description).to.be.undefined();
    await client.delete(path).set(alice).expect(204);
  });

  it('honors existing ACLs and lets admins restore legacy layouts without inferring access from ownerGroup', async () => {
    const legacy = {
      _id: new ObjectId(),
      ...view,
      snippetType: 'view',
      ownerGroup: 'alice',
      name: 'alice_personal',
    };
    const shared = {
      _id: new ObjectId(),
      ...view,
      snippetType: 'view',
      readACL: [reader],
      updateACL: [reader],
    };
    await testdb
      .connector!.db.collection('Basesnippet')
      .insertMany([legacy, shared]);
    const path = '/views/' + legacy._id;
    await client.get(path).set(alice).expect(404);
    await client.get('/views/count').set(bob).expect(200, {count: 1});
    await client
      .patch('/views/' + shared._id)
      .set(bob)
      .send({description: 'saved'})
      .expect(204);
    await client.get(path).set(admin).expect(200);
    await client
      .patch(path)
      .set(admin)
      .send({readACL: [owner], updateACL: [owner], deleteACL: [owner]})
      .expect(204);
    const saved = await client.get(path).set(alice).expect(200);
    expect(saved.body.ownerGroup).to.eql('alice');
    await client
      .patch(path)
      .set(alice)
      .send({description: 'restored'})
      .expect(204);
    await client.get(path).set(bob).expect(404);
  });
});

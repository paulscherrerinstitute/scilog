import {expect} from '@loopback/testlab';
import {TokenService} from '@loopback/authentication';
import {RestApplication} from '@loopback/rest';
import {TokenServiceBindings} from '@loopback/authentication-jwt';
import {MongoClient} from 'mongodb';
import {EventEmitter} from 'events';
import sinon from 'sinon';
import {SciLogDbApplication} from '../../application';
import {startWebsocket} from '../../utils/websocket';

it('stops upgraded WebSocket connections, Mongo stream and client with the application', async () => {
  const app = new RestApplication({rest: {port: 0, host: '127.0.0.1'}});
  const stream = Object.assign(new EventEmitter(), {
    close: sinon.stub().resolves(),
  });
  const client = {
    db: () => ({collection: () => ({watch: () => stream})}),
    close: sinon.stub().resolves(),
  };
  const connect = sinon
    .stub(MongoClient, 'connect')
    .resolves(client as unknown as MongoClient);
  app
    .bind(TokenServiceBindings.TOKEN_SERVICE)
    .to({verifyToken: async () => ({roles: []})} as unknown as TokenService);
  app.bind('datasources.mongo').to({settings: {url: 'mock', database: 'mock'}});
  let socket: ReturnType<typeof createSocket> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  function createSocket(url: string) {
    const WebSocket = require('ws');
    return new WebSocket(url);
  }
  try {
    await app.start();
    await startWebsocket(app as unknown as SciLogDbApplication);
    socket = createSocket(app.restServer.url!.replace('http:', 'ws:'));
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve());
      socket.once('error', reject);
    });
    const closed = new Promise<void>(resolve =>
      socket.once('close', () => resolve()),
    );
    await Promise.race([
      app.stop(),
      new Promise<never>((_, reject) => {
        deadline = setTimeout(
          () =>
            reject(new Error('Application shutdown waited on its WebSocket')),
          2000,
        );
      }),
    ]);
    await closed;
    expect(stream.close.calledOnce).to.equal(true);
    expect(client.close.calledOnce).to.equal(true);
  } finally {
    clearTimeout(deadline);
    socket?.terminate();
    await app.stop();
    connect.restore();
  }
}).timeout(5000);

it('continues delivering after a lookup failure and ignores cyclic parents and control events', async () => {
  const app = new RestApplication({rest: {port: 0, host: '127.0.0.1'}});
  const stream = Object.assign(new EventEmitter(), {
    close: sinon.stub().resolves(),
  });
  const ObjectId = require('mongodb').ObjectId;
  const bookId = new ObjectId();
  const cyclicId = new ObjectId();
  const findOne = sinon.stub().callsFake(async ({_id}) => {
    if (String(_id) === String(cyclicId))
      return {_id: cyclicId, parentId: String(cyclicId)};
    return {_id: bookId, snippetType: 'logbook', readACL: ['group']};
  });
  findOne.onFirstCall().rejects(new Error('temporary lookup failure'));
  const client = {
    db: () => ({collection: () => ({watch: () => stream, findOne})}),
    close: sinon.stub().resolves(),
  };
  const connect = sinon
    .stub(MongoClient, 'connect')
    .resolves(client as unknown as MongoClient);
  const logged = sinon.stub(console, 'error');
  let authenticated!: () => void;
  const verified = new Promise<void>(resolve => {
    authenticated = resolve;
  });
  app.bind(TokenServiceBindings.TOKEN_SERVICE).to({
    verifyToken: async () => {
      authenticated();
      return {roles: ['group']};
    },
  } as unknown as TokenService);
  app.bind('datasources.mongo').to({settings: {url: 'mock', database: 'mock'}});
  const WebSocket = require('ws');
  let socket: InstanceType<typeof WebSocket> | undefined;
  try {
    await app.start();
    await startWebsocket(app as unknown as SciLogDbApplication);
    socket = new WebSocket(app.restServer.url!.replace('http:', 'ws:'));
    await new Promise<void>((resolve, reject) => {
      socket.once('open', resolve);
      socket.once('error', reject);
    });
    const receive = () =>
      new Promise<void>(resolve => socket.once('message', () => resolve()));
    let acknowledged = receive();
    const token = require('jsonwebtoken').sign(
      {exp: Math.floor(Date.now() / 1000) + 3600},
      'test',
    );
    socket.send(
      JSON.stringify({type: 'authenticate', token: token, version: 1}),
    );
    await acknowledged;
    await verified;
    acknowledged = receive();
    socket.send(
      JSON.stringify({
        type: 'subscribe',
        subscriptionId: 'channel',
        logbookId: String(bookId),
      }),
    );
    await acknowledged;
    const change = {
      operationType: 'insert',
      documentKey: {_id: bookId},
      fullDocument: {_id: bookId},
    };
    stream.emit('change', change);
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(logged.calledWith('Failed to deliver live update')).to.equal(true);
    stream.emit('change', {operationType: 'invalidate'});
    stream.emit('change', {...change, documentKey: {_id: cyclicId}});
    await new Promise<void>(resolve => setImmediate(resolve));
    const received = new Promise<string>(resolve =>
      socket.once('message', (data: Buffer) => resolve(String(data))),
    );
    stream.emit('change', change);
    expect(JSON.parse(await received).event.documentKey._id).to.equal(
      String(bookId),
    );
    expect(findOne.callCount).to.equal(4);
  } finally {
    socket?.terminate();
    await app.stop();
    connect.restore();
    logged.restore();
  }
}).timeout(5000);

it('releases the Mongo client if application stop overtakes connection startup', async () => {
  const app = new RestApplication({rest: {port: 0, host: '127.0.0.1'}});
  let connected!: (client: MongoClient) => void;
  const connect = sinon.stub(MongoClient, 'connect').returns(
    new Promise(resolve => {
      connected = resolve;
    }),
  );
  const client = {close: sinon.stub().resolves(), db: sinon.spy()};
  app
    .bind(TokenServiceBindings.TOKEN_SERVICE)
    .to({verifyToken: async () => ({roles: []})} as unknown as TokenService);
  app.bind('datasources.mongo').to({settings: {url: 'mock', database: 'mock'}});
  try {
    await app.start();
    const starting = startWebsocket(app as unknown as SciLogDbApplication);
    await new Promise<void>(resolve => setImmediate(resolve));
    await app.stop();
    connected(client as unknown as MongoClient);
    await starting;
    expect(client.close.calledOnce).to.equal(true);
    expect(client.db.called).to.equal(false);
  } finally {
    connect.restore();
    await app.stop();
  }
}).timeout(5000);

it('uses the database in the MongoDB URL when no separate database is configured', async () => {
  const app = new RestApplication({rest: {port: 0, host: '127.0.0.1'}});
  const url = 'mongodb://127.0.0.1/database-from-url';
  const stream = Object.assign(new EventEmitter(), {
    close: sinon.stub().resolves(),
  });
  const database = sinon
    .stub()
    .returns({collection: () => ({watch: () => stream})});
  const client = {db: database, close: sinon.stub().resolves()};
  const connect = sinon
    .stub(MongoClient, 'connect')
    .resolves(client as unknown as MongoClient);
  app
    .bind(TokenServiceBindings.TOKEN_SERVICE)
    .to({verifyToken: async () => ({roles: []})} as unknown as TokenService);
  app.bind('datasources.mongo').to({settings: {url}});
  try {
    await app.start();
    await startWebsocket(app as unknown as SciLogDbApplication);
    expect(database.calledOnceWithExactly(undefined)).to.equal(true);
    expect(new MongoClient(url).db().databaseName).to.equal(
      'database-from-url',
    );
  } finally {
    await app.stop();
    connect.restore();
  }
}).timeout(5000);

it('does not start resources when shutdown overtakes token-service resolution', async () => {
  const app = new RestApplication({rest: {port: 0, host: '127.0.0.1'}});
  let completeLookup!: (service: TokenService) => void;
  const lookup = new Promise<TokenService>(resolve => {
    completeLookup = resolve;
  });
  const tokenService = {
    verifyToken: async () => ({roles: []}),
  } as unknown as TokenService;
  const client = {close: sinon.stub().resolves(), db: sinon.spy()};
  const connect = sinon
    .stub(MongoClient, 'connect')
    .resolves(client as unknown as MongoClient);
  app.bind(TokenServiceBindings.TOKEN_SERVICE).toDynamicValue(() => lookup);
  app.bind('datasources.mongo').to({settings: {url: 'mock', database: 'mock'}});
  let starting: Promise<void> | undefined;
  try {
    await app.start();
    starting = startWebsocket(app as unknown as SciLogDbApplication);
    await new Promise<void>(resolve => setImmediate(resolve));
    await app.stop();
    completeLookup(tokenService);
    await starting;
    expect(connect.called).to.equal(false);
    expect(client.db.called).to.equal(false);
  } finally {
    completeLookup(tokenService);
    await starting;
    await app.stop();
    connect.restore();
  }
}).timeout(5000);

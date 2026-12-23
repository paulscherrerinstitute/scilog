import {TokenService} from '@loopback/authentication';
import {securityId} from '@loopback/security';
import {expect} from '@loopback/testlab';
import {ChangeStreamDocument, Collection, ObjectId} from 'mongodb';
import sinon from 'sinon';
import {Basesnippet} from '../../models';
import {WebsocketChangeDispatcher} from '../../utils/websocket-changes';
import {WebsocketServerMessage} from '../../utils/websocket-protocol';
import {
  WebsocketContainer,
  WebsocketSession,
} from '../../utils/websocket-subscriptions';

const jwt = require('jsonwebtoken');

describe('WebSocket change delivery registration boundary', () => {
  const bookId = new ObjectId();
  const book = {_id: bookId, snippetType: 'logbook', readACL: ['group']};
  const user = {[securityId]: 'user', roles: ['group']};
  const change = {
    operationType: 'insert',
    documentKey: {_id: bookId},
    fullDocument: book,
  } as unknown as ChangeStreamDocument<Basesnippet>;
  let registry: WebsocketContainer;
  let sessions: WebsocketSession[];
  let findOne: sinon.SinonStub;
  let dispatcher: WebsocketChangeDispatcher;

  async function subscribe(roles = user.roles) {
    const sent: WebsocketServerMessage[] = [];
    const session = new WebsocketSession(
      {
        readyState: 1,
        send: message => sent.push(JSON.parse(message)),
        close: sinon.spy(),
      },
      {verifyToken: async () => ({...user, roles})} as unknown as TokenService,
      registry,
    );
    sessions.push(session);
    const token = jwt.sign(
      {exp: Math.floor(Date.now() / 1000) + 3600},
      'test-secret',
    );
    await session.handleMessage(
      JSON.stringify({type: 'authenticate', token, version: 2}),
    );
    await register(session);
    return {session, sent};
  }

  async function register(session: WebsocketSession) {
    await session.handleMessage(
      JSON.stringify({
        type: 'subscribe',
        subscriptionId: 'one',
        logbookId: String(bookId),
      }),
    );
  }

  function holdLookup(): () => void {
    let resolve!: (document: typeof book) => void;
    findOne.onFirstCall().returns(
      new Promise<typeof book>(finish => {
        resolve = finish;
      }),
    );
    return () => resolve(book);
  }

  beforeEach(() => {
    registry = Object.create(null);
    sessions = [];
    findOne = sinon.stub().resolves(book);
    dispatcher = new WebsocketChangeDispatcher(
      {findOne} as unknown as Collection<Basesnippet>,
      registry,
    );
  });

  afterEach(() => {
    dispatcher.stop();
    sessions.forEach(session => session.close());
  });

  for (const operationType of ['insert', 'update', 'replace'] as const) {
    for (const readACL of [['group'], [], undefined]) {
      it(`authorizes ${operationType} notifications with readACL ${JSON.stringify(readACL)}`, async () => {
        const admin = await subscribe(['admin', 'any-authenticated-user']);
        const member = await subscribe(['group']);
        const outsider = await subscribe(['other-group']);
        const document = {
          _id: new ObjectId(),
          parentId: String(bookId),
          snippetType: 'paragraph',
          readACL,
        };
        findOne.callsFake(async ({_id}) =>
          String(_id) === String(bookId) ? book : document,
        );
        await dispatcher.deliver({
          operationType,
          documentKey: {_id: document._id},
          ...(operationType === 'update'
            ? {
                updateDescription: {
                  updatedFields: {textcontent: 'updated'},
                  removedFields: [],
                },
              }
            : {fullDocument: {...document}}),
        } as unknown as ChangeStreamDocument<Basesnippet>);

        const notifications = admin.sent.filter(
          frame => frame.type === 'notification',
        );
        expect(notifications).to.have.length(1);
        expect(notifications[0]).to.containDeep({
          subscriptionId: 'one',
          event: {operationType, documentKey: {_id: String(document._id)}},
        });
        expect(
          member.sent.filter(frame => frame.type === 'notification'),
        ).to.have.length(readACL?.length ? 1 : 0);
        expect(outsider.sent.map(frame => frame.type)).to.eql([
          'authenticated',
          'joined',
        ]);
      });
    }
  }

  it('still applies content filters to admin subscriptions', async () => {
    const admin = await subscribe(['admin']);
    await admin.session.handleMessage(
      JSON.stringify({
        type: 'subscribe',
        subscriptionId: 'one',
        logbookId: String(bookId),
        config: {
          filter: {tagConditions: [{mode: 'any' as const, tags: ['selected']}]},
        },
      }),
    );
    await dispatcher.deliver(change);
    expect(admin.sent.map(frame => frame.type)).to.eql([
      'authenticated',
      'joined',
      'joined',
    ]);
  });

  it('does not deliver pending updates after an admin session closes', async () => {
    const admin = await subscribe(['admin']);
    const finishLookup = holdLookup();
    const pending = dispatcher.deliver(change);
    admin.session.close();
    finishLookup();
    await pending;
    expect(admin.sent.map(frame => frame.type)).to.eql([
      'authenticated',
      'joined',
    ]);
  });

  it('excludes subscribers registered during a change lookup, but delivers later changes', async () => {
    const existing = await subscribe();
    const finishLookup = holdLookup();
    const pending = dispatcher.deliver(change);
    expect(findOne.calledOnce).to.equal(true);
    const late = await subscribe();
    finishLookup();
    await pending;

    expect(existing.sent.map(frame => frame.type)).to.eql([
      'authenticated',
      'joined',
      'notification',
    ]);
    expect(late.sent.map(frame => frame.type)).to.eql([
      'authenticated',
      'joined',
    ]);

    await dispatcher.deliver(change);
    expect(late.sent.map(frame => frame.type)).to.eql([
      'authenticated',
      'joined',
      'notification',
    ]);
  });

  it('excludes replacement registrations while preserving another connection using the same ID', async () => {
    const replaced = await subscribe();
    const unaffected = await subscribe();
    const finishLookup = holdLookup();
    const pending = dispatcher.deliver(change);
    await register(replaced.session);
    finishLookup();
    await pending;

    expect(replaced.sent.map(frame => frame.type)).to.eql([
      'authenticated',
      'joined',
      'joined',
    ]);
    expect(unaffected.sent.map(frame => frame.type)).to.eql([
      'authenticated',
      'joined',
      'notification',
    ]);
  });

  it('does not deliver pending changes to a registration removed during lookup', async () => {
    const removed = await subscribe();
    const unaffected = await subscribe();
    const finishLookup = holdLookup();
    const pending = dispatcher.deliver(change);
    await removed.session.handleMessage(
      JSON.stringify({type: 'unsubscribe', subscriptionId: 'one'}),
    );
    finishLookup();
    await pending;

    expect(removed.sent.map(frame => frame.type)).to.eql([
      'authenticated',
      'joined',
      'unsubscribed',
    ]);
    expect(unaffected.sent.map(frame => frame.type)).to.eql([
      'authenticated',
      'joined',
      'notification',
    ]);
  });
  it('delivers replacements that stop matching content filters, while still filtering inserts', async () => {
    const subscriber = await subscribe();
    await subscriber.session.handleMessage(
      JSON.stringify({
        type: 'subscribe',
        subscriptionId: 'one',
        logbookId: String(bookId),
        config: {
          filter: {
            tagConditions: [{mode: 'any' as const, tags: ['old']}],
            snippetType: ['paragraph'],
          },
        },
      }),
    );
    subscriber.sent.length = 0;
    const document = {
      _id: new ObjectId(),
      parentId: String(bookId),
      snippetType: 'task',
      tags: ['new'],
      readACL: ['group'],
    };
    findOne.callsFake(async ({_id}) =>
      String(_id) === String(bookId) ? book : document,
    );
    const event = {documentKey: {_id: document._id}, fullDocument: document};
    await dispatcher.deliver({
      ...event,
      operationType: 'insert',
    } as unknown as ChangeStreamDocument<Basesnippet>);
    expect(subscriber.sent).to.eql([]);
    await dispatcher.deliver({
      ...event,
      operationType: 'replace',
    } as unknown as ChangeStreamDocument<Basesnippet>);
    expect(subscriber.sent.map(frame => frame.type)).to.eql(['notification']);
  });
});

import {TokenService} from '@loopback/authentication';
import {securityId} from '@loopback/security';
import {expect} from '@loopback/testlab';
import sinon from 'sinon';
import {
  WebsocketContainer,
  WebsocketSession,
} from '../../utils/websocket-subscriptions';

const jwt = require('jsonwebtoken');

describe('Websocket session', () => {
  let registry: WebsocketContainer;
  let clock: sinon.SinonFakeTimers;
  let verify: sinon.SinonStub;
  let sessions: WebsocketSession[];
  const user = {[securityId]: 'user', roles: ['group']};
  const token = (seconds = 3600): string =>
    jwt.sign({exp: Math.floor(Date.now() / 1000) + seconds}, 'test-secret');
  const frame = (message: object): string => JSON.stringify(message);
  const connection = () => {
    const sent: object[] = [];
    const socket = {
      readyState: 1,
      send: (message: string) => sent.push(JSON.parse(message)),
      close: sinon.spy(),
    };
    const session = new WebsocketSession(
      socket,
      {verifyToken: verify} as unknown as TokenService,
      registry,
    );
    sessions.push(session);
    return {socket, session, sent};
  };
  const authenticate = async (session: WebsocketSession) =>
    session.handleMessage(
      frame({type: 'authenticate', token: token(), version: 2}),
    );
  const subscribe = async (
    session: WebsocketSession,
    id = 'one',
    book = 'book',
    config?: object,
  ) =>
    session.handleMessage(
      frame({type: 'subscribe', subscriptionId: id, logbookId: book, config}),
    );

  beforeEach(() => {
    registry = Object.create(null);
    sessions = [];
    clock = sinon.useFakeTimers({now: Date.now()});
    verify = sinon.stub().resolves(user);
  });
  afterEach(() => {
    sessions.forEach(session => session.close());
    clock.restore();
  });

  it('authenticates once and registers independently addressed logbooks', async () => {
    const {session, sent} = connection();
    await authenticate(session);
    await subscribe(session);
    await subscribe(session, 'two', 'other', {
      filter: {tagConditions: [{mode: 'any' as const, tags: ['tag']}]},
    });
    expect(verify.callCount).to.equal(1);
    expect(sent).to.eql([
      {type: 'authenticated', version: 2},
      {subscriptionId: 'one', type: 'joined', logbookId: 'book'},
      {subscriptionId: 'two', type: 'joined', logbookId: 'other'},
    ]);
    expect(registry.book[0].config).to.eql({filter: {}});
    expect(registry.other[0].config).to.eql({
      filter: {tagConditions: [{mode: 'any' as const, tags: ['tag']}]},
    });
  });

  it('replaces the same ID without accumulating duplicate delivery', async () => {
    const {session} = connection();
    await authenticate(session);
    await subscribe(session);
    await subscribe(session, 'one', 'other');
    expect(Object.keys(registry)).to.eql(['other']);
    await subscribe(session, 'one', 'other', {
      filter: {tagConditions: [{mode: 'any' as const, tags: ['new']}]},
    });
    expect(registry.other).to.have.length(1);
    expect(registry.other[0].config).to.eql({
      filter: {tagConditions: [{mode: 'any' as const, tags: ['new']}]},
    });
  });

  it('does not confuse the same subscription ID on separate connections', async () => {
    const first = connection(),
      second = connection();
    await authenticate(first.session);
    await authenticate(second.session);
    await subscribe(first.session);
    await subscribe(second.session);
    await first.session.handleMessage(
      frame({type: 'unsubscribe', subscriptionId: 'one'}),
    );
    expect(registry.book).to.have.length(1);
    expect(registry.book[0].ws).to.equal(second.socket);
    await first.session.handleMessage(
      frame({type: 'unsubscribe', subscriptionId: 'one'}),
    );
    expect(first.sent[first.sent.length - 1]).to.eql({
      subscriptionId: 'one',
      type: 'unsubscribed',
    });
  });

  it('rejects subscriptions before authentication', async () => {
    const {session, socket, sent} = connection();
    await subscribe(session);
    expect(Object.keys(registry)).to.eql([]);
    expect(sent[0]).to.containEql({code: 'AUTHENTICATION_FAILED'});
    expect(socket.close.calledWith(1008)).to.equal(true);
  });

  it('rejects the old join protocol and closes the connection', async () => {
    const {session, socket, sent} = connection();
    await session.handleMessage(frame({join: 'book', token: token()}));
    expect(sent[0]).to.containEql({code: 'PROTOCOL_MISMATCH'});
    expect(socket.close.calledWith(1002)).to.equal(true);
    expect(verify.called).to.equal(false);
  });

  it('keeps healthy subscriptions after an invalid addressed request', async () => {
    const {session, socket, sent} = connection();
    await authenticate(session);
    await subscribe(session);
    await subscribe(session, 'bad', 'book', {
      filter: {tagConditions: [{mode: 'any' as const, tags: [3]}]},
    });
    expect(registry.book).to.have.length(1);
    expect(sent[sent.length - 1]).to.containEql({
      code: 'INVALID_SUBSCRIPTION',
      subscriptionId: 'bad',
    });
    expect(socket.close.called).to.equal(false);
  });

  it('expires the entire session and removes all logbook registrations', async () => {
    const {session, socket, sent} = connection();
    await session.handleMessage(
      frame({type: 'authenticate', token: token(2), version: 2}),
    );
    await subscribe(session);
    await subscribe(session, 'two', 'other');
    clock.tick(2001);
    expect(Object.keys(registry)).to.eql([]);
    expect(session.isAuthenticated()).to.equal(false);
    expect(socket.close.calledWith(1008)).to.equal(true);
    expect(sent[sent.length - 1]).to.containEql({
      code: 'AUTHENTICATION_FAILED',
    });
  });

  it('does not overflow the timer for a distant expiry', async () => {
    const {session} = connection();
    await session.handleMessage(
      frame({type: 'authenticate', token: token(4_000_000), version: 2}),
    );
    clock.tick(2_147_483_647);
    expect(session.isAuthenticated()).to.equal(true);
    clock.tick(4_000_000_001 - 2_147_483_647);
    expect(session.isAuthenticated()).to.equal(false);
  });

  it('rejects malformed roles and tokens without expiry', async () => {
    const first = connection();
    verify.resolves({[securityId]: 'user', roles: 'group'});
    await authenticate(first.session);
    expect(first.session.isAuthenticated()).to.equal(false);
    verify.resolves(user);
    const second = connection();
    await second.session.handleMessage(
      frame({type: 'authenticate', token: jwt.sign({}, 'secret'), version: 2}),
    );
    expect(second.session.isAuthenticated()).to.equal(false);
  });

  it('cannot revive a closed session after delayed authentication', async () => {
    let finish!: (value: typeof user) => void;
    verify.returns(new Promise(resolve => (finish = resolve)));
    const {session, sent} = connection();
    const pending = authenticate(session);
    session.close();
    finish(user);
    await pending;
    expect(sent).to.eql([]);
    expect(clock.countTimers()).to.equal(0);
  });

  it('invalidates pending authentication when a newer attempt starts', async () => {
    let finish!: (value: typeof user) => void;
    verify.onFirstCall().returns(new Promise(resolve => (finish = resolve)));
    const {session, sent} = connection();
    const pending = authenticate(session);
    await authenticate(session);
    await subscribe(session);
    finish(user);
    await pending;
    expect(
      sent.filter(
        message => 'type' in message && message.type === 'authenticated',
      ),
    ).to.have.length(1);
    expect(registry.book).to.have.length(1);
  });

  it('removes existing subscriptions immediately when reauthentication begins', async () => {
    const {session} = connection();
    await authenticate(session);
    await subscribe(session);
    verify.rejects(new Error('rejected'));
    await authenticate(session);
    expect(Object.keys(registry)).to.eql([]);
  });

  it('owns prototype-shaped identifiers without changing object prototypes', async () => {
    const {session} = connection();
    await authenticate(session);
    await subscribe(session, '__proto__', '__proto__');
    expect(registry.__proto__).to.have.length(1);
    session.close();
    expect(Object.keys(registry)).to.eql([]);
  });
});

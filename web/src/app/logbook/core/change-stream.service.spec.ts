import { TestBed } from '@angular/core/testing';
import { DOCUMENT } from '@angular/common';
import { AuthSessionService } from '../../core/auth-services/auth-session.service';
import { Subscription } from 'rxjs';
import { SnackbarService } from '@shared/snackbar.service';
import { ServerSettingsService } from '@shared/config/server-settings.service';
import { WidgetItemConfig } from '@model/config';
import {
  ChangeStreamService,
  SubscriptionCallbacks,
  WebSocketSubscriptionError,
} from './change-stream.service';

class TestSocket {
  static instances: TestSocket[] = [];
  readyState = 0;
  onopen: () => void;
  onmessage: (event: { data: string }) => void;
  onclose: (event: { wasClean: boolean }) => void;
  onerror: (event: Error) => void;
  send = vi.fn().mockName('send');
  close = vi
    .fn()
    .mockName('close')
    .mockImplementation(() => this.serverClose());

  constructor() {
    TestSocket.instances.push(this);
  }
  open() {
    this.readyState = 1;
    this.onopen();
  }
  receive(message: object) {
    this.onmessage({ data: JSON.stringify(message) });
  }
  serverClose(wasClean = true) {
    this.readyState = 3;
    this.onclose?.({ wasClean });
  }
  fail() {
    this.readyState = 3;
    this.onerror(new Error('network unavailable'));
  }
}

type Join = {
  type: 'subscribe';
  subscriptionId: string;
  logbookId: string;
  config: WidgetItemConfig;
};
const messages = (socket: TestSocket) => socket.send.mock.calls.map(([data]) => JSON.parse(data));
const joins = (socket: TestSocket): Join[] =>
  messages(socket).filter((message) => message.type === 'subscribe');
const authenticate = (socket = TestSocket.instances.at(-1)): TestSocket => {
  socket.open();
  socket.receive({ type: 'authenticated', version: 1 });
  return socket;
};
const acknowledge = (socket: TestSocket, join: Join) =>
  socket.receive({
    type: 'joined',
    subscriptionId: join.subscriptionId,
    logbookId: join.logbookId,
  });
const event = (subscriptionId: string, id = 'entry') => ({
  type: 'notification',
  subscriptionId,
  event: {
    documentKey: { _id: id },
    operationType: 'insert',
    fullDocument: { _id: id, content: 'New entry' },
  },
});

describe('ChangeStreamService shared connection', () => {
  let service: ChangeStreamService;
  let session: AuthSessionService;
  let originalSocket: typeof WebSocket;
  let snackbar: Record<string, ReturnType<typeof vi.fn>>;
  let subscriptions: Subscription[];
  let previousToken: string | null;
  let previousSession: string | null;
  let events: EventTarget & { localStorage: Storage };
  let page: EventTarget & { visibilityState: string };
  let visibilityListener: EventListenerOrEventListenerObject;
  let reload: ReturnType<typeof vi.fn>;
  const firstConfig = { filter: { snippetType: ['task'] } } as WidgetItemConfig;
  const secondConfig = { filter: { tags: ['alignment'] } } as WidgetItemConfig;
  const run = (body: () => void | Promise<void>) => async () => {
    try {
      await body();
    } finally {
      subscriptions.forEach((subscription) => subscription.unsubscribe());
      TestBed.resetTestingModule();
    }
  };
  const subscribe = (
    id = 'book-a',
    config = firstConfig,
    callbacks: SubscriptionCallbacks = {},
    next = vi.fn().mockName('next'),
    error = vi.fn().mockName('error'),
  ) => {
    const subscription = service.getNotification(id, config, callbacks).subscribe({ next, error });
    subscriptions.push(subscription);
    return subscription;
  };

  beforeEach(() => {
    subscriptions = [];
    TestSocket.instances = [];
    originalSocket = globalThis.WebSocket;
    previousToken = localStorage.getItem('id_token');
    previousSession = localStorage.getItem('id_session');
    localStorage.setItem('id_token', 'session-token');
    globalThis.WebSocket = TestSocket as unknown as typeof WebSocket;
    snackbar = {
      showServerMessage: vi.fn(),
      hideServerMessage: vi.fn(),
      showSnackbarMessage: vi.fn(),
      showProtocolMismatchMessage: vi.fn(),
    };
    events = Object.assign(new EventTarget(), { localStorage });
    reload = vi.fn().mockName('reload');
    page = Object.assign(new EventTarget(), {
      visibilityState: 'visible',
      location: { reload },
      defaultView: events,
    });
    const addListener = vi.spyOn(page, 'addEventListener');
    TestBed.configureTestingModule({
      teardown: { destroyAfterEach: true },
      providers: [
        { provide: DOCUMENT, useValue: page },
        { provide: SnackbarService, useValue: snackbar },
        {
          provide: ServerSettingsService,
          useValue: { getSocketAddress: () => 'ws://test.invalid' },
        },
      ],
    });
    service = TestBed.inject(ChangeStreamService);
    visibilityListener = addListener.mock.calls.find(([type]) => type === 'visibilitychange')[1];
    session = TestBed.inject(AuthSessionService);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    globalThis.WebSocket = originalSocket;
    if (previousToken === null) localStorage.removeItem('id_token');
    else localStorage.setItem('id_token', previousToken);
    if (previousSession === null) localStorage.removeItem('id_session');
    else localStorage.setItem('id_session', previousSession);
  });

  it(
    'opens lazily and authenticates one socket for independent observers',
    run(() => {
      expect(TestSocket.instances).toHaveLength(0);
      subscribe();
      subscribe('book-b', secondConfig);
      subscribe('book-a', secondConfig);
      expect(TestSocket.instances).toHaveLength(1);
      const socket = TestSocket.instances[0];
      socket.open();
      expect(messages(socket)).toEqual([
        { type: 'authenticate', token: 'session-token', version: 1 },
      ]);
      socket.receive({ type: 'ping' });
      expect(joins(socket)).toEqual([]);
      socket.receive({ type: 'authenticated', version: 1 });
      expect(joins(socket).map((join) => [join.logbookId, join.config])).toEqual([
        ['book-a', firstConfig],
        ['book-b', secondConfig],
        ['book-a', secondConfig],
      ]);
      expect(new Set(joins(socket).map((join) => join.subscriptionId)).size).toBe(3);
      socket.receive({ type: 'authenticated', version: 1 });
      expect(joins(socket)).toHaveLength(3);
    }),
  );

  it(
    'routes only acknowledged events to their own subscription',
    run(() => {
      const a = vi.fn().mockName('a'),
        b = vi.fn().mockName('b');
      subscribe('book-a', firstConfig, {}, a);
      subscribe('book-a', secondConfig, {}, b);
      const socket = authenticate(),
        [first, second] = joins(socket);
      socket.receive(event(first.subscriptionId));
      expect(a).not.toHaveBeenCalled();
      acknowledge(socket, first);
      acknowledge(socket, second);
      socket.receive(event(first.subscriptionId));
      socket.receive(event(second.subscriptionId, 'other'));
      socket.receive(event('unknown'));
      expect(a).toHaveBeenCalledExactlyOnceWith({
        id: 'entry',
        operationType: 'insert',
        content: { id: 'entry', content: 'New entry' },
      });
      expect(b).toHaveBeenCalledExactlyOnceWith({
        id: 'other',
        operationType: 'insert',
        content: { id: 'other', content: 'New entry' },
      });
    }),
  );

  it(
    'keeps the idle session socket and reuses it after widgets leave',
    run(() => {
      const next = vi.fn().mockName('next');
      const subscription = subscribe('book-a', firstConfig, {}, next);
      const socket = authenticate(),
        join = joins(socket)[0];
      acknowledge(socket, join);
      subscription.unsubscribe();
      expect(messages(socket)).toContainEqual({
        type: 'unsubscribe',
        subscriptionId: join.subscriptionId,
      });
      socket.receive(event(join.subscriptionId));
      expect(next).not.toHaveBeenCalled();
      expect(socket.close).not.toHaveBeenCalled();
      subscribe('book-b', secondConfig);
      expect(TestSocket.instances).toHaveLength(1);
      expect(joins(socket)).toHaveLength(2);
    }),
  );

  it(
    'does not register consumers cancelled before authentication',
    run(() => {
      subscribe().unsubscribe();
      const socket = authenticate();
      expect(joins(socket)).toEqual([]);
      expect(socket.close).not.toHaveBeenCalled();
    }),
  );

  it(
    'replaces filters over the existing socket and ignores canceled frames',
    run(() => {
      const oldNext = vi.fn().mockName('old'),
        next = vi.fn().mockName('new');
      const old = subscribe('book-a', firstConfig, {}, oldNext);
      const socket = authenticate(),
        oldJoin = joins(socket)[0];
      acknowledge(socket, oldJoin);
      old.unsubscribe();
      subscribe('book-a', secondConfig, {}, next);
      const newJoin = joins(socket)[1];
      expect(newJoin.subscriptionId).not.toBe(oldJoin.subscriptionId);
      expect(newJoin.config).toEqual(secondConfig);
      acknowledge(socket, oldJoin);
      socket.receive(event(oldJoin.subscriptionId));
      expect(oldNext).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
      acknowledge(socket, newJoin);
      socket.receive(event(newJoin.subscriptionId));
      expect(next).toHaveBeenCalledTimes(1);
      expect(TestSocket.instances).toHaveLength(1);
    }),
  );

  it(
    'restores only active subscriptions with immutable configuration',
    run(async () => {
      const config = structuredClone(firstConfig);
      subscribe('book-a', config);
      const removed = subscribe('book-b', secondConfig);
      const first = authenticate();
      joins(first).forEach((join) => acknowledge(first, join));
      config.filter.snippetType = ['paragraph'];
      first.fail();
      removed.unsubscribe();
      await vi.advanceTimersByTimeAsync(10_000);
      const second = authenticate();
      expect(joins(second)).toEqual([
        expect.objectContaining({ logbookId: 'book-a', config: firstConfig }),
      ]);
    }),
  );

  it(
    'reports readiness once per registration and recovery after acknowledgment',
    run(async () => {
      const onReady = vi.fn().mockName('ready'),
        onReconnect = vi.fn().mockName('recovered');
      subscribe('book-a', firstConfig, { onReady, onReconnect });
      const first = authenticate(),
        join = joins(first)[0];
      first.receive({ type: 'joined', subscriptionId: join.subscriptionId, logbookId: 'wrong' });
      expect(onReady).not.toHaveBeenCalled();
      acknowledge(first, join);
      acknowledge(first, join);
      expect(onReady).toHaveBeenCalledTimes(1);
      expect(onReconnect).not.toHaveBeenCalled();
      first.fail();
      await vi.advanceTimersByTimeAsync(10_000);
      const second = authenticate();
      expect(onReconnect).not.toHaveBeenCalled();
      acknowledge(second, joins(second)[0]);
      expect(onReady).toHaveBeenCalledTimes(2);
      expect(onReconnect).toHaveBeenCalledTimes(1);
    }),
  );

  it(
    'does not report recovery after readiness synchronously interrupts the connection',
    run(async () => {
      let interrupt = false;
      const onReconnect = vi.fn().mockName('recovered');
      subscribe('book-a', firstConfig, {
        onReady: () => {
          if (interrupt) TestSocket.instances.at(-1).fail();
        },
        onReconnect,
      });
      const first = authenticate();
      acknowledge(first, joins(first)[0]);
      first.fail();
      await vi.advanceTimersByTimeAsync(10_000);
      interrupt = true;
      const second = authenticate();
      acknowledge(second, joins(second)[0]);
      expect(onReconnect).not.toHaveBeenCalled();
    }),
  );

  it(
    'keeps the outage warning until all restored subscriptions are ready',
    run(async () => {
      subscribe();
      subscribe('book-b', secondConfig);
      const first = authenticate();
      joins(first).forEach((join) => acknowledge(first, join));
      first.fail();
      await vi.advanceTimersByTimeAsync(10_000);
      const second = authenticate(),
        [a, b] = joins(second);
      acknowledge(second, a);
      expect(snackbar.hideServerMessage).not.toHaveBeenCalled();
      acknowledge(second, b);
      expect(snackbar.hideServerMessage).toHaveBeenCalledTimes(1);
    }),
  );

  it(
    'retries a registration timeout without disrupting healthy subscriptions',
    run(async () => {
      const a = vi.fn().mockName('a'),
        b = vi.fn().mockName('b');
      subscribe('book-a', firstConfig, {}, a);
      subscribe('book-b', secondConfig, {}, b);
      const socket = authenticate(),
        [first, second] = joins(socket);
      acknowledge(socket, second);
      await vi.advanceTimersByTimeAsync(20_000);
      socket.receive({ type: 'ping' });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(messages(socket)).toContainEqual({
        type: 'unsubscribe',
        subscriptionId: first.subscriptionId,
      });
      expect(socket.close).not.toHaveBeenCalled();
      socket.receive(event(second.subscriptionId));
      expect(b).toHaveBeenCalledTimes(1);
      acknowledge(socket, first);
      socket.receive(event(first.subscriptionId));
      expect(a).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(10_000);
      const replacement = joins(socket)[2];
      expect(replacement.subscriptionId).not.toBe(first.subscriptionId);
      acknowledge(socket, replacement);
      socket.receive(event(replacement.subscriptionId));
      expect(a).toHaveBeenCalledTimes(1);
      expect(TestSocket.instances).toHaveLength(1);
    }),
  );

  it(
    'cancels pending registration retries when their consumer leaves',
    run(async () => {
      const removed = subscribe();
      subscribe('book-b', secondConfig);
      const socket = authenticate();
      acknowledge(socket, joins(socket)[1]);
      await vi.advanceTimersByTimeAsync(20_000);
      socket.receive({ type: 'ping' });
      await vi.advanceTimersByTimeAsync(10_000);
      removed.unsubscribe();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(joins(socket)).toHaveLength(2);
      expect(socket.close).not.toHaveBeenCalled();
    }),
  );

  it(
    'rejects one addressed subscription without interrupting another',
    run(() => {
      const error = vi.fn().mockName('error'),
        next = vi.fn().mockName('next');
      subscribe('book-a', firstConfig, {}, undefined, error);
      subscribe('book-b', secondConfig, {}, next);
      const socket = authenticate(),
        [a, b] = joins(socket);
      acknowledge(socket, b);
      socket.receive({
        type: 'error',
        code: 'INVALID_SUBSCRIPTION',
        message: 'Rejected',
        subscriptionId: a.subscriptionId,
      });
      expect(error).toHaveBeenCalledExactlyOnceWith(expect.any(WebSocketSubscriptionError));
      expect(socket.close).not.toHaveBeenCalled();
      socket.receive(event(b.subscriptionId));
      expect(next).toHaveBeenCalledTimes(1);
    }),
  );

  it(
    'ignores errors belonging to canceled registrations',
    run(() => {
      const old = subscribe();
      const socket = authenticate(),
        join = joins(socket)[0];
      old.unsubscribe();
      const next = vi.fn().mockName('next');
      subscribe('book-b', secondConfig, {}, next);
      const current = joins(socket)[1];
      acknowledge(socket, current);
      socket.receive({
        type: 'error',
        code: 'SUBSCRIPTION_FAILED',
        message: 'Late error',
        subscriptionId: join.subscriptionId,
      });
      socket.receive(event(current.subscriptionId));
      expect(next).toHaveBeenCalledTimes(1);
      expect(snackbar.showSnackbarMessage).not.toHaveBeenCalled();
    }),
  );

  it(
    'ends every subscription and latches rejected authentication until session replacement',
    run(async () => {
      const a = vi.fn().mockName('a'),
        b = vi.fn().mockName('b');
      subscribe('book-a', firstConfig, {}, undefined, a);
      subscribe('book-b', secondConfig, {}, undefined, b);
      const socket = authenticate();
      socket.receive({ type: 'error', code: 'AUTHENTICATION_FAILED', message: 'Token expired' });
      expect(a).toHaveBeenCalledExactlyOnceWith(expect.any(WebSocketSubscriptionError));
      expect(b).toHaveBeenCalledExactlyOnceWith(expect.any(WebSocketSubscriptionError));
      subscribe();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(TestSocket.instances).toHaveLength(1);
      session.start('new-token', 'new-session');
      subscribe();
      const replacement = authenticate();
      expect(messages(replacement)[0]).toEqual({
        type: 'authenticate',
        token: 'new-token',
        version: 1,
      });
    }),
  );

  it(
    'shows a persistent refresh message for protocol rejection without retrying',
    run(async () => {
      const error = vi.fn().mockName('error');
      subscribe('book-a', firstConfig, {}, undefined, error);
      const socket = TestSocket.instances[0];
      socket.open();
      socket.receive({ type: 'authenticated', version: 2 });
      expect(error.mock.calls.at(-1)[0].code).toBe('PROTOCOL_MISMATCH');
      expect(snackbar.showProtocolMismatchMessage).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(TestSocket.instances).toHaveLength(1);
    }),
  );

  for (const clean of [true, false])
    it(
      `reconnects after ${clean ? 'clean' : 'unclean'} closure`,
      run(async () => {
        subscribe();
        const socket = authenticate();
        socket.serverClose(clean);
        await vi.advanceTimersByTimeAsync(10_000);
        expect(TestSocket.instances).toHaveLength(2);
      }),
    );

  it(
    'times out authentication despite continuing heartbeats',
    run(async () => {
      subscribe();
      const socket = TestSocket.instances[0];
      socket.open();
      for (let i = 0; i < 3; i++) {
        await vi.advanceTimersByTimeAsync(9_000);
        socket.receive({ type: 'ping' });
      }
      await vi.advanceTimersByTimeAsync(3_000);
      expect(socket.close).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(TestSocket.instances).toHaveLength(2);
    }),
  );

  it(
    'detects initial silence and schedules only one reconnect',
    run(async () => {
      subscribe();
      subscribe('book-b', secondConfig);
      const socket = TestSocket.instances[0];
      await vi.advanceTimersByTimeAsync(30_000);
      expect(snackbar.showServerMessage).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(TestSocket.instances).toHaveLength(2);
      socket.onclose?.({ wasClean: true });
      expect(TestSocket.instances).toHaveLength(2);
    }),
  );

  it(
    'keeps a background connection and grants queued heartbeats a full interval on return',
    run(async () => {
      const next = vi.fn();
      subscribe('book-a', firstConfig, {}, next);
      const socket = authenticate();
      acknowledge(socket, joins(socket)[0]);
      page.visibilityState = 'hidden';
      page.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(120_000);
      socket.receive({ type: 'ping' });
      await vi.advanceTimersByTimeAsync(120_000);
      expect(socket.close).not.toHaveBeenCalled();
      page.visibilityState = 'visible';
      page.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(29_000);
      socket.receive({ type: 'ping' });
      socket.receive(event(joins(socket)[0].subscriptionId));
      await vi.advanceTimersByTimeAsync(1000);
      expect(next).toHaveBeenCalledTimes(1);
      expect(socket.close).not.toHaveBeenCalled();
      expect(snackbar.showServerMessage).not.toHaveBeenCalled();
      expect(TestSocket.instances).toHaveLength(1);
    }),
  );

  it(
    'ignores an overdue watchdog before visibilitychange and detects a silent socket after return',
    run(async () => {
      subscribe();
      const socket = authenticate();
      acknowledge(socket, joins(socket)[0]);
      // A browser may dispatch the overdue timer before its visibility event.
      page.visibilityState = 'hidden';
      await vi.advanceTimersByTimeAsync(120_000);
      expect(socket.close).not.toHaveBeenCalled();
      expect(snackbar.showServerMessage).not.toHaveBeenCalled();
      page.visibilityState = 'visible';
      page.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(29_999);
      expect(socket.close).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(socket.close).toHaveBeenCalledTimes(1);
      expect(snackbar.showServerMessage).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(TestSocket.instances).toHaveLength(2);
    }),
  );

  it(
    'removes the visibility listener when destroyed',
    run(async () => {
      const removeListener = vi.spyOn(page, 'removeEventListener');
      subscribe();
      const socket = authenticate();
      acknowledge(socket, joins(socket)[0]);
      TestBed.resetTestingModule();
      expect(removeListener).toHaveBeenCalledExactlyOnceWith(
        'visibilitychange',
        visibilityListener,
      );
      page.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(120_000);
      expect(TestSocket.instances).toHaveLength(1);
    }),
  );

  it(
    'uses one heartbeat watchdog for the shared connection',
    run(async () => {
      subscribe();
      subscribe('book-b', secondConfig);
      const socket = authenticate();
      joins(socket).forEach((join) => acknowledge(socket, join));
      await vi.advanceTimersByTimeAsync(20_000);
      socket.receive({ type: 'ping' });
      await vi.advanceTimersByTimeAsync(29_000);
      expect(socket.close).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1000);
      expect(socket.close).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(TestSocket.instances).toHaveLength(2);
    }),
  );

  it(
    'maintains the session connection while idle, then closes it on logout',
    run(async () => {
      const subscription = subscribe();
      const socket = authenticate();
      subscription.unsubscribe();
      session.end();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(socket.close).toHaveBeenCalledTimes(1);
      expect(TestSocket.instances).toHaveLength(1);
    }),
  );

  it(
    'keeps an idle connection alive through heartbeats and reuses it for a returning widget',
    run(async () => {
      const subscription = subscribe();
      const socket = authenticate();
      acknowledge(socket, joins(socket)[0]);
      subscription.unsubscribe();
      for (let i = 0; i < 6; i++) {
        await vi.advanceTimersByTimeAsync(10_000);
        socket.receive({ type: 'ping' });
      }
      expect(socket.close).not.toHaveBeenCalled();
      expect(snackbar.showServerMessage).not.toHaveBeenCalled();
      const next = vi.fn();
      subscribe('book-b', secondConfig, {}, next);
      const join = joins(socket)[1];
      acknowledge(socket, join);
      socket.receive(event(join.subscriptionId));
      expect(next).toHaveBeenCalledTimes(1);
      expect(TestSocket.instances).toHaveLength(1);
    }),
  );

  it(
    'reconnects an idle session without restoring canceled subscriptions',
    run(async () => {
      const subscription = subscribe();
      const socket = authenticate();
      subscription.unsubscribe();
      socket.fail();
      await vi.advanceTimersByTimeAsync(10_000);
      const replacement = authenticate();
      expect(joins(replacement)).toEqual([]);
    }),
  );

  it(
    'clears the outage warning only when the last live channel leaves',
    run(() => {
      const first = subscribe();
      const second = subscribe('book-b', secondConfig);
      const socket = authenticate();
      socket.fail();
      expect(snackbar.showServerMessage).toHaveBeenCalledTimes(1);
      first.unsubscribe();
      expect(snackbar.hideServerMessage).not.toHaveBeenCalled();
      second.unsubscribe();
      expect(snackbar.hideServerMessage).toHaveBeenCalledExactlyOnceWith(expect.any(Symbol), false);
    }),
  );

  it(
    'keeps idle outages and recoveries silent while continuing to reconnect',
    run(async () => {
      const subscription = subscribe();
      const socket = authenticate();
      subscription.unsubscribe();
      socket.fail();
      expect(snackbar.showServerMessage).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(10_000);
      const replacement = authenticate();
      expect(joins(replacement)).toEqual([]);
      expect(snackbar.hideServerMessage).not.toHaveBeenCalled();
      expect(snackbar.showSnackbarMessage).not.toHaveBeenCalled();
    }),
  );

  it(
    'does not announce recovery after the last channel left during an outage',
    run(async () => {
      const subscription = subscribe();
      const socket = authenticate();
      socket.fail();
      subscription.unsubscribe();
      snackbar.hideServerMessage.mockClear();
      await vi.advanceTimersByTimeAsync(10_000);
      authenticate();
      expect(snackbar.hideServerMessage).not.toHaveBeenCalled();
    }),
  );

  it(
    'warns a new live channel that joins during an idle reconnect delay',
    run(() => {
      const subscription = subscribe();
      const socket = authenticate();
      subscription.unsubscribe();
      socket.fail();
      expect(snackbar.showServerMessage).not.toHaveBeenCalled();
      subscribe();
      expect(snackbar.showServerMessage).toHaveBeenCalledTimes(1);
    }),
  );

  for (const code of ['AUTHENTICATION_FAILED', 'PROTOCOL_MISMATCH'] as const)
    it(
      `keeps idle ${code} silent and reports it when a live widget returns`,
      run(async () => {
        const subscription = subscribe();
        const socket = authenticate();
        subscription.unsubscribe();
        socket.receive({ type: 'error', code, message: 'Session rejected' });
        expect(snackbar.showSnackbarMessage).not.toHaveBeenCalled();
        expect(snackbar.showProtocolMismatchMessage).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(120_000);
        expect(TestSocket.instances).toHaveLength(1);
        const error = vi.fn();
        subscribe('book-a', firstConfig, {}, undefined, error);
        expect(error).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ code }));
        if (code === 'PROTOCOL_MISMATCH')
          expect(snackbar.showProtocolMismatchMessage).toHaveBeenCalledTimes(1);
        else
          expect(snackbar.showSnackbarMessage).toHaveBeenCalledExactlyOnceWith(
            'Live updates unavailable: Session rejected',
            'warning',
          );
      }),
    );

  it(
    'completes old observers and cancels pending retries on session replacement',
    run(async () => {
      const subscription = subscribe();
      const socket = authenticate();
      socket.fail();
      session.start('new-token', 'new-session');
      expect(subscription.closed).toBe(true);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(TestSocket.instances).toHaveLength(1);
      subscribe();
      const replacement = authenticate();
      expect(messages(replacement)[0]).toEqual({
        type: 'authenticate',
        token: 'new-token',
        version: 1,
      });
    }),
  );

  it(
    'closes active subscriptions before reloading after cross-tab logout',
    run(() => {
      const subscription = subscribe();
      const socket = authenticate();
      localStorage.removeItem('id_token');
      events.dispatchEvent(new StorageEvent('storage', { key: 'id_token' }));
      expect(subscription.closed).toBe(true);
      expect(socket.close).toHaveBeenCalledTimes(1);
      expect(reload).toHaveBeenCalledTimes(1);
    }),
  );

  it(
    'detects silent token replacement before opening a new connection',
    run(() => {
      const old = subscribe();
      const socket = authenticate();
      localStorage.setItem('id_token', 'replacement');
      subscribe();
      expect(old.closed).toBe(true);
      expect(socket.close).toHaveBeenCalledTimes(1);
      expect(TestSocket.instances).toHaveLength(2);
    }),
  );

  it(
    'closes the root service connection and every observer on destruction',
    run(async () => {
      subscribe();
      subscribe('book-b', secondConfig);
      const socket = authenticate();
      TestBed.resetTestingModule();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(socket.close).toHaveBeenCalledTimes(1);
      expect(subscriptions.every((subscription) => subscription.closed)).toBe(true);
      expect(TestSocket.instances).toHaveLength(1);
    }),
  );

  it(
    'cancels an outstanding reconnect when the service is destroyed',
    run(async () => {
      subscribe();
      const socket = authenticate();
      socket.fail();
      TestBed.resetTestingModule();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(TestSocket.instances).toHaveLength(1);
    }),
  );

  it(
    'does not connect without an authenticated session',
    run(() => {
      session.end();
      const error = vi.fn().mockName('error');
      subscribe('book-a', firstConfig, {}, undefined, error);
      expect(error.mock.calls.at(-1)[0].code).toBe('AUTHENTICATION_FAILED');
      expect(TestSocket.instances).toHaveLength(0);
    }),
  );

  it(
    'contains a failed readiness callback within its subscription',
    run(() => {
      const error = vi.fn().mockName('error'),
        next = vi.fn().mockName('next');
      subscribe(
        'book-a',
        firstConfig,
        {
          onReady: () => {
            throw new Error('snapshot failed');
          },
        },
        undefined,
        error,
      );
      subscribe('book-b', secondConfig, {}, next);
      const socket = authenticate(),
        [a, b] = joins(socket);
      acknowledge(socket, a);
      acknowledge(socket, b);
      expect(error.mock.calls.at(-1)[0].code).toBe('SUBSCRIPTION_FAILED');
      socket.receive(event(b.subscriptionId));
      expect(next).toHaveBeenCalledTimes(1);
      expect(socket.close).not.toHaveBeenCalled();
    }),
  );

  it(
    'ignores late readiness failures after registration was superseded',
    run(async () => {
      let reject!: (error: Error) => void;
      const error = vi.fn().mockName('error');
      subscribe(
        'book-a',
        firstConfig,
        {
          onReady: () =>
            new Promise<void>((_resolve, failed) => {
              reject = failed;
            }),
        },
        undefined,
        error,
      );
      const first = authenticate();
      acknowledge(first, joins(first)[0]);
      first.fail();
      await vi.advanceTimersByTimeAsync(10_000);
      const second = authenticate();
      reject(new Error('late failure'));
      await vi.advanceTimersByTimeAsync(0);
      expect(error).not.toHaveBeenCalled();
      expect(second.close).not.toHaveBeenCalled();
    }),
  );

  it(
    'ignores readiness failures after a consumer unsubscribes',
    run(async () => {
      let reject!: (error: Error) => void;
      const subscription = subscribe('book-a', firstConfig, {
        onReady: () =>
          new Promise<void>((_resolve, failed) => {
            reject = failed;
          }),
      });
      const socket = authenticate();
      acknowledge(socket, joins(socket)[0]);
      subscription.unsubscribe();
      reject(new Error('late failure'));
      await vi.advanceTimersByTimeAsync(0);
      expect(snackbar.showSnackbarMessage).not.toHaveBeenCalled();
    }),
  );

  it(
    'preserves update parsing and ignores unsubscribe control messages',
    run(() => {
      const next = vi.fn().mockName('next');
      subscribe('book-a', firstConfig, {}, next);
      const socket = authenticate(),
        join = joins(socket)[0];
      acknowledge(socket, join);
      socket.receive({
        type: 'notification',
        subscriptionId: join.subscriptionId,
        event: {
          documentKey: { _id: 'task' },
          operationType: 'update',
          updateDescription: { updatedFields: { isDone: true }, removedFields: [] },
        },
      });
      socket.receive({ type: 'unsubscribed', subscriptionId: join.subscriptionId });
      socket.receive({ type: 'ping' });
      expect(next).toHaveBeenCalledExactlyOnceWith({
        id: 'task',
        operationType: 'update',
        content: { isDone: true },
      });
    }),
  );
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

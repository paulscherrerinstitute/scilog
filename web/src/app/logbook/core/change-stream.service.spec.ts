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
  open(authenticate = true) {
    this.readyState = 1;
    this.onopen();
    if (authenticate) this.receive({ type: 'authenticated', version: 1 });
  }
  receive(message: object) {
    const value = message as { type?: string; subscriptionId?: string };
    if (['joined', 'notification'].includes(value.type) && value.subscriptionId === undefined) {
      const join = this.send.mock.calls
        .map(([data]) => JSON.parse(data))
        .find((request) => request.type === 'subscribe');
      if (join) message = { ...message, subscriptionId: join.subscriptionId };
    }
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

describe('ChangeStreamService', () => {
  let service: ChangeStreamService;
  let originalSocket: typeof WebSocket;
  let snackbar: Record<string, ReturnType<typeof vi.fn>>;
  let subscriptions: Subscription[];
  let previousToken: string | null;
  const firstConfig = { filter: { snippetType: ['task'] } } as WidgetItemConfig;
  const secondConfig = { filter: { tags: ['alignment'] } } as WidgetItemConfig;
  const run = (body: () => void | Promise<void>) => async () => {
    try {
      await body();
    } finally {
      subscriptions.forEach((subscription) => subscription.unsubscribe());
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
  const message = (socket: TestSocket) => JSON.parse(socket.send.mock.calls.at(-1)[0]);

  beforeEach(() => {
    subscriptions = [];
    TestSocket.instances = [];
    originalSocket = globalThis.WebSocket;
    previousToken = localStorage.getItem('id_token');
    localStorage.setItem('id_token', 'session-token');
    globalThis.WebSocket = TestSocket as unknown as typeof WebSocket;
    snackbar = {
      showServerMessage: vi.fn(),
      hideServerMessage: vi.fn(),
      showSnackbarMessage: vi.fn(),
      showProtocolMismatchMessage: vi.fn(),
    };
    TestBed.configureTestingModule({
      teardown: { destroyAfterEach: true },
      providers: [
        ChangeStreamService,
        { provide: DOCUMENT, useValue: { location: { reload: vi.fn().mockName('reload') } } },
        { provide: SnackbarService, useValue: snackbar },
        {
          provide: ServerSettingsService,
          useValue: { getSocketAddress: () => 'ws://test.invalid' },
        },
      ],
    });
    service = TestBed.inject(ChangeStreamService);
  });

  afterEach(() => {
    subscriptions.forEach((subscription) => subscription.unsubscribe());
    globalThis.WebSocket = originalSocket;
    if (previousToken === null) localStorage.removeItem('id_token');
    else localStorage.setItem('id_token', previousToken);
  });

  it(
    'waits for registration rather than a heartbeat and reports readiness once',
    run(() => {
      const onReady = vi.fn().mockName('ready');
      const onReconnect = vi.fn().mockName('reconnect');
      subscribe('book-a', firstConfig, { onReady, onReconnect });
      const socket = TestSocket.instances[0];
      socket.open();
      socket.receive({ type: 'ping' });
      socket.receive({ type: 'joined', logbookId: 'another-book' });
      expect(onReady).not.toHaveBeenCalled();
      socket.receive({ type: 'joined', logbookId: 'book-a' });
      socket.receive({ type: 'joined', logbookId: 'book-a' });
      expect(onReady).toHaveBeenCalledTimes(1);
      expect(onReconnect).not.toHaveBeenCalled();
      expect(message(socket)).toEqual(
        expect.objectContaining({
          logbookId: 'book-a',
          config: firstConfig,
          type: 'subscribe',
          subscriptionId: expect.any(String),
        }),
      );
    }),
  );

  it(
    'reconnects only its own socket and preserves its filter',
    run(async () => {
      localStorage.setItem('id_token', 'old-token');
      subscribe();
      subscribe('book-b', secondConfig);
      const [first, second] = TestSocket.instances;
      first.open();
      second.open();
      first.receive({ type: 'joined', logbookId: 'book-a' });
      second.receive({ type: 'joined', logbookId: 'book-b' });
      first.fail();
      await vi.advanceTimersByTimeAsync(10_000);
      const replacement = TestSocket.instances[2];
      replacement.open();
      expect(message(replacement)).toEqual(
        expect.objectContaining({
          logbookId: 'book-a',
          config: firstConfig,
          type: 'subscribe',
          subscriptionId: expect.any(String),
        }),
      );
      expect(second.close).not.toHaveBeenCalled();
    }),
  );

  it(
    'snapshots configuration so later caller mutations cannot change a reconnect',
    run(async () => {
      const config = structuredClone(firstConfig);
      subscribe('book-a', config);
      const first = TestSocket.instances[0];
      first.open();
      config.filter.snippetType = ['paragraph'];
      first.fail();
      await vi.advanceTimersByTimeAsync(10_000);
      const replacement = TestSocket.instances[1];
      replacement.open();
      expect(message(replacement).config).toEqual(firstConfig);
    }),
  );

  it(
    'reports recovery only after replacement registration',
    run(async () => {
      const onReconnect = vi.fn().mockName('reconnect');
      subscribe('book-a', firstConfig, { onReconnect });
      const first = TestSocket.instances[0];
      first.open();
      first.receive({ type: 'joined', logbookId: 'book-a' });
      first.serverClose();
      await vi.advanceTimersByTimeAsync(10_000);
      const replacement = TestSocket.instances[1];
      replacement.open();
      replacement.receive({ type: 'ping' });
      expect(onReconnect).not.toHaveBeenCalled();
      expect(snackbar.hideServerMessage).not.toHaveBeenCalled();
      replacement.receive({ type: 'joined', logbookId: 'book-a' });
      expect(onReconnect).toHaveBeenCalledTimes(1);
      expect(snackbar.hideServerMessage).toHaveBeenCalledTimes(1);
    }),
  );

  it(
    'detects initial silence and keeps only one pending retry',
    run(async () => {
      subscribe();
      const first = TestSocket.instances[0];
      first.open();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(first.close).toHaveBeenCalledTimes(1);
      expect(snackbar.showServerMessage).toHaveBeenCalledTimes(1);
      expect(TestSocket.instances.length).toBe(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(TestSocket.instances.length).toBe(2);
    }),
  );

  it(
    'times out registration even while heartbeats continue',
    run(async () => {
      subscribe();
      const first = TestSocket.instances[0];
      first.open();
      for (let i = 0; i < 3; i++) {
        await vi.advanceTimersByTimeAsync(9_000);
        first.receive({ type: 'ping' });
      }
      await vi.advanceTimersByTimeAsync(3_000);
      expect(snackbar.showServerMessage).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(TestSocket.instances.length).toBe(2);
    }),
  );

  it(
    'maintains independent heartbeat watchdogs',
    run(async () => {
      subscribe();
      subscribe('book-b', secondConfig);
      const [first, second] = TestSocket.instances;
      first.open();
      second.open();
      first.receive({ type: 'joined', logbookId: 'book-a' });
      second.receive({ type: 'joined', logbookId: 'book-b' });
      await vi.advanceTimersByTimeAsync(20_000);
      second.receive({ type: 'ping' });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(first.close).toHaveBeenCalled();
      expect(second.close).not.toHaveBeenCalled();
    }),
  );

  for (const clean of [true, false]) {
    it(
      `retries after ${clean ? 'clean' : 'unclean'} server closure`,
      run(async () => {
        subscribe();
        const socket = TestSocket.instances[0];
        socket.open();
        socket.serverClose(clean);
        await vi.advanceTimersByTimeAsync(10_000);
        expect(TestSocket.instances.length).toBe(2);
      }),
    );
  }

  it(
    'cancels pending retries when unsubscribed',
    run(async () => {
      const subscription = subscribe();
      const socket = TestSocket.instances[0];
      socket.open();
      socket.fail();
      const connection = snackbar.showServerMessage.mock.calls.at(-1)[0];
      subscription.unsubscribe();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(TestSocket.instances.length).toBe(1);
      expect(snackbar.hideServerMessage).toHaveBeenCalledExactlyOnceWith(connection, false);
    }),
  );

  it(
    'closes the replacement socket and all timers when unsubscribed',
    run(async () => {
      const subscription = subscribe();
      const first = TestSocket.instances[0];
      first.open();
      first.fail();
      await vi.advanceTimersByTimeAsync(10_000);
      const replacement = TestSocket.instances[1];
      replacement.open();
      replacement.receive({ type: 'joined', logbookId: 'book-a' });
      subscription.unsubscribe();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(replacement.close).toHaveBeenCalledTimes(1);
      expect(TestSocket.instances.length).toBe(2);
    }),
  );

  it(
    'closes live connections and cancels retries on service destruction',
    run(async () => {
      subscribe();
      subscribe('book-b', secondConfig);
      const [first, second] = TestSocket.instances;
      first.open();
      second.open();
      first.fail();
      TestBed.resetTestingModule();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(second.close).toHaveBeenCalledTimes(1);
      expect(subscriptions.every((subscription) => subscription.closed)).toBe(true);
      expect(TestSocket.instances.length).toBe(2);
    }),
  );

  it(
    'surfaces rejected authentication and does not retry permanently invalid credentials',
    run(async () => {
      const error = vi.fn().mockName('error');
      subscribe('book-a', firstConfig, {}, undefined, error);
      const socket = TestSocket.instances[0];
      socket.open();
      socket.receive({ type: 'error', message: 'Token invalid', code: 'AUTHENTICATION_FAILED' });
      expect(error).toHaveBeenCalledExactlyOnceWith(expect.any(WebSocketSubscriptionError));
      expect(error.mock.calls.at(-1)[0].code).toBe('AUTHENTICATION_FAILED');
      expect(snackbar.showSnackbarMessage).toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(TestSocket.instances.length).toBe(1);
    }),
  );

  it(
    'forwards ordered application notifications, normalizes identifiers and excludes control messages',
    run(() => {
      const next = vi.fn().mockName('next');
      subscribe('book-a', firstConfig, {}, next);
      const socket = TestSocket.instances[0];
      socket.open();
      socket.receive({ type: 'ping' });
      socket.receive({ type: 'joined', logbookId: 'book-a' });
      socket.receive({
        type: 'notification',
        event: {
          documentKey: { _id: 'task' },
          operationType: 'insert',
          fullDocument: { _id: 'task', content: 'New task' },
        },
      });
      socket.receive({
        type: 'notification',
        event: {
          documentKey: { _id: 'task' },
          operationType: 'update',
          updateDescription: { updatedFields: { isDone: true }, removedFields: [] },
        },
      });
      expect(next.mock.calls).toEqual([
        [{ id: 'task', operationType: 'insert', content: { id: 'task', content: 'New task' } }],
        [{ id: 'task', operationType: 'update', content: { isDone: true } }],
      ]);
    }),
  );
  it(
    'waits for authentication before registering its subscription',
    run(() => {
      subscribe();
      const socket = TestSocket.instances[0];
      socket.open(false);
      expect(message(socket)).toEqual({ type: 'authenticate', token: 'session-token', version: 1 });
      socket.receive({ type: 'ping' });
      expect(socket.send.mock.calls.length).toBe(1);
      socket.receive({ type: 'authenticated', version: 1 });
      expect(message(socket)).toEqual(
        expect.objectContaining({
          type: 'subscribe',
          subscriptionId: expect.any(String),
          logbookId: 'book-a',
        }),
      );
    }),
  );

  it(
    'unsubscribes its addressed subscription before closing its own socket',
    run(() => {
      const subscription = subscribe();
      const socket = TestSocket.instances[0];
      socket.open();
      const id = message(socket).subscriptionId;
      subscription.unsubscribe();
      expect(message(socket)).toEqual({ type: 'unsubscribe', subscriptionId: id });
      expect(socket.close).toHaveBeenCalledTimes(1);
    }),
  );

  it(
    'ignores acknowledgements and events addressed to another subscription',
    run(() => {
      const next = vi.fn().mockName('next'),
        ready = vi.fn().mockName('ready');
      subscribe('book-a', firstConfig, { onReady: ready }, next);
      const socket = TestSocket.instances[0];
      socket.open();
      socket.receive({ subscriptionId: 'wrong', type: 'joined', logbookId: 'book-a' });
      socket.receive({
        subscriptionId: 'wrong',
        type: 'notification',
        event: {
          documentKey: { _id: 'entry' },
          operationType: 'insert',
          fullDocument: { _id: 'entry' },
        },
      });
      expect(ready).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
      socket.receive({ type: 'joined', logbookId: 'book-a' });
      expect(ready).toHaveBeenCalledTimes(1);
    }),
  );

  it(
    'closes active sockets and pending reconnects on session replacement',
    run(async () => {
      subscribe();
      subscribe('book-b', secondConfig);
      const [first, second] = TestSocket.instances;
      first.open();
      second.open();
      first.fail();
      TestBed.inject(AuthSessionService).start('replacement', 'session');
      await vi.advanceTimersByTimeAsync(120_000);
      expect(second.close).toHaveBeenCalledTimes(1);
      expect(subscriptions.every((subscription) => subscription.closed)).toBe(true);
      expect(TestSocket.instances.length).toBe(2);
    }),
  );
  it(
    'shows a persistent refresh message for an unsupported protocol without retrying',
    run(async () => {
      const error = vi.fn().mockName('error');
      subscribe('book-a', firstConfig, {}, undefined, error);
      const socket = TestSocket.instances[0];
      socket.open(false);
      socket.receive({ type: 'authenticated', version: 2 });
      expect(error.mock.calls.at(-1)[0].code).toBe('PROTOCOL_MISMATCH');
      expect(snackbar.showProtocolMismatchMessage).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(TestSocket.instances.length).toBe(1);
    }),
  );

  it(
    'contains a failed readiness callback',
    run(async () => {
      const error = vi.fn().mockName('error');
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
      const socket = TestSocket.instances[0];
      socket.open();
      socket.receive({ type: 'joined', logbookId: 'book-a' });
      expect(error.mock.calls.at(-1)[0].code).toBe('SUBSCRIPTION_FAILED');
      await vi.advanceTimersByTimeAsync(120_000);
      expect(TestSocket.instances.length).toBe(1);
    }),
  );

  it(
    'ignores a readiness failure after the consumer has unsubscribed',
    run(async () => {
      let reject!: (error: Error) => void;
      const subscription = subscribe('book-a', firstConfig, {
        onReady: () =>
          new Promise<void>((_resolve, failed) => {
            reject = failed;
          }),
      });
      const socket = TestSocket.instances[0];
      socket.open();
      socket.receive({ type: 'joined', logbookId: 'book-a' });
      subscription.unsubscribe();
      reject(new Error('late failure'));
      await vi.advanceTimersByTimeAsync(0);
      expect(snackbar.showSnackbarMessage).not.toHaveBeenCalled();
    }),
  );
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

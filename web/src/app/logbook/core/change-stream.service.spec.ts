import { TestBed, fakeAsync, tick } from '@angular/core/testing';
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
  send = jasmine.createSpy('send');
  close = jasmine.createSpy('close').and.callFake(() => this.serverClose());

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

describe('ChangeStreamService', () => {
  let service: ChangeStreamService;
  let originalSocket: typeof WebSocket;
  let snackbar: jasmine.SpyObj<SnackbarService>;
  let subscriptions: Subscription[];
  let previousToken: string | null;
  const firstConfig = { filter: { snippetType: ['task'] } } as WidgetItemConfig;
  const secondConfig = { filter: { tags: ['alignment'] } } as WidgetItemConfig;
  const run = (body: () => void) =>
    fakeAsync(() => {
      try {
        body();
      } finally {
        subscriptions.forEach((subscription) => subscription.unsubscribe());
      }
    });
  const subscribe = (
    id = 'book-a',
    config = firstConfig,
    callbacks: SubscriptionCallbacks = {},
    next = jasmine.createSpy('next'),
    error = jasmine.createSpy('error'),
  ) => {
    const subscription = service.getNotification(id, config, callbacks).subscribe({ next, error });
    subscriptions.push(subscription);
    return subscription;
  };
  const message = (socket: TestSocket) =>
    JSON.parse(socket.send.calls.mostRecent().args[0]).message;

  beforeEach(() => {
    subscriptions = [];
    TestSocket.instances = [];
    originalSocket = globalThis.WebSocket;
    previousToken = localStorage.getItem('id_token');
    globalThis.WebSocket = TestSocket as unknown as typeof WebSocket;
    snackbar = jasmine.createSpyObj([
      'showServerMessage',
      'hideServerMessage',
      'showSnackbarMessage',
    ]);
    TestBed.configureTestingModule({
      teardown: { destroyAfterEach: true },
      providers: [
        ChangeStreamService,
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
      const onReady = jasmine.createSpy('ready');
      const onReconnect = jasmine.createSpy('reconnect');
      subscribe('book-a', firstConfig, { onReady, onReconnect });
      const socket = TestSocket.instances[0];
      socket.open();
      socket.receive({ ping: 'ping' });
      socket.receive({ joined: 'another-book' });
      expect(onReady).not.toHaveBeenCalled();
      socket.receive({ joined: 'book-a' });
      socket.receive({ joined: 'book-a' });
      expect(onReady).toHaveBeenCalledTimes(1);
      expect(onReconnect).not.toHaveBeenCalled();
      expect(message(socket)).toEqual(
        jasmine.objectContaining({ join: 'book-a', config: firstConfig, ack: true }),
      );
    }),
  );

  it(
    'reconnects with its own filter and the current authentication token',
    run(() => {
      localStorage.setItem('id_token', 'old-token');
      subscribe();
      subscribe('book-b', secondConfig);
      const [first, second] = TestSocket.instances;
      first.open();
      second.open();
      first.receive({ joined: 'book-a' });
      second.receive({ joined: 'book-b' });
      first.fail();
      localStorage.setItem('id_token', 'new-token');
      tick(10_000);
      const replacement = TestSocket.instances[2];
      replacement.open();
      expect(message(replacement)).toEqual(
        jasmine.objectContaining({ join: 'book-a', config: firstConfig, token: 'new-token' }),
      );
      expect(second.close).not.toHaveBeenCalled();
    }),
  );

  it(
    'snapshots configuration so later caller mutations cannot change a reconnect',
    run(() => {
      const config = structuredClone(firstConfig);
      subscribe('book-a', config);
      const first = TestSocket.instances[0];
      first.open();
      config.filter.snippetType = ['paragraph'];
      first.fail();
      tick(10_000);
      const replacement = TestSocket.instances[1];
      replacement.open();
      expect(message(replacement).config).toEqual(firstConfig);
    }),
  );

  it(
    'reports recovery only after replacement registration',
    run(() => {
      const onReconnect = jasmine.createSpy('reconnect');
      subscribe('book-a', firstConfig, { onReconnect });
      const first = TestSocket.instances[0];
      first.open();
      first.receive({ joined: 'book-a' });
      first.serverClose();
      tick(10_000);
      const replacement = TestSocket.instances[1];
      replacement.open();
      replacement.receive({ ping: 'ping' });
      expect(onReconnect).not.toHaveBeenCalled();
      expect(snackbar.hideServerMessage).not.toHaveBeenCalled();
      replacement.receive({ joined: 'book-a' });
      expect(onReconnect).toHaveBeenCalledTimes(1);
      expect(snackbar.hideServerMessage).toHaveBeenCalledTimes(1);
    }),
  );

  it(
    'detects initial silence and keeps only one pending retry',
    run(() => {
      subscribe();
      const first = TestSocket.instances[0];
      first.open();
      tick(30_000);
      expect(first.close).toHaveBeenCalledTimes(1);
      expect(snackbar.showServerMessage).toHaveBeenCalledTimes(1);
      expect(TestSocket.instances.length).toBe(1);
      tick(10_000);
      expect(TestSocket.instances.length).toBe(2);
    }),
  );

  it(
    'times out registration even while heartbeats continue',
    run(() => {
      subscribe();
      const first = TestSocket.instances[0];
      first.open();
      for (let i = 0; i < 3; i++) {
        tick(9_000);
        first.receive({ ping: 'ping' });
      }
      tick(3_000);
      expect(snackbar.showServerMessage).toHaveBeenCalledTimes(1);
      tick(10_000);
      expect(TestSocket.instances.length).toBe(2);
    }),
  );

  it(
    'maintains independent heartbeat watchdogs',
    run(() => {
      subscribe();
      subscribe('book-b', secondConfig);
      const [first, second] = TestSocket.instances;
      first.open();
      second.open();
      first.receive({ joined: 'book-a' });
      second.receive({ joined: 'book-b' });
      tick(20_000);
      second.receive({ ping: 'ping' });
      tick(10_000);
      expect(first.close).toHaveBeenCalled();
      expect(second.close).not.toHaveBeenCalled();
    }),
  );

  for (const clean of [true, false]) {
    it(
      `retries after ${clean ? 'clean' : 'unclean'} server closure`,
      run(() => {
        subscribe();
        const socket = TestSocket.instances[0];
        socket.open();
        socket.serverClose(clean);
        tick(10_000);
        expect(TestSocket.instances.length).toBe(2);
      }),
    );
  }

  it(
    'cancels pending retries when unsubscribed',
    run(() => {
      const subscription = subscribe();
      const socket = TestSocket.instances[0];
      socket.open();
      socket.fail();
      const connection = snackbar.showServerMessage.calls.mostRecent().args[0];
      subscription.unsubscribe();
      tick(120_000);
      expect(TestSocket.instances.length).toBe(1);
      expect(snackbar.hideServerMessage).toHaveBeenCalledOnceWith(connection, false);
    }),
  );

  it(
    'closes the replacement socket and all timers when unsubscribed',
    run(() => {
      const subscription = subscribe();
      const first = TestSocket.instances[0];
      first.open();
      first.fail();
      tick(10_000);
      const replacement = TestSocket.instances[1];
      replacement.open();
      replacement.receive({ joined: 'book-a' });
      subscription.unsubscribe();
      tick(120_000);
      expect(replacement.close).toHaveBeenCalledTimes(1);
      expect(TestSocket.instances.length).toBe(2);
    }),
  );

  it(
    'closes live connections and cancels retries on service destruction',
    run(() => {
      subscribe();
      subscribe('book-b', secondConfig);
      const [first, second] = TestSocket.instances;
      first.open();
      second.open();
      first.fail();
      TestBed.resetTestingModule();
      tick(120_000);
      expect(second.close).toHaveBeenCalledTimes(1);
      expect(subscriptions.every((subscription) => subscription.closed)).toBeTrue();
      expect(TestSocket.instances.length).toBe(2);
    }),
  );

  it(
    'surfaces rejected authentication and does not retry permanently invalid credentials',
    run(() => {
      const error = jasmine.createSpy('error');
      subscribe('book-a', firstConfig, {}, undefined, error);
      const socket = TestSocket.instances[0];
      socket.open();
      socket.receive({ error: 'Token invalid', code: 'AUTHENTICATION_FAILED' });
      expect(error).toHaveBeenCalledOnceWith(jasmine.any(WebSocketSubscriptionError));
      expect(error.calls.mostRecent().args[0].code).toBe('AUTHENTICATION_FAILED');
      expect(snackbar.showSnackbarMessage).toHaveBeenCalled();
      tick(120_000);
      expect(TestSocket.instances.length).toBe(1);
    }),
  );

  it(
    'forwards ordered application notifications, normalizes identifiers and excludes control messages',
    run(() => {
      const next = jasmine.createSpy('next');
      subscribe('book-a', firstConfig, {}, next);
      const socket = TestSocket.instances[0];
      socket.open();
      socket.receive({ ping: 'ping' });
      socket.receive({ joined: 'book-a' });
      socket.receive({
        'new-notification': {
          documentKey: { _id: 'task' },
          operationType: 'insert',
          fullDocument: { _id: 'task', content: 'New task' },
        },
      });
      socket.receive({
        'new-notification': {
          documentKey: { _id: 'task' },
          operationType: 'update',
          updateDescription: { updatedFields: { isDone: true } },
        },
      });
      socket.receive({
        'new-notification': { documentKey: { _id: 'task' }, operationType: 'delete' },
      });
      expect(next.calls.allArgs()).toEqual([
        [{ id: 'task', operationType: 'insert', content: { id: 'task', content: 'New task' } }],
        [{ id: 'task', operationType: 'update', content: { isDone: true } }],
        [{ id: 'task', operationType: 'delete' }],
      ]);
    }),
  );
});

import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subscriber, Subscription } from 'rxjs';
import { webSocket, WebSocketSubject } from 'rxjs/webSocket';
import { ChangeStreamNotification } from './changestreamnotification.model';
import { ServerSettingsService } from '@shared/config/server-settings.service';
import { SnackbarService } from '@shared/snackbar.service';
import { AuthSessionService } from '../../core/auth-services/auth-session.service';
import { WidgetItemConfig } from '@model/config';
import {
  websocketConfigSchema,
  WebsocketConfig,
  WebsocketErrorCode,
  parseNotification,
  parseServerMessage,
  WebsocketMessage,
  WebsocketServerMessage,
  WEBSOCKET_PROTOCOL_VERSION,
} from './websocket-protocol';

/**
 * Informational registration callbacks; they do not pause notification delivery.
 * Snapshot consumers must merge responses with events arriving concurrently.
 */
export interface SubscriptionCallbacks {
  /** Called after each acknowledged registration, including the initial join. */
  onReady?: () => void | Promise<void>;
  /** Called after re-registration following a connection interruption. */
  onReconnect?: () => void | Promise<void>;
}

export class WebSocketSubscriptionError extends Error {
  constructor(
    public readonly code: WebsocketErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'WebSocketSubscriptionError';
  }
}

const HEARTBEAT_TIMEOUT = 30_000;
const REGISTRATION_TIMEOUT = 30_000;
const RECONNECT_DELAY = 10_000;

@Injectable()
export class ChangeStreamService {
  private readonly destroyRef: DestroyRef = inject(DestroyRef);
  private nextSubscriptionId = 0;

  constructor(
    private readonly serverSettings: ServerSettingsService,
    private readonly snackBar: SnackbarService,
    private readonly session: AuthSessionService,
  ) {}

  /**
   * Own one connection for this consumer until unsubscribe, logout, or destruction.
   * Notifications begin only after authentication and addressed registration.
   */
  getNotification(
    logbookId: string,
    config: WidgetItemConfig,
    callbacks: SubscriptionCallbacks = {},
  ): Observable<ChangeStreamNotification> {
    return new Observable<ChangeStreamNotification>((observer) => {
      const connection = new LogbookConnection(
        logbookId,
        websocketConfigSchema.parse(structuredClone(config)),
        callbacks,
        observer,
        this.session,
        this.serverSettings,
        this.snackBar,
        () => String(++this.nextSubscriptionId),
      );
      connection.connect();
      return () => connection.stop();
    }).pipe(takeUntilDestroyed(this.destroyRef));
  }
}

/** Authentication, registration, retry timers, and teardown for one consumer. */
class LogbookConnection {
  private readonly warning = Symbol('logbook-connection');
  private readonly sessionToken: string | null;
  private readonly sessionChanges: Subscription;
  private disposed = false;
  private disconnected = false;
  private authenticated = false;
  private ready = false;
  private everReady = false;
  private generation = 0;
  private subscriptionId?: string;
  private socket?: WebSocketSubject<WebsocketMessage>;
  private transport?: Subscription;
  private watchdog?: ReturnType<typeof setTimeout>;
  private registration?: ReturnType<typeof setTimeout>;
  private retry?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly logbookId: string,
    private readonly config: WebsocketConfig,
    private readonly callbacks: SubscriptionCallbacks,
    private readonly observer: Subscriber<ChangeStreamNotification>,
    private readonly session: AuthSessionService,
    private readonly settings: ServerSettingsService,
    private readonly snackBar: SnackbarService,
    private readonly allocateId: () => string,
  ) {
    this.sessionToken = session.token;
    this.sessionChanges = session.changes.subscribe(() => this.endSession());
  }

  connect(): void {
    if (this.disposed || this.observer.closed) return;
    if (this.session.token !== this.sessionToken) {
      this.endSession();
      return;
    }
    if (!this.sessionToken) {
      this.fail(new WebSocketSubscriptionError('AUTHENTICATION_FAILED', 'Session unavailable'));
      return;
    }
    const attempt = ++this.generation;
    this.watchForPing();
    this.registration = setTimeout(() => this.reconnect(), REGISTRATION_TIMEOUT);
    try {
      this.socket = webSocket<WebsocketMessage>({
        url: this.settings.getSocketAddress(),
        deserializer: (event) => {
          try {
            return parseServerMessage(event.data);
          } catch {
            throw new WebSocketSubscriptionError(
              'PROTOCOL_MISMATCH',
              'Refresh to reconnect live updates.',
            );
          }
        },
      });
      this.transport = this.socket.subscribe({
        next: (data) => {
          if (
            data.type !== 'authenticate' &&
            data.type !== 'subscribe' &&
            data.type !== 'unsubscribe'
          )
            this.onMessage(data, attempt);
        },
        error: (error) => {
          if (attempt !== this.generation) return;
          if (error instanceof WebSocketSubscriptionError) this.fail(error);
          else this.reconnect();
        },
        complete: () => {
          if (attempt === this.generation) this.reconnect();
        },
      });
      this.socket.next({
        type: 'authenticate',
        token: this.sessionToken,
        version: WEBSOCKET_PROTOCOL_VERSION,
      });
    } catch {
      this.reconnect();
    }
  }

  /** Release all connection ownership before callbacks from native closure run. */
  stop(): void {
    if (this.disposed) return;
    this.disposed = true;
    clearTimeout(this.retry);
    this.sessionChanges.unsubscribe();
    this.closeTransport();
    if (this.disconnected) this.snackBar.hideServerMessage(this.warning, false);
  }

  private onMessage(data: WebsocketServerMessage, attempt: number): void {
    if (this.disposed || attempt !== this.generation) return;
    if (this.session.token !== this.sessionToken) {
      this.endSession();
      return;
    }
    if ('subscriptionId' in data && data.subscriptionId !== this.subscriptionId) return;
    switch (data.type) {
      case 'error':
        this.fail(new WebSocketSubscriptionError(data.code, data.message));
        return;
      case 'ping':
        this.watchForPing();
        return;
      case 'authenticated':
        if (this.authenticated) return;
        this.authenticated = true;
        clearTimeout(this.registration);
        this.subscriptionId = this.allocateId();
        this.registration = setTimeout(() => this.reconnect(), REGISTRATION_TIMEOUT);
        this.socket?.next({
          type: 'subscribe',
          subscriptionId: this.subscriptionId,
          logbookId: this.logbookId,
          config: this.config,
        });
        return;
      case 'joined': {
        if (data.logbookId !== this.logbookId || this.ready) return;
        clearTimeout(this.registration);
        const recovered = this.everReady;
        this.ready = true;
        this.everReady = true;
        if (this.disconnected) {
          this.disconnected = false;
          this.snackBar.hideServerMessage(this.warning);
        }
        this.invokeCallback(this.callbacks.onReady);
        if (recovered && !this.observer.closed) this.invokeCallback(this.callbacks.onReconnect);
        return;
      }
      case 'notification':
        if (this.ready && !this.observer.closed) this.observer.next(parseNotification(data.event));
        return;
      case 'unsubscribed':
        return;
    }
  }

  private closeTransport(): void {
    ++this.generation;
    if (this.authenticated && this.subscriptionId)
      this.socket?.next({ type: 'unsubscribe', subscriptionId: this.subscriptionId });
    this.authenticated = false;
    this.subscriptionId = undefined;
    this.ready = false;
    clearTimeout(this.watchdog);
    clearTimeout(this.registration);
    this.transport?.unsubscribe();
    this.socket?.complete();
    this.transport = undefined;
    this.socket = undefined;
  }

  private reconnect(): void {
    if (this.disposed || this.observer.closed || this.retry !== undefined) return;
    this.closeTransport();
    if (!this.disconnected) {
      this.disconnected = true;
      this.snackBar.showServerMessage(this.warning);
    }
    this.retry = setTimeout(() => {
      this.retry = undefined;
      this.connect();
    }, RECONNECT_DELAY);
  }

  private watchForPing(): void {
    clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => this.reconnect(), HEARTBEAT_TIMEOUT);
  }

  private endSession(): void {
    this.stop();
    this.observer.complete();
  }

  private fail(error: WebSocketSubscriptionError): void {
    if (this.disposed || this.observer.closed) return;
    this.stop();
    if (error.code === 'PROTOCOL_MISMATCH') this.snackBar.showProtocolMismatchMessage();
    else this.snackBar.showSnackbarMessage('Live updates unavailable: ' + error.message, 'warning');
    this.observer.error(error);
  }

  private invokeCallback(callback?: () => void | Promise<void>): void {
    const generation = this.generation;
    const failed = (): void => {
      if (generation === this.generation)
        this.fail(
          new WebSocketSubscriptionError(
            'SUBSCRIPTION_FAILED',
            'Live-update reconciliation failed',
          ),
        );
    };
    try {
      const result = callback?.();
      if (result) result.catch(failed);
    } catch {
      failed();
    }
  }
}

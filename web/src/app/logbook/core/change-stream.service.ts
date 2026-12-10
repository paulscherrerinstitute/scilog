import { DestroyRef, Injectable, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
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

interface LogbookSubscription {
  readonly logbookId: string;
  readonly config: WebsocketConfig;
  readonly observer: Subscriber<ChangeStreamNotification>;
  readonly callbacks: SubscriptionCallbacks;
  readonly warning: symbol;
  subscriptionId?: string;
  ready: boolean;
  everReady: boolean;
  disconnected: boolean;
  registration?: ReturnType<typeof setTimeout>;
  retry?: ReturnType<typeof setTimeout>;
}

interface SessionConnection {
  readonly socket: WebSocketSubject<WebsocketMessage>;
  transport?: Subscription;
  authenticated: boolean;
  watchdog?: ReturnType<typeof setTimeout>;
  authentication?: ReturnType<typeof setTimeout>;
}

const HEARTBEAT_TIMEOUT = 30_000;
const REGISTRATION_TIMEOUT = 30_000;
const RECONNECT_DELAY = 10_000;

/** Own one lazy connection per application session and route addressed subscriptions. */
@Injectable({ providedIn: 'root' })
export class ChangeStreamService {
  private readonly destroyRef: DestroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly channels = new Set<LogbookSubscription>();
  private readonly registrations = new Map<string, LogbookSubscription>();
  private readonly warning = Symbol('session-connection');
  private nextSubscriptionId = 0;
  private connection?: SessionConnection;
  private retry?: ReturnType<typeof setTimeout>;
  private sessionToken: string | null;
  private disconnected = false;
  private failure?: WebSocketSubscriptionError;
  private destroyed = false;

  constructor(
    private readonly serverSettings: ServerSettingsService,
    private readonly snackBar: SnackbarService,
    private readonly session: AuthSessionService,
  ) {
    const onVisibilityChange = () => {
      if (this.connection) this.watchForPing(this.connection);
    };
    this.document.addEventListener('visibilitychange', onVisibilityChange);
    this.sessionToken = session.token;
    session.changes.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.resetSession());
    this.destroyRef.onDestroy(() => {
      this.document.removeEventListener('visibilitychange', onVisibilityChange);
      this.destroyed = true;
      this.resetSession();
    });
  }

  /**
   * Register an independently owned logbook/filter subscription on the session socket.
   * Unsubscription cancels its registration; the shared connection remains open until
   * logout, session replacement, or application destruction. Configuration is copied
   * when subscribed, and notifications follow the matching registration acknowledgment.
   */
  getNotification(
    logbookId: string,
    config: WidgetItemConfig,
    callbacks: SubscriptionCallbacks = {},
  ): Observable<ChangeStreamNotification> {
    return new Observable<ChangeStreamNotification>((observer) => {
      if (this.destroyed) {
        observer.complete();
        return;
      }
      if (this.sessionToken !== this.session.token) this.resetSession();
      if (this.failure || !this.sessionToken) {
        if (this.failure) this.showError(this.failure);
        observer.error(
          this.failure ??
            new WebSocketSubscriptionError('AUTHENTICATION_FAILED', 'Session unavailable'),
        );
        return;
      }
      const channel: LogbookSubscription = {
        logbookId,
        config: websocketConfigSchema.parse(structuredClone(config)),
        observer,
        callbacks,
        warning: Symbol('logbook-subscription'),
        ready: false,
        everReady: false,
        disconnected: false,
      };
      this.channels.add(channel);
      if (this.retry !== undefined) this.reportDisconnection();
      if (this.connection?.authenticated) this.register(this.connection, channel);
      else if (!this.connection && this.retry === undefined) this.connect();
      return () => this.remove(channel);
    });
  }

  private resetSession(): void {
    clearTimeout(this.retry);
    this.retry = undefined;
    this.closeConnection();
    const previous = [...this.channels];
    previous.forEach((channel) => this.remove(channel));
    this.clearConnectionWarning(false);
    this.failure = undefined;
    this.sessionToken = this.session.token;
    previous.forEach((channel) => channel.observer.complete());
  }

  private closeConnection(): void {
    const connection = this.connection;
    // Invalidate callbacks before native/RxJS teardown can invoke them.
    this.connection = undefined;
    if (connection) {
      clearTimeout(connection.watchdog);
      clearTimeout(connection.authentication);
      connection.transport?.unsubscribe();
      connection.socket.complete();
    }
    for (const channel of this.channels) {
      this.release(channel);
      clearTimeout(channel.retry);
      channel.retry = undefined;
    }
  }

  private connect(): void {
    if (this.destroyed || this.failure || !this.sessionToken) return;
    if (this.sessionToken !== this.session.token) {
      this.resetSession();
      return;
    }
    const token = this.sessionToken;
    try {
      const socket = webSocket<WebsocketMessage>({
        url: this.serverSettings.getSocketAddress(),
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
      const connection: SessionConnection = { socket, authenticated: false };
      this.connection = connection;
      this.watchForPing(connection);
      connection.authentication = setTimeout(
        () => this.reconnect(connection),
        REGISTRATION_TIMEOUT,
      );
      connection.transport = socket.subscribe({
        next: (data) => {
          if (
            data.type !== 'authenticate' &&
            data.type !== 'subscribe' &&
            data.type !== 'unsubscribe'
          )
            this.receive(connection, data);
        },
        error: (error) => {
          if (this.connection !== connection) return;
          if (error instanceof WebSocketSubscriptionError) this.failSession(error);
          else this.reconnect(connection);
        },
        complete: () => this.reconnect(connection),
      });
      if (this.connection === connection)
        socket.next({ type: 'authenticate', token, version: WEBSOCKET_PROTOCOL_VERSION });
    } catch {
      this.reconnect(this.connection);
    }
  }

  private reconnect(connection?: SessionConnection): void {
    if (
      this.connection !== connection ||
      this.destroyed ||
      this.failure ||
      this.retry !== undefined
    )
      return;
    if (this.session.token !== this.sessionToken) {
      this.resetSession();
      return;
    }
    this.closeConnection();
    this.reportDisconnection();
    this.retry = setTimeout(() => {
      this.retry = undefined;
      this.connect();
    }, RECONNECT_DELAY);
  }

  private watchForPing(connection: SessionConnection): void {
    clearTimeout(connection.watchdog);
    // Browsers can keep answering protocol pings while suspending page JavaScript.
    // Resume with a full interval so queued heartbeats can be processed first.
    if (this.document.visibilityState === 'hidden') return;
    connection.watchdog = setTimeout(() => {
      // A suspended timer may run before the queued visibilitychange event.
      if (this.document.visibilityState !== 'hidden') this.reconnect(connection);
    }, HEARTBEAT_TIMEOUT);
  }

  private register(connection: SessionConnection, channel: LogbookSubscription): void {
    if (
      this.connection !== connection ||
      !connection.authenticated ||
      !this.channels.has(channel) ||
      channel.observer.closed ||
      channel.subscriptionId ||
      channel.retry !== undefined
    )
      return;
    const subscriptionId = String(++this.nextSubscriptionId);
    channel.subscriptionId = subscriptionId;
    this.registrations.set(subscriptionId, channel);
    channel.registration = setTimeout(() => {
      if (this.connection !== connection || channel.subscriptionId !== subscriptionId) return;
      this.release(channel, connection);
      if (this.connection !== connection || !this.channels.has(channel)) return;
      if (!channel.disconnected) {
        channel.disconnected = true;
        this.snackBar.showServerMessage(channel.warning);
      }
      channel.retry = setTimeout(() => {
        channel.retry = undefined;
        this.register(connection, channel);
      }, RECONNECT_DELAY);
    }, REGISTRATION_TIMEOUT);
    connection.socket.next({
      type: 'subscribe',
      subscriptionId,
      logbookId: channel.logbookId,
      config: channel.config,
    });
  }

  private release(channel: LogbookSubscription, connection?: SessionConnection): void {
    clearTimeout(channel.registration);
    channel.registration = undefined;
    channel.ready = false;
    const id = channel.subscriptionId;
    channel.subscriptionId = undefined;
    if (id) {
      this.registrations.delete(id);
      connection?.socket.next({ type: 'unsubscribe', subscriptionId: id });
    }
  }

  private remove(channel: LogbookSubscription): void {
    if (!this.channels.delete(channel)) return;
    this.release(channel, this.connection?.authenticated ? this.connection : undefined);
    clearTimeout(channel.retry);
    channel.retry = undefined;
    if (channel.disconnected) this.snackBar.hideServerMessage(channel.warning, false);
    channel.disconnected = false;
    if (this.channels.size === 0) this.clearConnectionWarning(false);
    else this.reportRecovery();
  }

  private reportDisconnection(): void {
    if (this.channels.size > 0 && !this.disconnected) {
      this.disconnected = true;
      this.snackBar.showServerMessage(this.warning);
    }
  }

  private clearConnectionWarning(reconnected: boolean): void {
    if (this.disconnected) this.snackBar.hideServerMessage(this.warning, reconnected);
    this.disconnected = false;
  }

  private reportRecovery(): void {
    if (
      this.channels.size > 0 &&
      this.connection?.authenticated &&
      [...this.channels].every((channel) => channel.ready)
    )
      this.clearConnectionWarning(true);
  }

  private receive(connection: SessionConnection, data: WebsocketServerMessage): void {
    if (this.connection !== connection) return;
    if (this.sessionToken !== this.session.token) {
      this.resetSession();
      return;
    }
    if (data.type === 'error') {
      const error = new WebSocketSubscriptionError(data.code, data.message);
      if (data.subscriptionId !== undefined) {
        const channel = this.registrations.get(data.subscriptionId);
        if (channel) this.failChannel(channel, error);
      } else this.failSession(error);
      return;
    }
    if (data.type === 'ping') {
      this.watchForPing(connection);
      return;
    }
    if (data.type === 'authenticated') {
      if (connection.authenticated) return;
      connection.authenticated = true;
      clearTimeout(connection.authentication);
      for (const channel of this.channels) this.register(connection, channel);
      this.reportRecovery();
      return;
    }
    const channel = this.registrations.get(data.subscriptionId);
    if (!channel) return;
    if (data.type === 'joined' && data.logbookId === channel.logbookId && !channel.ready) {
      clearTimeout(channel.registration);
      channel.registration = undefined;
      channel.ready = true;
      const recovered = channel.everReady;
      channel.everReady = true;
      if (channel.disconnected) this.snackBar.hideServerMessage(channel.warning);
      channel.disconnected = false;
      this.reportRecovery();
      this.invokeCallback(connection, channel, channel.callbacks.onReady);
      if (
        recovered &&
        this.connection === connection &&
        channel.ready &&
        this.channels.has(channel) &&
        !channel.observer.closed
      )
        this.invokeCallback(connection, channel, channel.callbacks.onReconnect);
    }
    if (data.type === 'notification' && channel.ready && !channel.observer.closed)
      channel.observer.next(parseNotification(data.event));
  }

  private failChannel(channel: LogbookSubscription, error: WebSocketSubscriptionError): void {
    this.remove(channel);
    this.showError(error);
    channel.observer.error(error);
  }

  private failSession(error: WebSocketSubscriptionError): void {
    this.failure = error;
    clearTimeout(this.retry);
    this.retry = undefined;
    this.closeConnection();
    const channels = [...this.channels];
    channels.forEach((channel) => this.remove(channel));
    this.clearConnectionWarning(false);
    if (channels.length > 0) this.showError(error);
    channels.forEach((channel) => channel.observer.error(error));
  }

  private showError(error: WebSocketSubscriptionError): void {
    if (error.code === 'PROTOCOL_MISMATCH') this.snackBar.showProtocolMismatchMessage();
    else this.snackBar.showSnackbarMessage('Live updates unavailable: ' + error.message, 'warning');
  }

  private invokeCallback(
    connection: SessionConnection,
    channel: LogbookSubscription,
    callback?: () => void | Promise<void>,
  ): void {
    const id = channel.subscriptionId;
    const failed = (): void => {
      if (
        this.connection === connection &&
        this.channels.has(channel) &&
        channel.subscriptionId === id
      )
        this.failChannel(
          channel,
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

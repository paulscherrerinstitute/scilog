import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subscription } from 'rxjs';
import { webSocket, WebSocketSubject } from 'rxjs/webSocket';
import { ChangeStreamNotification } from './changestreamnotification.model';
import { ServerSettingsService } from '@shared/config/server-settings.service';
import { SnackbarService } from '@shared/snackbar.service';
import { WidgetItemConfig } from '@model/config';

export interface SubscriptionCallbacks {
  /** Called after the server registers the subscription, including its initial join. */
  onReady?: () => void;
  /** Called after registration following an interruption; consumers can reconcile a snapshot. */
  onReconnect?: () => void;
}

export class WebSocketSubscriptionError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'WebSocketSubscriptionError';
  }
}

type ChangeEvent = {
  documentKey: { _id: string };
  operationType: string;
  updateDescription?: { updatedFields: ChangeStreamNotification['content'] };
  fullDocument?: ChangeStreamNotification['content'] & { _id?: string };
};

type SocketMessage = {
  'new-notification'?: ChangeEvent;
  ping?: string;
  joined?: string;
  error?: string;
  code?: string;
  message?: { join: string; token: string | null; config: WidgetItemConfig; ack: true };
};

const HEARTBEAT_TIMEOUT = 30_000;
const REGISTRATION_TIMEOUT = 30_000;
const RECONNECT_DELAY = 10_000;

@Injectable()
export class ChangeStreamService {
  private readonly destroyRef = inject(DestroyRef);

  constructor(
    private serverSettings: ServerSettingsService,
    private snackBar: SnackbarService,
  ) {}

  getNotification(
    logbookId: string,
    config: WidgetItemConfig,
    callbacks: SubscriptionCallbacks = {},
  ): Observable<ChangeStreamNotification> {
    return new Observable<ChangeStreamNotification>((observer) => {
      const connection = Symbol();
      const subscriptionConfig = structuredClone(config);
      let disposed = false;
      let disconnected = false;
      let everReady = false;
      let ready = false;
      let generation = 0;
      let socket: WebSocketSubject<SocketMessage> | undefined;
      let transport: Subscription | undefined;
      let watchdog: ReturnType<typeof setTimeout> | undefined;
      let registration: ReturnType<typeof setTimeout> | undefined;
      let retry: ReturnType<typeof setTimeout> | undefined;

      const closeTransport = () => {
        generation++;
        ready = false;
        clearTimeout(watchdog);
        clearTimeout(registration);
        transport?.unsubscribe();
        socket?.complete();
        transport = undefined;
        socket = undefined;
      };

      const stop = () => {
        if (disposed) return;
        disposed = true;
        clearTimeout(retry);
        closeTransport();
        if (disconnected) this.snackBar.hideServerMessage(connection, false);
      };

      const scheduleReconnect = () => {
        if (disposed || observer.closed || retry !== undefined) return;
        closeTransport();
        if (!disconnected) {
          disconnected = true;
          this.snackBar.showServerMessage(connection);
        }
        retry = setTimeout(() => {
          retry = undefined;
          connect();
        }, RECONNECT_DELAY);
      };

      const watchForPing = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(scheduleReconnect, HEARTBEAT_TIMEOUT);
      };

      const connect = () => {
        if (disposed || observer.closed) return;
        const attempt = ++generation;
        watchForPing();
        // Heartbeats cannot acknowledge an authenticated logbook registration.
        registration = setTimeout(scheduleReconnect, REGISTRATION_TIMEOUT);
        try {
          socket = webSocket<SocketMessage>(this.serverSettings.getSocketAddress());
          transport = socket.subscribe({
            next: (data) => {
              if (disposed || attempt !== generation || !data || typeof data !== 'object') return;
              if (data.error) {
                const error = new WebSocketSubscriptionError(
                  data.code ?? 'SUBSCRIPTION_REJECTED',
                  data.error,
                );
                stop();
                this.snackBar.showSnackbarMessage(
                  `Live updates unavailable: ${data.error}`,
                  'warning',
                );
                observer.error(error);
                return;
              }
              if ('ping' in data) watchForPing();
              if (data.joined === logbookId && !ready) {
                clearTimeout(registration);
                const recovered = everReady;
                ready = true;
                everReady = true;
                if (disconnected) {
                  disconnected = false;
                  this.snackBar.hideServerMessage(connection);
                }
                callbacks.onReady?.();
                if (recovered && !observer.closed) callbacks.onReconnect?.();
              }
              if (ready && !observer.closed && data['new-notification']) {
                const notification = parseNotification(data['new-notification']);
                if (notification) observer.next(notification);
              }
            },
            error: () => {
              if (attempt === generation) scheduleReconnect();
            },
            complete: () => {
              if (attempt === generation) scheduleReconnect();
            },
          });
          socket?.next({
            message: {
              join: logbookId,
              token: localStorage.getItem('id_token'),
              config: subscriptionConfig,
              ack: true,
            },
          });
        } catch {
          scheduleReconnect();
        }
      };

      connect();
      return stop;
    }).pipe(takeUntilDestroyed(this.destroyRef));
  }
}

function parseNotification(event: ChangeEvent): ChangeStreamNotification | undefined {
  if (!event?.documentKey?._id) return;
  const notification: ChangeStreamNotification = {
    id: event.documentKey._id,
    operationType: event.operationType,
  };
  if (event.operationType === 'update') {
    notification.content = event.updateDescription?.updatedFields;
  } else if (event.operationType === 'insert' && event.fullDocument) {
    const { _id, ...document } = event.fullDocument;
    notification.content = _id ? { ...document, id: _id } : document;
  }
  return notification;
}

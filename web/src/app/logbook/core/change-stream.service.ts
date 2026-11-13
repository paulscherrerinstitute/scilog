import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subscription } from 'rxjs';
import { webSocket, WebSocketSubject } from 'rxjs/webSocket';
import { WidgetItemConfig } from '@model/config';
import { ServerSettingsService } from '@shared/config/server-settings.service';
import { SnackbarService } from '@shared/snackbar.service';
import { ChangeStreamNotification } from './changestreamnotification.model';

type ChangeEvent = {
  documentKey: { _id: string };
  operationType: string;
  updateDescription?: { updatedFields: ChangeStreamNotification['content'] };
  fullDocument?: ChangeStreamNotification['content'] & { _id?: string };
};

type SocketMessage = {
  'new-notification'?: ChangeEvent;
  ping?: string;
  message?: { join: string; token: string | null; config: WidgetItemConfig };
};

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
    onReconnect?: () => void,
  ): Observable<ChangeStreamNotification> {
    return new Observable<ChangeStreamNotification>((observer) => {
      const connection = Symbol();
      let disconnected = false;
      let socket: WebSocketSubject<SocketMessage>;
      let transport: Subscription;
      let watchdog: ReturnType<typeof setTimeout>;
      let retry: ReturnType<typeof setTimeout>;

      const scheduleReconnect = () => {
        clearTimeout(watchdog);
        if (observer.closed || retry !== undefined) return;
        retry = setTimeout(() => {
          retry = undefined;
          disconnected = true;
          this.snackBar.showServerMessage(connection);
          connect();
        }, 10_000);
      };

      const watchForPing = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => {
          transport.unsubscribe();
          scheduleReconnect();
        }, 30_000);
      };

      const connect = () => {
        socket = webSocket<SocketMessage>(this.serverSettings.getSocketAddress());
        transport = socket.subscribe({
          next: (data) => {
            if (data['new-notification'])
              observer.next(parseNotification(data['new-notification']));
            if ('ping' in data) {
              watchForPing();
              if (disconnected) {
                disconnected = false;
                this.snackBar.hideServerMessage(connection);
                onReconnect?.();
              }
            }
          },
          error: scheduleReconnect,
          complete: scheduleReconnect,
        });
        socket.next({
          message: { join: logbookId, token: localStorage.getItem('id_token'), config },
        });
        watchForPing();
      };

      connect();
      return () => {
        clearTimeout(watchdog);
        clearTimeout(retry);
        transport?.unsubscribe();
        if (disconnected) this.snackBar.hideServerMessage(connection, false);
      };
    }).pipe(takeUntilDestroyed(this.destroyRef));
  }
}

function parseNotification(event: ChangeEvent): ChangeStreamNotification {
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

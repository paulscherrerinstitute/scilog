import { Injectable } from '@angular/core';
import { MatSnackBar, TextOnlySnackBar, MatSnackBarRef } from '@angular/material/snack-bar';

@Injectable({
  providedIn: 'root',
})
export class SnackbarService {
  private readonly disconnected = new Set<symbol>();
  private protocolMessage: MatSnackBarRef<TextOnlySnackBar> | undefined;
  private serverMessage: MatSnackBarRef<TextOnlySnackBar> | undefined;

  constructor(private matSnackbar: MatSnackBar) {}

  showServerMessage(connection: symbol) {
    this.disconnected.add(connection);
    if (this.serverMessage || this.protocolMessage) return;
    const warning = this.showSnackbarMessage('Lost connection to server.', 'warning', null);
    this.serverMessage = warning;
    warning.afterDismissed().subscribe(() => {
      if (this.serverMessage === warning) this.serverMessage = undefined;
    });
  }

  hideServerMessage(connection: symbol, reconnected = true) {
    if (!this.disconnected.delete(connection) || this.disconnected.size > 0) return;
    const warning = this.serverMessage;
    this.serverMessage = undefined;
    warning?.dismiss();
    if (reconnected) {
      this.showSnackbarMessage('Successfully connected to server.', 'resolved');
    }
  }

  /** Keep the required refresh visible until the user dismisses it or reloads. */
  showProtocolMismatchMessage(): void {
    if (this.protocolMessage) return;
    const message = this.showSnackbarMessage(
      'Live updates changed. Refresh to reconnect.',
      'warning',
      null,
    );
    this.protocolMessage = message;
    message.afterDismissed().subscribe(() => {
      if (this.protocolMessage === message) this.protocolMessage = undefined;
    });
  }

  /** A passing notice with one action. It stands back while a warning that has to stay is up. */
  showNotice(
    message: string,
    action: string,
    duration: number,
  ): MatSnackBarRef<TextOnlySnackBar> | undefined {
    if (this.serverMessage || this.protocolMessage) return undefined;
    return this.matSnackbar.open(message, action, { duration, verticalPosition: 'top' });
  }

  // Set a `null` duration for sticky notifications that stay until Dismissed
  showSnackbarMessage(
    message: string,
    messageClass: 'warning' | 'resolved',
    duration: number | null = 4000,
  ): MatSnackBarRef<TextOnlySnackBar> {
    if (this.protocolMessage) return this.protocolMessage;
    return this.matSnackbar.open(message, 'Dismiss', {
      duration: duration ?? undefined,
      horizontalPosition: 'center',
      verticalPosition: 'top',
      panelClass: [`${messageClass}-snackbar`],
    });
  }
}

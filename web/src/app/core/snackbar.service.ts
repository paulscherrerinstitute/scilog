import { Injectable } from '@angular/core';
import { MatSnackBar, TextOnlySnackBar, MatSnackBarRef } from '@angular/material/snack-bar';

@Injectable({
  providedIn: 'root',
})
export class SnackbarService {
  private readonly disconnected = new Set<symbol>();
  private serverMessage: MatSnackBarRef<TextOnlySnackBar> | undefined;

  constructor(private matSnackbar: MatSnackBar) {}

  showServerMessage(connection: symbol) {
    this.disconnected.add(connection);
    if (this.serverMessage) return;

    const warning = this.showSnackbarMessage('Lost connection to server.', 'warning', null);
    this.serverMessage = warning;
    warning.afterDismissed().subscribe(() => {
      if (this.serverMessage === warning) this.serverMessage = undefined;
    });
  }

  hideServerMessage(connection: symbol, reconnected = true) {
    if (!this.disconnected.delete(connection) || this.disconnected.size > 0) return;
    const warning = this.serverMessage;
    if (!warning) return;

    this.serverMessage = undefined;
    warning.dismiss();
    if (reconnected) {
      this.showSnackbarMessage('Successfully connected to server.', 'resolved');
    }
  }

  // Set a `null` duration for sticky notifications that stay until Dismissed
  showSnackbarMessage(
    message: string,
    messageClass: 'warning' | 'resolved',
    duration: number | null = 4000,
  ): MatSnackBarRef<TextOnlySnackBar> {
    return this.matSnackbar.open(message, 'Dismiss', {
      duration: duration ?? undefined,
      horizontalPosition: 'center',
      verticalPosition: 'top',
      panelClass: [`${messageClass}-snackbar`],
    });
  }
}

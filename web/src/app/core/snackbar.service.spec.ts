import { Subject } from 'rxjs';
import { TestBed } from '@angular/core/testing';

import { SnackbarService } from './snackbar.service';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';

describe('SnackbarService', () => {
  let service: SnackbarService;
  let matSnackbar: MatSnackBar;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MatSnackBarModule, BrowserAnimationsModule],
    });
    service = TestBed.inject(SnackbarService);
    matSnackbar = TestBed.inject(MatSnackBar);
    vi.spyOn(matSnackbar, 'open').mockReturnValue(undefined);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('connection status', () => {
    let warning: { dismiss: ReturnType<typeof vi.fn>; afterDismissed: () => Subject<void> };
    let dismissed: Subject<void>;
    beforeEach(() => {
      dismissed = new Subject<void>();
      warning = { dismiss: vi.fn().mockName('dismiss'), afterDismissed: () => dismissed };
      (matSnackbar.open as ReturnType<typeof vi.fn>).mockReturnValue(warning);
    });

    it('keeps the warning until every disconnected subscription recovers', () => {
      const first = Symbol();
      const second = Symbol();
      service.showServerMessage(first);
      service.showServerMessage(second);
      expect(matSnackbar.open).toHaveBeenCalledTimes(1);
      service.hideServerMessage(first);
      expect(warning.dismiss).not.toHaveBeenCalled();
      service.hideServerMessage(second);
      expect(warning.dismiss).toHaveBeenCalledTimes(1);
      expect(matSnackbar.open).toHaveBeenCalledTimes(2);
    });

    it('does not report recovery when a disconnected widget is closed', () => {
      const connection = Symbol();
      service.showServerMessage(connection);
      service.hideServerMessage(connection, false);
      expect(warning.dismiss).toHaveBeenCalled();
      expect(matSnackbar.open).toHaveBeenCalledTimes(1);
    });

    it('reports actual recovery even if the warning was manually dismissed', () => {
      const connection = Symbol();
      service.showServerMessage(connection);
      dismissed.next();
      service.hideServerMessage(connection);
      expect(matSnackbar.open).toHaveBeenCalledTimes(2);
      expect(warning.dismiss).not.toHaveBeenCalled();
    });

    it('ignores repeated recovery notifications', () => {
      const connection = Symbol();
      service.showServerMessage(connection);
      service.hideServerMessage(connection);
      service.hideServerMessage(connection);
      expect(matSnackbar.open).toHaveBeenCalledTimes(2);
    });
  });

  describe('protocol refresh requirement', () => {
    let dismissed: Subject<void>;
    let warning: { dismiss: ReturnType<typeof vi.fn>; afterDismissed: () => Subject<void> };
    beforeEach(() => {
      dismissed = new Subject<void>();
      warning = { dismiss: vi.fn().mockName('dismiss'), afterDismissed: () => dismissed };
      (matSnackbar.open as ReturnType<typeof vi.fn>).mockReturnValue(warning);
    });
    it('keeps the refresh instruction when another action or connection posts a toast', () => {
      service.showProtocolMismatchMessage();
      service.showSnackbarMessage('Saved', 'resolved');
      const connection = Symbol();
      service.showServerMessage(connection);
      service.hideServerMessage(connection);
      service.showProtocolMismatchMessage();
      expect(matSnackbar.open).toHaveBeenCalledTimes(1);
      expect(warning.dismiss).not.toHaveBeenCalled();
    });
    it('allows ordinary messages after the user explicitly dismisses the refresh instruction', () => {
      service.showProtocolMismatchMessage();
      dismissed.next();
      service.showSnackbarMessage('Saved', 'resolved');
      expect(matSnackbar.open).toHaveBeenCalledTimes(2);
    });
  });

  describe('showNotice', () => {
    const warning = () => ({ dismiss: vi.fn(), afterDismissed: () => new Subject<void>() });

    it('opens a passing notice with its action', () => {
      service.showNotice('Sent.', 'Show all', 8000);

      expect(matSnackbar.open).toHaveBeenCalledExactlyOnceWith('Sent.', 'Show all', {
        duration: 8000,
        verticalPosition: 'top',
      });
    });

    it.each([
      ['the connection is lost', () => service.showServerMessage(Symbol())],
      ['a refresh is required', () => service.showProtocolMismatchMessage()],
    ])('stands back while %s', (_, warn) => {
      const sticky = warning();
      (matSnackbar.open as ReturnType<typeof vi.fn>).mockReturnValue(sticky);
      warn();

      expect(service.showNotice('Sent.', 'Show all', 8000)).toBeUndefined();
      expect(matSnackbar.open).toHaveBeenCalledTimes(1);
      expect(sticky.dismiss).not.toHaveBeenCalled();
    });
  });

  describe('showSnackbarMessage', () => {
    it('opens a snackbar with the 4s default duration when none is given', () => {
      service.showSnackbarMessage('Edit successful', 'resolved');

      expect(matSnackbar.open).toHaveBeenCalledWith('Edit successful', 'Dismiss', {
        duration: 4000,
        horizontalPosition: 'center',
        verticalPosition: 'top',
        panelClass: ['resolved-snackbar'],
      });
    });

    it('opens a sticky snackbar (no auto-dismiss) when duration is null', () => {
      service.showSnackbarMessage('Lost connection to server.', 'warning', null);

      expect(matSnackbar.open).toHaveBeenCalledWith('Lost connection to server.', 'Dismiss', {
        duration: undefined,
        horizontalPosition: 'center',
        verticalPosition: 'top',
        panelClass: ['warning-snackbar'],
      });
    });

    it('derives the panel class from the message class', () => {
      service.showSnackbarMessage('Invalid keys', 'warning');

      expect(matSnackbar.open).toHaveBeenCalledWith(
        'Invalid keys',
        'Dismiss',
        expect.objectContaining({ panelClass: ['warning-snackbar'] }),
      );
    });
  });
});

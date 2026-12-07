import { Component, inject } from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogActions,
  MatDialogClose,
  MatDialogContent,
  MatDialogTitle,
} from '@angular/material/dialog';
import { MatButton } from '@angular/material/button';
import { firstValueFrom } from 'rxjs';

export interface ConfirmDialogData {
  /** The question, naming what is affected: "Delete this entry?" */
  title: string;
  /** What happens if the person goes ahead. */
  message?: string;
  /** The action in its own words: "Delete entry". */
  confirmLabel: string;
  cancelLabel?: string;
  /** Marks an action that destroys something. */
  danger?: boolean;
}

/** Asks before something that cannot be taken back. */
@Component({
  selector: 'app-confirm-dialog',
  imports: [MatDialogTitle, MatDialogContent, MatDialogActions, MatDialogClose, MatButton],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    @if (data.message) {
      <mat-dialog-content>
        <p>{{ data.message }}</p>
      </mat-dialog-content>
    }
    <mat-dialog-actions align="end">
      <button mat-button cdkFocusInitial [mat-dialog-close]="false">
        {{ data.cancelLabel ?? 'Cancel' }}
      </button>
      <button mat-flat-button [class.sl-danger]="data.danger" [mat-dialog-close]="true">
        {{ data.confirmLabel }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    p {
      color: var(--sl-text-2);
      line-height: 1.5;
    }
  `,
})
export class ConfirmDialogComponent {
  protected readonly data = inject<ConfirmDialogData>(MAT_DIALOG_DATA);
}

/** Opens the confirmation and resolves to true only when the person confirmed. */
export async function confirmWith(dialog: MatDialog, data: ConfirmDialogData): Promise<boolean> {
  const ref = dialog.open(ConfirmDialogComponent, { data, width: '440px', maxWidth: '94vw' });
  return (await firstValueFrom(ref.afterClosed())) === true;
}

import {
  signal,
  inject,
  DestroyRef,
  Component,
  Inject,
  ChangeDetectionStrategy,
} from '@angular/core';
import {
  MatDialogRef,
  MAT_DIALOG_DATA,
  MatDialogTitle,
  MatDialogContent,
  MatDialogActions,
} from '@angular/material/dialog';

import { Basesnippets } from '@model/basesnippets';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-snippet-dashboard-name',
  templateUrl: './snippet-dashboard-name.component.html',
  styleUrls: ['./snippet-dashboard-name.component.scss'],
  imports: [
    MatDialogTitle,
    CdkScrollable,
    MatDialogContent,
    MatFormField,
    MatLabel,
    MatInput,
    FormsModule,
    MatDialogActions,
    MatButton,
  ],
})
export class SnippetDashboardNameComponent {
  private readonly destroyRef = inject(DestroyRef);
  readonly saving = signal(false);
  readonly failed = signal(false);
  name: string;

  constructor(
    @Inject(MAT_DIALOG_DATA) private readonly data: Basesnippets,
    private readonly dialogRef: MatDialogRef<SnippetDashboardNameComponent>,
    private readonly dataService: LogbookItemDataService,
  ) {
    this.name = data.dashboardName ?? '';
  }

  /** Discard the local draft unless a save is pending. */
  cancelClick(): void {
    if (!this.saving()) this.dialogRef.close();
  }

  /** Apply the submitted name to the source only after a successful PATCH. */
  async saveClick(): Promise<void> {
    if (this.saving()) return;
    const { id } = this.data;
    if (!id) {
      this.failed.set(true);
      return;
    }
    const dashboardName = this.name;
    let closing = false;
    const previous = this.dialogRef.disableClose;
    this.dialogRef.disableClose = true;
    this.saving.set(true);
    this.failed.set(false);
    try {
      await this.dataService.uploadParagraph({ dashboardName }, id);
      if (this.destroyRef.destroyed || this.data.id !== id) return;
      this.data.dashboardName = dashboardName;
      closing = true;
      this.dialogRef.close();
    } catch {
      this.failed.set(true);
    } finally {
      if (!closing) {
        this.dialogRef.disableClose = previous;
        this.saving.set(false);
      }
    }
  }
}

import {
  Component,
  inject,
  DestroyRef,
  signal,
  ElementRef,
  Inject,
  ViewChild,
  ChangeDetectionStrategy,
} from '@angular/core';
import {
  MatDialogRef,
  MatDialogState,
  MAT_DIALOG_DATA,
  MatDialogActions,
  MatDialogContent,
  MatDialogTitle,
} from '@angular/material/dialog';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { DatePipe } from '@angular/common';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatProgressBar } from '@angular/material/progress-bar';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { HttpErrorResponse } from '@angular/common/http';
import { LoopBackError } from '@model/loopback-error';
import { AppConfigService } from 'src/app/app-config.service';
import { ScicatExportComponent } from './scicat-export/scicat-export.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-export-dialog',
  templateUrl: './export-dialog.component.html',
  styleUrls: ['./export-dialog.component.scss'],
  providers: [DatePipe],
  imports: [
    CdkScrollable,
    MatDialogTitle,
    MatDialogContent,
    MatDialogActions,
    MatProgressBar,
    MatButton,
    MatIcon,
    ScicatExportComponent,
  ],
})
export class ExportDialogComponent {
  config: any;
  private readonly destroyRef = inject(DestroyRef);
  readonly inProgress = signal(false);
  readonly errMessage = signal<string | undefined>(undefined);
  showScicatExport = false;

  @ViewChild('downloadLink') private downloadLink: ElementRef;

  constructor(
    @Inject(MAT_DIALOG_DATA) public data,
    private logbookItemDataService: LogbookItemDataService,
    private dialogRef: MatDialogRef<ExportDialogComponent>,
    private datePipe: DatePipe,
    private appConfigService: AppConfigService,
  ) {
    this.config = data;
  }

  get scicatEnabled(): boolean {
    const scicat = this.appConfigService.getScicatSettings();
    return !!scicat?.rocrateBaseURL && !!scicat?.lbBaseURL && !!scicat?.frontendBaseURL;
  }

  close(): void {
    this.dialogRef.close();
  }

  /** Download one archive at a time while the dialog is open. */
  async exportData(option: 'pdf' | 'eln'): Promise<void> {
    if (this.inProgress() || (option === 'eln' && !this.config.filter.targetId)) return;
    this.inProgress.set(true);
    this.errMessage.set(undefined);
    try {
      const blob =
        option === 'pdf'
          ? await this.logbookItemDataService.exportLogbook(option, this.config, 0, Infinity)
          : await this.logbookItemDataService.exportELN(this.config.filter.targetId);
      if (this.destroyRef.destroyed || this.dialogRef.getState() !== MatDialogState.OPEN) return;
      const url = window.URL.createObjectURL(blob);
      try {
        const link = this.downloadLink.nativeElement;
        link.href = url;
        link.download = `export - ${this.datePipe.transform(
          Date.now(),
          'yyyy-MM-dd hh:mm:ss z',
        )}${option === 'eln' ? '.eln' : ''}`;
        link.click();
      } finally {
        window.URL.revokeObjectURL(url);
      }
      this.close();
    } catch (err) {
      console.error('Export failed', err);
      this.errMessage.set(await this.describeError(err));
    } finally {
      this.inProgress.set(false);
    }
  }

  private async describeError(err: unknown): Promise<string> {
    if (!(err instanceof HttpErrorResponse)) {
      return `Export failed: ${err}`;
    }
    const status = err.status ? ` (${err.status})` : '';
    const genericMessage = 'contact support if the problem persists.';
    let message: string;
    try {
      // the server returns a LoopBack error as a JSON blob body
      const blob = await (err.error as Blob).text();
      const body = JSON.parse(blob) as LoopBackError;
      message = body.error.message || genericMessage;
    } catch {
      // unparseable error body: network / CORS error, etc
      message = genericMessage;
    }
    return `Export failed${status}: ${message}`;
  }
}

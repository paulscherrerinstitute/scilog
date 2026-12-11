import {
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  ChangeDetectionStrategy,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { MatProgressBar } from '@angular/material/progress-bar';
import { MatAnchor, MatButton } from '@angular/material/button';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatSelect, MatOption } from '@angular/material/select';
import { MatIcon } from '@angular/material/icon';
import { firstValueFrom, map } from 'rxjs';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { ScicatService } from '@shared/scicat.service';
import { RocrateService } from '@shared/rocrate.service';
import { SnackbarService } from '@shared/snackbar.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ScicatAuthService } from '@shared/auth-services/scicat-auth.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-scicat-export',
  templateUrl: './scicat-export.component.html',
  styleUrls: ['./scicat-export.component.scss'],
  imports: [
    MatProgressBar,
    MatButton,
    MatAnchor,
    MatFormField,
    MatLabel,
    MatSelect,
    MatOption,
    MatIcon,
  ],
})
export class ScicatExportComponent implements OnInit {
  @Input() logbookId: string;
  @Output() closed = new EventEmitter<void>();

  inProgress = false;
  loadingGroups = false;
  accessGroups: string[] = [];
  ownerGroup: string | null = null;
  readonly maxLinkedDatasets = 100;
  loadingLinkedDatasets = false;
  linkedDatasetPids: string[] = [];
  linkedDatasetsError = false;
  createdPid: string | null = null;
  datasetUrl: string | null = null;
  errorMessage: string | null = null;
  showResult = false;

  constructor(
    private logbookItemDataService: LogbookItemDataService,
    private scicatService: ScicatService,
    private rocrateService: RocrateService,
    private snackBar: SnackbarService,
    private logbookInfoService: LogbookInfoService,
    protected scicatAuth: ScicatAuthService,
  ) {}

  async ngOnInit(): Promise<void> {
    if (this.scicatAuth.loggedIn()) {
      await Promise.all([this.loadAccessGroups(), this.loadLinkedDatasets()]);
    }
  }

  get canSubmit(): boolean {
    return (
      !!this.ownerGroup &&
      !this.inProgress &&
      !this.loadingLinkedDatasets &&
      !this.linkedDatasetsError
    );
  }

  get linkedDatasetsLimitReached(): boolean {
    return this.linkedDatasetPids.length >= this.maxLinkedDatasets;
  }

  private async loadLinkedDatasets(): Promise<void> {
    this.loadingLinkedDatasets = true;
    this.linkedDatasetsError = false;
    try {
      this.linkedDatasetPids = await firstValueFrom(
        this.scicatService
          .getUserLinkedDatasetsSummary(this.logbookId, this.maxLinkedDatasets)
          .pipe(map((datasets) => datasets.map((dataset) => dataset.pid))),
      );
    } catch (err) {
      this.linkedDatasetPids = [];
      this.linkedDatasetsError = true;
    } finally {
      this.loadingLinkedDatasets = false;
    }
  }

  private async loadAccessGroups(): Promise<void> {
    this.loadingGroups = true;
    try {
      const user = await firstValueFrom(this.scicatService.getMyself());
      this.accessGroups = user?.profile?.accessGroups ?? [];
      // SciCat access groups can differ from the SciLog ownerGroup, so only preselect the
      // logbook's ownerGroup when the user actually has it as a SciCat access group.
      const logbookOwnerGroup = this.logbookInfoService.logbookInfo?.ownerGroup;
      this.ownerGroup = this.accessGroups.includes(logbookOwnerGroup) ? logbookOwnerGroup : null;
    } catch (err) {
      this.accessGroups = [];
      this.ownerGroup = null;
      this.snackBar.showSnackbarMessage(
        'Could not load your SciCat access groups. Please make sure you are logged in to SciCat.',
        'warning',
      );
    } finally {
      this.loadingGroups = false;
    }
  }

  async submit(): Promise<void> {
    if (!this.canSubmit) return;
    this.inProgress = true;
    this.errorMessage = null;
    try {
      const zip = await this.logbookItemDataService.exportScicatRoCrate(
        this.logbookId,
        this.linkedDatasetPids,
      );
      const pid = await firstValueFrom(this.rocrateService.importRoCrate(zip, this.ownerGroup));
      this.createdPid = pid;
      this.datasetUrl = this.scicatService.getDatasetDetailPageUrl(pid);
      this.snackBar.showSnackbarMessage('Dataset created in SciCat', 'resolved');
    } catch (err) {
      this.createdPid = null;
      this.errorMessage = this.describeError(err);
      this.snackBar.showSnackbarMessage('Export to SciCat failed', 'warning');
    } finally {
      this.inProgress = false;
      this.showResult = true;
    }
  }

  close(): void {
    this.closed.emit();
  }

  private describeError(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      // The scicat-rocrate service returns a ValidationReport ({ isValid, errors: [...] }) on
      // 422; other statuses may send a string, JSON, or nothing. Dump whatever is there.
      const body = err.error;
      const detail = typeof body === 'string' ? body : body ? JSON.stringify(body) : err.message;
      return `The export failed (HTTP ${err.status}): ${detail}`;
    }
    if (err instanceof Error) {
      return `The export failed: ${err}`;
    }
    return `The export failed: ${JSON.stringify(err)}`;
  }
}

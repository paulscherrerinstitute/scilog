import { ChangeDetectorRef, inject } from '@angular/core';
import { Component, computed, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { MatSelectChange, MatSelect, MatOption } from '@angular/material/select';
import {
  type Dataset,
  ScicatService,
  type ScicatUser,
  type DatasetSummary,
} from '@shared/scicat.service';
import { DatePipe } from '@angular/common';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatCardModule } from '@angular/material/card';
import { MatAnchor, MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ScicatAuthService } from '@shared/auth-services/scicat-auth.service';
import { switchMap } from 'rxjs/operators';
import { MatTooltip } from '@angular/material/tooltip';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { FormsModule } from '@angular/forms';
import { SnackbarService } from '@shared/snackbar.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-scicat-viewer',
  templateUrl: './scicat-viewer.component.html',
  styleUrls: ['./scicat-viewer.component.css'],
  imports: [
    FormsModule,
    MatFormField,
    MatLabel,
    MatSelect,
    MatOption,
    MatCardModule,
    MatCheckboxModule,
    MatAnchor,
    MatButton,
    MatIcon,
    MatProgressSpinner,
    DatePipe,
    MatTooltip,
  ],
})
export class ScicatViewerComponent implements OnInit {
  private readonly cdr = inject(ChangeDetectorRef);
  constructor(
    private scicatService: ScicatService,
    private logbookInfoService: LogbookInfoService,
    private snackbarService: SnackbarService,
    protected scicatAuth: ScicatAuthService,
  ) {}

  scicatUser: ScicatUser | null = null;
  datasetSummary = signal<DatasetSummary[]>([]);
  selectedDataset: Dataset | null = null;
  datasetFetching = false;
  private proposalLinkedPids = new Set<string>();
  private userLinkedPids = signal<Set<string>>(new Set());

  showProposalLinked = signal(false);
  showUserLinked = signal(false);

  filteredDatasetSummary = computed(() => {
    const showProposalLinked = this.showProposalLinked();
    const showUserLinked = this.showUserLinked();
    if (!showProposalLinked && !showUserLinked) {
      return this.datasetSummary();
    }
    return this.datasetSummary().filter((ds) => {
      if (showProposalLinked && this.proposalLinkedPids.has(ds.pid)) {
        return true;
      }
      if (showUserLinked && this.userLinkedPids().has(ds.pid)) {
        return true;
      }
      return false;
    });
  });

  ngOnInit(): void {
    this.scicatService.getMyself().subscribe({
      next: (data: ScicatUser) => {
        this.scicatUser = data;
        this.cdr.markForCheck();
      },
      error: (_err) => {
        this.scicatUser = null;
        this.cdr.markForCheck();
      },
    });

    const ownerGroup = this.logbookInfoService.logbookInfo.ownerGroup;
    const logbookId = this.logbookInfoService.logbookInfo.id;

    this.scicatService
      .getDatasetsSummary()
      .pipe(
        switchMap((datasets: DatasetSummary[]) => {
          this.datasetSummary.set(datasets);
          return this.scicatService.getProposalLinkedDatasets(ownerGroup);
        }),
        switchMap((proposalDatasets: DatasetSummary[]) => {
          if (proposalDatasets?.length) {
            this.proposalLinkedPids = new Set(proposalDatasets.map((d) => d.pid));
            this.addUniqueToDatasetSummary(proposalDatasets);
            // select the first proposal-linked dataset by default
            this.onDatasetSelect({ value: proposalDatasets[0].pid } as MatSelectChange);
          }
          return this.scicatService.getUserLinkedDatasetsSummary(logbookId);
        }),
      )
      .subscribe({
        next: (userLinkedDatasets: DatasetSummary[]) => {
          if (!userLinkedDatasets?.length) return;
          this.userLinkedPids.set(new Set(userLinkedDatasets.map((d) => d.pid)));
          this.addUniqueToDatasetSummary(userLinkedDatasets);
          // select the first user-linked dataset by default, if no proposal-linked dataset is selected
          if (!this.selectedDataset) {
            this.onDatasetSelect({ value: userLinkedDatasets[0].pid } as MatSelectChange);
          }
        },
        error: (err) => {
          console.error('Error fetching datasets or linked datasets', err);
          this.snackbarService.showSnackbarMessage(
            'Error fetching datasets or linked datasets',
            'warning',
          );
        },
      });
  }

  // prepend `datasets` to this.datasetSummary that are not already present
  private addUniqueToDatasetSummary(datasets: DatasetSummary[]): void {
    const existingPids = new Set(this.datasetSummary().map((d) => d.pid));
    const datasetsToAdd = datasets.filter((ds) => !existingPids.has(ds.pid));
    this.datasetSummary.set([...datasetsToAdd, ...this.datasetSummary()]);
  }

  isProposalLinkedDataset(pid: string): boolean {
    return this.proposalLinkedPids.has(pid);
  }

  isUserLinkedDataset(pid: string): boolean {
    return this.userLinkedPids().has(pid);
  }

  hasWriteAccess(dataset: Dataset): boolean {
    if (!this.scicatAuth.loggedIn() || !this.scicatUser) return false;
    return this.scicatUser.profile.accessGroups.includes(dataset.ownerGroup);
  }

  get scicatDatasetUrl(): string {
    return this.scicatService.getDatasetDetailPageUrl(this.selectedDataset?.pid);
  }

  get scicatProposalUrl(): string {
    return this.scicatService.getProposalPageUrl(this.selectedDataset?.proposalId);
  }

  onDatasetSelect(event: MatSelectChange): void {
    const selectedPid = event.value;
    this.datasetFetching = true;
    this.selectedDataset = null;
    this.scicatService.getDataset(selectedPid).subscribe({
      next: (data: Dataset) => {
        this.selectedDataset = data;
        this.datasetFetching = false;
        this.cdr.markForCheck();
      },
      error: () => {
        this.snackbarService.showSnackbarMessage('Error fetching dataset details', 'warning');
        this.datasetFetching = false;
        this.cdr.markForCheck();
      },
    });
  }

  linkLogbook(): void {
    if (!this.selectedDataset) return;
    const logbookId = this.logbookInfoService.logbookInfo.id;
    this.scicatService.linkLogbookToDataset(logbookId, this.selectedDataset.pid).subscribe({
      next: () => {
        this.userLinkedPids.update((set) => new Set([...set, this.selectedDataset!.pid]));
        this.snackbarService.showSnackbarMessage(
          'Logbook linked to dataset successfully',
          'resolved',
        );
      },
      error: (err) => {
        console.log('Error linking logbook to dataset', err);
        this.snackbarService.showSnackbarMessage('Error linking logbook to dataset', 'warning');
      },
    });
  }

  unlinkLogbook(): void {
    if (!this.selectedDataset) return;
    const logbookId = this.logbookInfoService.logbookInfo.id;
    const pid = this.selectedDataset.pid;
    this.scicatService.unlinkLogbookFromDataset(logbookId, pid).subscribe({
      next: () => {
        this.userLinkedPids.update((set) => {
          const next = new Set(set);
          next.delete(pid);
          return next;
        });
        this.snackbarService.showSnackbarMessage(
          'Logbook unlinked from dataset successfully',
          'resolved',
        );
      },
      error: (err) => {
        console.log('Error unlinking logbook from dataset', err);
        this.snackbarService.showSnackbarMessage('Error unlinking logbook from dataset', 'warning');
      },
    });
  }
}

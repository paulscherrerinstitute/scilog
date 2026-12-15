import {
  Component,
  computed,
  linkedSignal,
  inject,
  DestroyRef,
  effect,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { MatSelectChange, MatSelect, MatOption } from '@angular/material/select';
import {
  type Dataset,
  ScicatService,
  type ScicatUser,
  type DatasetSummary,
} from '@shared/scicat.service';
import { DatePipe } from '@angular/common';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatAnchor, MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ScicatAuthService } from '@shared/auth-services/scicat-auth.service';
import { rxResource } from '@angular/core/rxjs-interop';
import { finalize, of } from 'rxjs';
import { MatTooltip } from '@angular/material/tooltip';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { FormsModule } from '@angular/forms';
import { SnackbarService } from '@shared/snackbar.service';
import { fileSize } from '@shared/format/size';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-scicat-viewer',
  templateUrl: './scicat-viewer.component.html',
  styleUrls: ['./scicat-viewer.component.scss'],
  imports: [
    FormsModule,
    MatFormField,
    MatLabel,
    MatSelect,
    MatOption,
    MatCheckboxModule,
    MatAnchor,
    MatButton,
    MatIcon,
    MatProgressSpinner,
    DatePipe,
    MatTooltip,
  ],
})
export class ScicatViewerComponent {
  constructor(
    private scicatService: ScicatService,
    private logbookInfoService: LogbookInfoService,
    private snackbarService: SnackbarService,
    protected scicatAuth: ScicatAuthService,
  ) {}

  private readonly destroyRef = inject(DestroyRef);
  private readonly session = computed(
    () => ({
      account: this.scicatAuth.session(),
      id: this.logbookInfoService.logbookInfo?.id,
      group: this.logbookInfoService.logbookInfo?.ownerGroup,
    }),
    { equal: (a, b) => a.account === b.account && a.id === b.id && a.group === b.group },
  );
  private readonly user = rxResource({
    params: () => this.scicatAuth.session() ?? undefined,
    stream: () => this.scicatService.getMyself(),
  });
  private readonly summaries = rxResource({
    params: this.scicatAuth.session,
    stream: () => this.scicatService.getDatasetsSummary(),
  });
  private readonly proposal = rxResource({
    params: this.session,
    stream: ({ params }) =>
      params.group ? this.scicatService.getProposalLinkedDatasets(params.group) : of([]),
  });
  protected readonly linked = rxResource({
    params: this.session,
    stream: ({ params }) =>
      params.id ? this.scicatService.getUserLinkedDatasetsSummary(params.id) : of([]),
  });
  private readonly proposalRows = computed(() =>
    this.proposal.hasValue() ? this.proposal.value() : [],
  );
  private readonly linkedRows = computed(() => (this.linked.hasValue() ? this.linked.value() : []));
  private readonly proposalLinkedPids = computed(
    () => new Set(this.proposalRows().map((row) => row.pid)),
  );
  private readonly userLinkedPids = linkedSignal(
    () => new Set(this.linkedRows().map((row) => row.pid)),
  );
  readonly datasetSummary = computed(() => {
    const rows = this.summaries.hasValue() ? [...this.summaries.value()] : [];
    const seen = new Set(rows.map((row) => row.pid));
    for (const extra of [this.proposalRows(), this.linkedRows()]) {
      const unique = extra.filter((row) => {
        if (seen.has(row.pid)) return false;
        seen.add(row.pid);
        return true;
      });
      rows.unshift(...unique);
    }
    return rows;
  });
  private readonly selection = linkedSignal<string | undefined>(() => {
    this.session();
    return undefined;
  });
  private readonly pid = computed(
    () =>
      this.selection() ??
      this.proposalRows()[0]?.pid ??
      (!this.proposal.isLoading() ? this.linkedRows()[0]?.pid : undefined),
  );
  protected readonly detail = rxResource({
    params: () => (this.pid() ? { pid: this.pid(), session: this.session() } : undefined),
    stream: ({ params }) => this.scicatService.getDataset(params.pid),
  });
  get selectedDataset(): Dataset | null {
    return this.detail.hasValue() ? this.detail.value() : null;
  }
  get datasetFetching(): boolean {
    return this.detail.isLoading();
  }
  get scicatUser(): ScicatUser | null {
    return this.user.hasValue() ? this.user.value() : null;
  }
  private readonly reportErrors = effect(() => {
    if (this.detail.error())
      this.snackbarService.showSnackbarMessage('The dataset could not be loaded', 'warning');
    if (this.summaries.error() || this.proposal.error() || this.linked.error())
      this.snackbarService.showSnackbarMessage('The datasets could not be loaded', 'warning');
  });

  showProposalLinked = signal(false);
  showUserLinked = signal(false);

  filteredDatasetSummary = computed(() => {
    const showProposalLinked = this.showProposalLinked();
    const showUserLinked = this.showUserLinked();
    if (!showProposalLinked && !showUserLinked) {
      return this.datasetSummary();
    }
    return this.datasetSummary().filter((ds) => {
      if (showProposalLinked && this.proposalLinkedPids().has(ds.pid)) {
        return true;
      }
      if (showUserLinked && this.userLinkedPids().has(ds.pid)) {
        return true;
      }
      return false;
    });
  });

  isProposalLinkedDataset(pid: string): boolean {
    return this.proposalLinkedPids().has(pid);
  }

  isUserLinkedDataset(pid: string): boolean {
    return this.userLinkedPids().has(pid);
  }

  hasWriteAccess(dataset: Dataset): boolean {
    if (!this.scicatAuth.loggedIn() || !this.scicatUser) return false;
    return this.scicatUser.profile.accessGroups.includes(dataset.ownerGroup);
  }

  sizeOf(dataset: Dataset): string {
    return fileSize(dataset.size);
  }

  get scicatDatasetUrl(): string {
    return this.scicatService.getDatasetDetailPageUrl(this.selectedDataset?.pid);
  }

  get scicatProposalUrl(): string {
    return this.scicatService.getProposalPageUrl(this.selectedDataset?.proposalId);
  }

  /** Keep the explicit selection when the summary requests finish. */
  onDatasetSelect(event: MatSelectChange): void {
    if (event.value === this.pid() && this.detail.error()) this.detail.reload();
    this.selection.set(event.value);
  }

  linkLogbook(): void {
    this.setLinked(true);
  }
  unlinkLogbook(): void {
    this.setLinked(false);
  }

  protected readonly linking = linkedSignal(() => {
    this.session();
    return new Set<string>();
  });

  private setLinked(link: boolean): void {
    const pid = this.selectedDataset?.pid;
    const session = this.session();
    const book = session.id;
    if (
      !pid ||
      !book ||
      !session.account?.isCurrent() ||
      this.linked.isLoading() ||
      this.linking().has(pid)
    )
      return;
    const current = (): boolean =>
      !this.destroyRef.destroyed && session === this.session() && session.account.isCurrent();
    const command = link
      ? this.scicatService.linkLogbookToDataset(book, pid)
      : this.scicatService.unlinkLogbookFromDataset(book, pid);
    this.linking.update((pending) => new Set(pending).add(pid));
    command
      .pipe(
        finalize(() => {
          if (!current()) return;
          this.linking.update((pending) => {
            const next = new Set(pending);
            next.delete(pid);
            return next;
          });
        }),
      )
      .subscribe({
        next: () => {
          if (!current()) return;
          this.userLinkedPids.update((previous) => {
            const next = new Set(previous);
            if (link) next.add(pid);
            else next.delete(pid);
            return next;
          });
          this.snackbarService.showSnackbarMessage(
            link ? 'Logbook linked to the dataset' : 'Logbook unlinked from the dataset',
            'resolved',
          );
        },
        error: () => {
          if (current())
            this.snackbarService.showSnackbarMessage(
              link ? 'The logbook could not be linked' : 'The link could not be removed',
              'warning',
            );
        },
      });
  }
}

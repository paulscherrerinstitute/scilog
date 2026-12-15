import { rxResource } from '@angular/core/rxjs-interop';

import {
  Component,
  EventEmitter,
  input,
  linkedSignal,
  inject,
  DestroyRef,
  computed,
  effect,
  signal,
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
export class ScicatExportComponent {
  readonly logbookId = input.required<string>();
  private readonly destroyRef = inject(DestroyRef);
  @Output() closed = new EventEmitter<void>();

  protected readonly inProgress = signal(false);
  private readonly scope = computed(() => {
    const session = this.scicatAuth.session();
    return session ? { session, id: this.logbookId() } : undefined;
  });
  private readonly profile = rxResource({
    params: () => this.scicatAuth.session() ?? undefined,
    stream: () => this.scicatService.getMyself(),
  });
  get loadingGroups(): boolean {
    return this.profile.isLoading();
  }
  get accessGroups(): string[] {
    return this.profile.hasValue() ? (this.profile.value()?.profile?.accessGroups ?? []) : [];
  }
  ownerGroup: string | null = null;
  readonly maxLinkedDatasets = 100;
  protected readonly linked = rxResource({
    params: this.scope,
    stream: ({ params }) =>
      this.scicatService
        .getUserLinkedDatasetsSummary(params.id, this.maxLinkedDatasets)
        .pipe(map((datasets) => datasets.map(({ pid }) => pid))),
  });
  readonly linkedDatasetPids = computed(() => (this.linked.hasValue() ? this.linked.value() : []));
  createdPid: string | null = null;
  datasetUrl: string | null = null;
  errorMessage: string | null = null;
  readonly showResult = linkedSignal({
    source: this.scope,
    computation: () => false,
  });

  constructor(
    private logbookItemDataService: LogbookItemDataService,
    private scicatService: ScicatService,
    private rocrateService: RocrateService,
    private snackBar: SnackbarService,
    private logbookInfoService: LogbookInfoService,
    protected scicatAuth: ScicatAuthService,
  ) {}

  get canSubmit(): boolean {
    return (
      !!this.scope()?.session.isCurrent() &&
      this.accessGroups.includes(this.ownerGroup) &&
      !this.inProgress() &&
      !this.showResult() &&
      this.linked.hasValue()
    );
  }

  get linkedDatasetsLimitReached(): boolean {
    return this.linkedDatasetPids().length >= this.maxLinkedDatasets;
  }

  private readonly defaults = effect(() => {
    if (this.profile.error())
      this.snackBar.showSnackbarMessage(
        'Could not load your SciCat access groups. Please make sure you are logged in to SciCat.',
        'warning',
      );
    const group = this.logbookInfoService.logbookInfo?.ownerGroup;
    if (!this.ownerGroup || !this.accessGroups.includes(this.ownerGroup))
      this.ownerGroup = this.accessGroups.includes(group) ? group : null;
  });

  /** Export the current logbook and linked datasets to the selected owner group. */
  async submit(): Promise<void> {
    if (!this.canSubmit) return;
    const group = this.ownerGroup;
    const scope = this.scope();
    const current = (): boolean =>
      !this.destroyRef.destroyed && scope === this.scope() && scope.session.isCurrent();
    this.inProgress.set(true);
    this.createdPid = this.datasetUrl = this.errorMessage = null;
    try {
      const zip = await this.logbookItemDataService.exportScicatRoCrate(
        scope.id,
        this.linkedDatasetPids(),
      );
      if (!current()) return;
      const pid = await firstValueFrom(this.rocrateService.importRoCrate(zip, group));
      if (!current()) return;
      this.createdPid = pid;
      this.datasetUrl = this.scicatService.getDatasetDetailPageUrl(pid);
      this.snackBar.showSnackbarMessage('Dataset created in SciCat', 'resolved');
    } catch (err) {
      if (!current()) return;
      this.createdPid = null;
      this.errorMessage = this.describeError(err);
      this.snackBar.showSnackbarMessage('Export to SciCat failed', 'warning');
    } finally {
      this.inProgress.set(false);
      if (current()) this.showResult.set(true);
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

import { inject, Injectable } from '@angular/core';
import { ScicatAuthService } from './auth-services/scicat-auth.service';
import { filter, map, Observable, of, switchMap } from 'rxjs';
import { ServerSettingsService } from './config/server-settings.service';
import {
  DatasetsService,
  OutputDatasetObsoleteDto,
  ProposalsService,
  RelationshipClass,
  UserIdentity,
  UsersService,
} from '@scicatproject/scicat-sdk-ts-angular';
import { HttpContext, HttpContextToken } from '@angular/common/http';

export type Dataset = OutputDatasetObsoleteDto;
export type DatasetSummary = Pick<Dataset, 'pid' | 'datasetName' | 'creationTime'>;
export type ScicatUser = UserIdentity;
type RelationshipSchema = RelationshipClass & { _id: string };

export const IF_UNMODIFIED_SINCE = new HttpContextToken<string>(() => undefined);

@Injectable({
  providedIn: 'root',
})
export class ScicatService {
  constructor(
    private serverSettingsService: ServerSettingsService,
    private datasetsService: DatasetsService,
    private usersService: UsersService,
    private proposalsService: ProposalsService,
  ) {}
  private readonly auth = inject(ScicatAuthService);
  private readonly scicatFrontendBaseUrl = this.serverSettingsService.getScicatFrontendBaseUrl();
  private readonly scilogFrontendBaseUrl = this.serverSettingsService.getScilogFrontendBaseUrl();

  getDatasetsSummary(): Observable<DatasetSummary[]> {
    const filter = JSON.stringify({
      fields: ['pid', 'datasetName', 'creationTime'],
      limits: { limit: 100, order: 'creationTime:desc' },
    });
    return this.datasetsService.datasetsControllerFindAllV3(filter);
  }

  getDataset(pid: string): Observable<Dataset> {
    return this.datasetsService.datasetsControllerFindByIdV3(pid);
  }

  getMyself(): Observable<ScicatUser> {
    return this.usersService.usersControllerGetMyUserIdentityV3() as Observable<ScicatUser>;
  }

  getDatasetDetailPageUrl(pid: string): string {
    return `${this.scicatFrontendBaseUrl}/datasets/${encodeURIComponent(pid)}`;
  }

  getProposalPageUrl(proposalId: string): string {
    return `${this.scicatFrontendBaseUrl}/proposals/${encodeURIComponent(proposalId)}`;
  }

  private getProposalIdForOwnerGroup(ownerGroup: string): Observable<string[]> {
    const filter = JSON.stringify({
      where: { ownerGroup: ownerGroup },
      fields: ['proposalId'],
    });
    return this.proposalsService
      .proposalsControllerFindAllV3(filter)
      .pipe(map((proposals) => proposals.map((proposal) => proposal.proposalId)));
  }

  getProposalLinkedDatasets(ownerGroup: string): Observable<DatasetSummary[]> {
    return this.getProposalIdForOwnerGroup(ownerGroup).pipe(
      switchMap((proposalIds: string[]) => {
        const filter = JSON.stringify({
          where: { proposalId: { inq: proposalIds } },
          fields: ['pid', 'datasetName', 'creationTime'],
        });
        return this.datasetsService.datasetsControllerFindAllV3(filter);
      }),
    );
  }

  getUserLinkedDatasetsSummary(logbookId: string, limit?: number): Observable<DatasetSummary[]> {
    const filter = JSON.stringify({
      where: {
        relationships: { $elemMatch: { relationship: 'Logbook', externalId: logbookId } },
      },
      fields: ['pid', 'datasetName', 'creationTime'],
      ...(limit ? { limits: { limit, order: 'creationTime:desc' } } : {}),
    });
    return this.datasetsService.datasetsControllerFindAllV3(filter);
  }

  // Never patch relationships fetched for a previous account.
  private datasetForUpdate(pid: string): Observable<Dataset> {
    const session = this.auth.session();
    return this.getDataset(pid).pipe(
      filter(() => session === this.auth.session() && !!session?.isCurrent()),
    );
  }

  linkLogbookToDataset(logbookId: string, pid: string): Observable<boolean> {
    return this.datasetForUpdate(pid).pipe(
      switchMap((dataset) => {
        const alreadyLinked = dataset.relationships?.some(
          (rel) => rel.relationship === 'Logbook' && rel.externalId === logbookId,
        );
        if (alreadyLinked) {
          return of(false);
        }
        // the actual relationship object also contains an _id, it must be removed from the update request
        const existingRelationships = ((dataset.relationships ?? []) as RelationshipSchema[]).map(
          ({ _id, ...rest }) => rest,
        );
        const relationshipsUpdate = [
          ...existingRelationships,
          {
            relationship: 'Logbook',
            identifier: `${this.scilogFrontendBaseUrl}/logbooks/${logbookId}/dashboard`,
            identifierType: 'URL',
            entityType: 'Logbook',
            externalId: logbookId,
          },
        ];

        return this.datasetsService
          .datasetsControllerFindByIdAndUpdateV3(
            pid,
            { relationships: relationshipsUpdate },
            undefined,
            undefined,
            {
              context: new HttpContext().set(IF_UNMODIFIED_SINCE, dataset.updatedAt),
            },
          )
          .pipe(map(() => true));
      }),
    );
  }

  unlinkLogbookFromDataset(logbookId: string, pid: string): Observable<boolean> {
    return this.datasetForUpdate(pid).pipe(
      switchMap((dataset) => {
        const existing = ((dataset.relationships ?? []) as RelationshipSchema[]).map(
          ({ _id, ...rest }) => rest,
        );
        const filtered = existing.filter(
          (rel) => !(rel.relationship === 'Logbook' && rel.externalId === logbookId),
        );
        if (filtered.length === existing.length) {
          return of(false);
        }
        return this.datasetsService
          .datasetsControllerFindByIdAndUpdateV3(
            pid,
            { relationships: filtered },
            undefined,
            undefined,
            { context: new HttpContext().set(IF_UNMODIFIED_SINCE, dataset.updatedAt) },
          )
          .pipe(map(() => true));
      }),
    );
  }
}

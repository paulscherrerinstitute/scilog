import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Basesnippets } from '@model/basesnippets';
import { Filesnippet } from '@model/filesnippet';
import { Logbooks } from '@model/logbooks';
import { LinkType } from '@model/paragraphs';
import { ChangeStreamNotification } from '@shared/changestreamnotification.model';
import { ServerSettingsService } from './config/server-settings.service';
import { Tasks } from '@model/tasks';
import { UserPreferences, WidgetItemConfig } from '@model/config';
import { UserInfo } from '@model/user-info';
import { Views } from '@model/views';
import { TagsStat } from '@model/tags';
import { firstValueFrom, map, Observable } from 'rxjs';

/** One viewport range with an independent search term. */
export interface BufferQuery {
  readonly index: number;
  readonly count: number;
  readonly config: WidgetItemConfig;
  readonly search?: string;
}

const json = 'application/json';
const utf8 = json + '; charset=utf-8';

// Deletion notifications can arrive before the API removes or reparents the document.
function activeChildren(parentId: string): { parentId: string; deleted: { neq: boolean } } {
  return { parentId, deleted: { neq: true } };
}

interface SnippetFilter {
  order: string[] | string;
  where: { and: object[] };
  include?: object[];
  skip?: number;
  limit?: number;
}

function pageRange(index: number, count: number): { limit?: number; skip?: number } {
  return { ...(count < Infinity ? { limit: count } : {}), ...(index > 0 ? { skip: index } : {}) };
}

type UploadedFile = Filesnippet & { id: string };

interface Count {
  count: number;
}

@Injectable({
  providedIn: 'root',
})
export class RemoteDataService {
  get imagesLocation(): string {
    return `${this.serverSettings.getServerAddress()}/images`;
  }

  constructor(
    protected httpClient: HttpClient,
    protected serverSettings: ServerSettingsService,
  ) {}

  protected postJson<T>(path: string, payload: object, contentType = json): Promise<T> {
    return firstValueFrom(
      this.httpClient.post<T>(
        this.serverSettings.getServerAddress() + path,
        JSON.stringify(payload),
        { headers: { 'Content-Type': contentType } },
      ),
    );
  }

  protected patchJson(path: string, payload: object, contentType = json): Promise<void> {
    return firstValueFrom(
      this.httpClient.patch<void>(
        this.serverSettings.getServerAddress() + path,
        JSON.stringify(payload),
        { headers: { 'Content-Type': contentType } },
      ),
    );
  }

  protected deleteSnippet(path: string, id: string): Promise<void> {
    return firstValueFrom(
      this.httpClient.delete<void>(this.serverSettings.getServerAddress() + path + '/' + id),
    );
  }

  protected uploadFile(formData: FormData): Promise<UploadedFile> {
    return firstValueFrom(
      this.httpClient.post<UploadedFile>(
        this.serverSettings.getServerAddress() + 'filesnippet/files',
        formData,
        { headers: { accept: json } },
      ),
    );
  }

  protected getSnippets<T>(
    snippetPath: string,
    options: { headers?: HttpHeaders; params?: HttpParams },
  ): Observable<T> {
    return this.httpClient.get<T>(this.serverSettings.getServerAddress() + snippetPath, options);
  }

  protected getJson<T>(path: string, filter?: object, contentType = utf8): Observable<T> {
    return this.getSnippets<T>(path, {
      headers: new HttpHeaders().set('Content-Type', contentType),
      params: filter ? new HttpParams().set('filter', JSON.stringify(filter)) : undefined,
    });
  }

  protected postFilesnippet(payload: Filesnippet, file: File): Promise<UploadedFile> {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('fields', JSON.stringify(payload));
    return this.uploadFile(formData);
  }

  protected _prepareParams(
    config: WidgetItemConfig,
    index: number = 0,
    count: number = Infinity,
    search?: string,
  ): HttpParams {
    const filter = this._prepareFilters(config, index, count, search);
    return new HttpParams().set('filter', JSON.stringify(filter));
  }

  protected _prepareFilters(
    config: WidgetItemConfig,
    index: number = 0,
    count: number = Infinity,
    _search?: string,
  ): SnippetFilter {
    return {
      order: config.view.order === undefined ? ['defaultOrder ASC'] : config.view.order,
      include: [{ relation: 'subsnippets', ...this.addIncludeScope(config.filter) }],
      where: {
        and: [
          ...this.staticFilters(),
          ...this.tagsFilter(config.filter),
          ...this.parentFilter(config.filter),
        ],
      },
      ...pageRange(index, count),
    };
  }

  private staticFilters() {
    return [{ snippetType: { inq: ['paragraph', 'image'] } }, { deleted: false }];
  }

  protected tagsFilter(configFilter: { tags?: string[]; excludeTags?: string[] }) {
    const tagFilter = [];
    if (configFilter?.tags?.length > 0) {
      tagFilter.push({ tags: { inq: configFilter.tags } });
    }
    if (configFilter?.excludeTags?.length > 0) {
      tagFilter.push({ tags: { nin: configFilter.excludeTags } });
    }
    return tagFilter;
  }

  private parentFilter(configFilter: { targetId?: string; additionalLogbooks?: string[] }) {
    const parentIds = [configFilter?.targetId, ...(configFilter?.additionalLogbooks ?? [])].filter(
      (parentId) => parentId,
    );
    if (parentIds.length === 0) return [];
    return [{ parentId: { inq: parentIds } }];
  }

  protected addIncludeScope(configFilter?: { tags?: string[]; excludeTags?: string[] }): object {
    return {
      scope: {
        include: [
          {
            relation: 'subsnippets',
            scope: {
              where: { snippetType: 'edit' },
            },
          },
        ],
      },
    };
  }

  /** Count rows matching the filter. Free-text search uses a separate endpoint. */
  getCount$(config: WidgetItemConfig): Observable<Count> {
    const where = this._prepareFilters(config).where;
    return this.getSnippets<Count>('basesnippets/count', {
      params: new HttpParams().set('where', JSON.stringify(where)),
    });
  }

  async getCount(config: WidgetItemConfig): Promise<Count> {
    return firstValueFrom(this.getCount$(config));
  }
}

abstract class BufferedDataService<
  T extends Basesnippets = Basesnippets,
> extends RemoteDataService {
  private _searchString = '';
  get searchString(): string {
    return this._searchString;
  }
  set searchString(value: string) {
    this._searchString = value ?? '';
  }

  /** Read one range without changing the search term of other callers. */
  getDataBuffer$({ index, count, config, search }: BufferQuery): Observable<T[]> {
    const term = search?.trim() ?? '';
    const path = term ? 'basesnippets/search=' + encodeURIComponent(term) : 'basesnippets';
    return this.getSnippets<T[]>(path, {
      headers: new HttpHeaders().set('Content-Type', utf8),
      params: this._prepareParams(config, index, count, term),
    });
  }

  getDataBuffer(index: number, count: number, config: WidgetItemConfig): Promise<T[]> {
    this.searchString = this.searchString.trim();
    return firstValueFrom(this.getDataBuffer$({ index, count, config, search: this.searchString }));
  }
}

@Injectable({ providedIn: 'root' })
export class LogbookItemDataService extends BufferedDataService {
  protected addIncludeScope(configFilter: { tags?: string[]; excludeTags?: string[] }): Object {
    const scope = super.addIncludeScope() as { scope: { where?: {} } };
    const tags = this.tagsFilter(configFilter);
    if (tags.length === 0) return scope;
    scope.scope.where = { or: [{ snippetType: 'edit' }, { and: tags }] };
    return scope;
  }

  /** Download binary content from an API-relative path. */
  getFile$(path: string): Observable<Blob> {
    return this.httpClient.get(this.serverSettings.getServerAddress() + path, {
      responseType: 'blob',
    });
  }

  getFile(path: string): Promise<Blob> {
    return firstValueFrom(this.getFile$(path));
  }

  /** Download image content by image ID. */
  getImage$(id: string): Observable<Blob> {
    return this.getFile$('images/' + id);
  }

  getImage(id: string): Promise<Blob> {
    return firstValueFrom(this.getImage$(id));
  }

  /** Read attachment metadata without downloading the file. */
  getFilesnippet$(id: string): Observable<Filesnippet> {
    return this.getJson<Filesnippet>('filesnippet/' + id);
  }

  getFilesnippet(id: string): Promise<Filesnippet> {
    return firstValueFrom(this.getFilesnippet$(id));
  }

  /** Delete an entry by ID. */
  deleteLogbookItem(snippetId: string): Promise<void> {
    return this.deleteSnippet('basesnippets', snippetId);
  }

  /** Fetch one snippet with its immediate children. */
  getBasesnippet$(id: string): Observable<Basesnippets> {
    return this.getJson<Basesnippets>('basesnippets/' + id, {
      include: [{ relation: 'subsnippets' }],
    });
  }

  getBasesnippet(id: string): Promise<Basesnippets> {
    return firstValueFrom(this.getBasesnippet$(id));
  }

  /** Find the snippet position in the filtered and ordered feed. */
  getIndex$(id: string, config: WidgetItemConfig): Observable<number> {
    return this.getSnippets<number>('basesnippets/index=' + id, {
      params: this._prepareParams(config),
    });
  }

  async getIndex(id: string, config: WidgetItemConfig): Promise<number> {
    return firstValueFrom(this.getIndex$(id, config));
  }

  private async uploadAttachments({
    files,
    ownerGroup,
    accessGroups,
    isPrivate,
  }: ChangeStreamNotification): Promise<void> {
    if (!files?.length) return;
    await Promise.all(
      files.map(async (attachment) => {
        if (!attachment.file) return;
        const uploaded = await this.postFilesnippet(
          {
            ownerGroup,
            accessGroups,
            isPrivate,
            fileExtension: attachment.fileExtension.split('/')[1],
          },
          attachment.file,
        );
        delete attachment.file;
        attachment.fileId = uploaded.id;
        attachment.accessHash = uploaded.accessHash;
      }),
    );
  }

  /** Upload attachments before writing the entry and any quoted child. */
  async uploadParagraph(payload: ChangeStreamNotification, id?: string): Promise<void> {
    const quote = payload.subsnippets?.[0] && structuredClone(payload.subsnippets[0]);
    delete payload.subsnippets;
    await this.uploadAttachments(payload);
    if (id) return this.patchJson('basesnippets/' + id, payload, utf8);
    const parent = await this.postJson<Basesnippets>('basesnippets', payload, utf8);
    if (quote)
      await this.postJson(
        'basesnippets',
        { ...quote, parentId: parent.id, linkType: LinkType.QUOTE },
        utf8,
      );
  }

  /** Remove expired locks without blocking the renderer. */
  deleteAllInProgressEditing(editId: string): void {
    void this.deleteSnippet('edits/paragraphs-to-delete', editId).catch((error: unknown) =>
      console.error('Failed to remove expired edit locks', error),
    );
  }

  /** Export a filtered range as a document. */
  exportLogbook(
    exportType: string,
    config: WidgetItemConfig,
    skip: number,
    limit: number,
  ): Promise<Blob> {
    return firstValueFrom(
      this.httpClient.get(
        this.serverSettings.getServerAddress() + 'basesnippets/export=' + exportType,
        {
          headers: { 'Content-Type': json },
          responseType: 'blob',
          params: this._prepareParams(config, skip, limit),
        },
      ),
    );
  }

  /** Download the logbook as an ELN archive. */
  exportELN(logbookId: string): Promise<Blob> {
    return firstValueFrom(this.getFile$('logbooks/export/' + logbookId + '/eln'));
  }

  /** Export a SciCat archive with the selected datasets. */
  exportScicatRoCrate(logbookId: string, linkedDatasetPids: string[] = []): Promise<Blob> {
    return firstValueFrom(
      this.httpClient.post(
        this.serverSettings.getServerAddress() + 'logbooks/export/' + logbookId + '/scicat-rocrate',
        { linkedDatasets: linkedDatasetPids },
        { responseType: 'blob' },
      ),
    );
  }
}

@Injectable({ providedIn: 'root' })
export class LogbookDataService extends BufferedDataService<Logbooks> {
  /** Delete the selected logbook. */
  deleteLogbook(logbookId: string): Promise<void> {
    return this.deleteSnippet('logbooks', logbookId);
  }

  /** Update only the supplied logbook fields. */
  patchLogbook(logbookId: string, payload: Partial<Logbooks>): Promise<void> {
    return this.patchJson('logbooks/' + logbookId, payload);
  }

  /** Record a visit without changing the logbook content. */
  touchLogbook(logbookId: string): Promise<void> {
    return this.patchJson('logbooks/' + logbookId + '/touch', {});
  }

  /** Create a logbook and return its server record. */
  postLogbook(payload: Logbooks): Promise<Logbooks> {
    return this.postJson('logbooks', payload);
  }

  /** Import an ELN file at the selected location. */
  importELN(file: File, locationId: string): Promise<Logbooks> {
    const formData = new FormData();
    formData.append('file', file);
    return firstValueFrom(
      this.httpClient.post<Logbooks>(
        `${this.serverSettings.getServerAddress()}logbooks/import/eln`,
        formData,
        { params: { 'location-id': locationId } },
      ),
    );
  }

  /** Upload the thumbnail as multipart data. */
  uploadLogbookThumbnail(formData: FormData): Promise<UploadedFile> {
    return this.uploadFile(formData);
  }

  /** List root locations with children in display order. */
  getLocations$(): Observable<Basesnippets[]> {
    return this.getJson<Basesnippets[]>('basesnippets', {
      order: ['defaultOrder ASC'],
      where: { snippetType: 'location', location: 'root' },
      include: [{ relation: 'subsnippets' }],
    });
  }

  getLocations(): Promise<Basesnippets[]> {
    return firstValueFrom(this.getLocations$());
  }

  /** Read the metadata for one logbook. */
  getLogbookInfo$(id: string): Observable<Logbooks> {
    return this.getJson<Logbooks>('logbooks/' + id);
  }

  getLogbookInfo(id: string): Promise<Logbooks> {
    return firstValueFrom(this.getLogbookInfo$(id));
  }

  _getLogbookInfo(id: string): Promise<Logbooks> {
    return this.getLogbookInfo(id);
  }

  /** Load metadata for the selected logbooks only. */
  getLogbooksInfo(ids: readonly string[]): Promise<Logbooks[]> {
    if (!ids.length) return Promise.resolve([]);
    return firstValueFrom(this.getJson<Logbooks[]>('logbooks', { where: { id: { inq: ids } } }));
  }

  /** List all logbooks visible to the current user. */
  getAvailableLogbooks$(): Observable<Logbooks[]> {
    return this.getJson<Logbooks[]>('logbooks');
  }

  _getAvailLogbooks(): Promise<Logbooks[]> {
    return firstValueFrom(this.getAvailableLogbooks$());
  }

  protected _prepareFilters(
    config: WidgetItemConfig,
    index: number = 0,
    count: number = Infinity,
    search = this.searchString,
  ): SnippetFilter {
    return {
      order: [...(config.view.order ?? ['defaultOrder DESC']), 'id DESC'],
      where: { and: [{ snippetType: 'logbook', deleted: false }] },
      ...pageRange(index, count),
      ...(search.length ? { include: [{ relation: 'subsnippets' }] } : {}),
    };
  }
}

@Injectable({
  providedIn: 'root',
})
export class WidgetPreferencesDataService extends RemoteDataService {
  /** List direct children for widget selection. */
  getSnippetsForLogbook$(id: string): Observable<Basesnippets[]> {
    return this.getJson<Basesnippets[]>('basesnippets', { where: { parentId: id } });
  }

  getSnippetsForLogbook(id: string): Promise<Basesnippets[]> {
    return firstValueFrom(this.getSnippetsForLogbook$(id));
  }
}

@Injectable({
  providedIn: 'root',
})
export class SnippetViewerDataService extends RemoteDataService {
  /** Look up a pinned snippet, returning an empty list if absent. */
  getSnippetViewerData$(id: string): Observable<Basesnippets[]> {
    return this.getJson<Basesnippets[]>('basesnippets', { where: { id } });
  }

  getSnippetViewerData(id: string): Promise<Basesnippets[]> {
    return firstValueFrom(this.getSnippetViewerData$(id));
  }
}

@Injectable({
  providedIn: 'root',
})
export class AuthDataService extends RemoteDataService {
  /** Authenticate the user and emit the session token. */
  login(principal: string, password: string): Observable<{ token: string }> {
    return this.httpClient.post<{ token: string }>(
      this.serverSettings.getServerAddress() + 'users/login',
      { principal, password },
      { headers: { 'Content-Type': utf8 } },
    );
  }
}

@Injectable({
  providedIn: 'root',
})
export class TaskDataService extends RemoteDataService {
  /** List active tasks for one logbook. */
  getTasks$(id: string): Observable<Tasks[]> {
    return this.getJson<Tasks[]>('tasks', { where: activeChildren(id) }, json);
  }

  getTasksData(id: string): Promise<Tasks[]> {
    return firstValueFrom(this.getTasks$(id));
  }

  /** Create a task in its parent logbook. */
  addTask(task: Tasks): Promise<Tasks> {
    return this.postJson('tasks', task);
  }

  /** Apply a partial task update. */
  patchTask(task: Partial<Tasks>, id: string): Promise<void> {
    return this.patchJson('tasks/' + id, task);
  }

  /** Delete the selected task. */
  deleteTask(id: string): Promise<void> {
    return this.deleteSnippet('tasks', id);
  }
}

@Injectable({
  providedIn: 'root',
})
export class TagDataService extends RemoteDataService {
  /** Count active tags by frequency, preserving first occurrence for ties. */
  getTags$(id: string): Observable<TagsStat[]> {
    return this.getJson<Basesnippets[]>(
      'basesnippets/',
      { where: activeChildren(id), fields: { tags: true } },
      json,
    ).pipe(map(this.tagCounts));
  }

  async getTags(id: string): Promise<TagsStat[]> {
    return firstValueFrom(this.getTags$(id));
  }

  private tagCounts(data: Basesnippets[]): TagsStat[] {
    const counts = new Map<string, number>();
    for (const snippet of data) {
      for (const tag of snippet.tags ?? []) {
        if (!tag.includes('_delete_')) counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts, ([name, count]) => ({ name, count })).sort(
      (a, b) => b.count - a.count,
    );
  }

  /** Read at most one matching entry in descending order. */
  getLastEntry$(config: WidgetItemConfig): Observable<Basesnippets[]> {
    const filter = this._prepareFilters(config, 0, 1);
    const order = config.view.order?.[0];
    filter.order = order ? order.split(' ')[0] + ' DESC' : ['defaultOrder DESC'];
    return this.getJson<Basesnippets[]>('basesnippets', filter);
  }

  getLastEntry(config: WidgetItemConfig): Promise<Basesnippets[]> {
    return firstValueFrom(this.getLastEntry$(config));
  }
}

@Injectable({
  providedIn: 'root',
})
export class UserPreferencesDataService extends RemoteDataService {
  /** List preferences visible to the current user. */
  getUserPreferences$(): Observable<UserPreferences[]> {
    return this.getJson<UserPreferences[]>('user-preferences', undefined, json);
  }

  /** Load the profile for the authenticated session. */
  getUserInfo$(): Observable<UserInfo> {
    return this.getJson<UserInfo>('users/me', undefined, json);
  }

  getUserInfo(): Promise<UserInfo> {
    return firstValueFrom(this.getUserInfo$());
  }

  /** Create preferences for the current account. */
  postUserPreferences(payload: UserPreferences): Promise<UserPreferences> {
    return this.postJson('user-preferences', payload);
  }

  /** Remove a preference record. */
  deleteUserPreferences(id: string): Promise<void> {
    return this.deleteSnippet('user-preferences', id);
  }
}

@Injectable({
  providedIn: 'root',
})
export class ViewDataService extends RemoteDataService {
  /** List views belonging to a logbook or location. */
  getViews$(id: string): Observable<Views[]> {
    return this.getJson<Views[]>('views', { where: { parentId: id } });
  }

  getViews(id: string): Promise<Views[]> {
    return firstValueFrom(this.getViews$(id));
  }

  /** Create a dashboard view and return its assigned ID and metadata. */
  postView(payload: Views): Promise<Views> {
    return this.postJson('views', payload);
  }

  /** Apply a partial update to a saved view. */
  patchView(payload: Partial<Views>, id: string): Promise<void> {
    return this.patchJson('views/' + id, payload);
  }
}

@Injectable({
  providedIn: 'root',
})
export class SearchDataService extends BufferedDataService {
  protected addIncludeScope(): Object {
    return {};
  }
}

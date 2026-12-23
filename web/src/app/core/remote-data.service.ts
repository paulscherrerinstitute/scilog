import { parseInertHtml } from '../entries/parse-inert-html';
import { EditMarker } from '@model/edits';
import { HttpClient, HttpHeaders, HttpParams, HttpEventType } from '@angular/common/http';
import { tagClauses } from './tag-filter';
import { AuthSessionService } from './auth-services/auth-session.service';
import { inject, Injectable } from '@angular/core';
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
import {
  EMPTY,
  bufferCount,
  concatMap,
  expand,
  from,
  toArray,
  firstValueFrom,
  map,
  Observable,
  defer,
  share,
  takeUntil,
  timeout,
  filter,
} from 'rxjs';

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
  /** Resolve the current image endpoint from runtime settings. */
  get imagesLocation(): string {
    return `${this.serverSettings.getServerAddress()}/images`;
  }

  constructor(
    protected httpClient: HttpClient,
    protected serverSettings: ServerSettingsService,
  ) {}

  protected postJson<T>(
    path: string,
    payload: object,
    contentType = json,
    keepalive = false,
  ): Promise<T> {
    return firstValueFrom(
      this.httpClient.post<T>(
        this.serverSettings.getServerAddress() + path,
        JSON.stringify(payload),
        { headers: { 'Content-Type': contentType }, keepalive },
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
      // Count inactivity, so a large file can keep uploading while progress arrives.
      this.httpClient
        .post<UploadedFile>(
          this.serverSettings.getServerAddress() + 'filesnippet/files',
          formData,
          { headers: { accept: json }, observe: 'events', reportProgress: true },
        )
        .pipe(
          timeout(120_000),
          filter((event) => event.type === HttpEventType.Response),
          map((response) => response.body),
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
          ...tagClauses(config.filter),
          ...this.parentFilter(config.filter),
        ],
      },
      ...pageRange(index, count),
    };
  }

  private staticFilters() {
    return [{ snippetType: { inq: ['paragraph', 'image'] } }, { deleted: false }];
  }

  private parentFilter(configFilter: { targetId?: string; additionalLogbooks?: string[] }) {
    const parentIds = [configFilter?.targetId, ...(configFilter?.additionalLogbooks ?? [])].filter(
      (parentId) => parentId,
    );
    if (parentIds.length === 0) return [];
    return [{ parentId: { inq: parentIds } }];
  }

  protected addIncludeScope(configFilter?: WidgetItemConfig['filter']): object {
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
}

abstract class BufferedDataService<
  T extends Basesnippets = Basesnippets,
> extends RemoteDataService {
  /** Read one range without changing the search term of other callers. */
  getDataBuffer$({ index, count, config, search }: BufferQuery): Observable<T[]> {
    const term = search?.trim() ?? '';
    const path = term ? 'basesnippets/search=' + encodeURIComponent(term) : 'basesnippets';
    return this.getSnippets<T[]>(path, {
      headers: new HttpHeaders().set('Content-Type', utf8),
      params: this._prepareParams(config, index, count, term),
    });
  }
}

/** The reply was stored. Only its quoted child still needs to be posted. */
export class QuoteSaveError extends Error {
  constructor(
    readonly retry: () => Promise<void>,
    cause: unknown,
  ) {
    super('Could not attach quote', { cause });
  }
}

@Injectable({ providedIn: 'root' })
export class LogbookItemDataService extends BufferedDataService {
  private readonly session = inject(AuthSessionService);
  protected addIncludeScope(configFilter: WidgetItemConfig['filter']): object {
    const { scope } = super.addIncludeScope() as { scope: object };
    const tags = tagClauses(configFilter);
    // The API flags replies as deleted before moving them to history.
    const where = {
      deleted: { neq: true },
      snippetType: { nin: ['history', 'updated'] },
      ...(tags.length ? { or: [{ snippetType: 'edit' }, { and: tags }] } : {}),
    };
    return { scope: { ...scope, where } };
  }

  /** Download binary content from an API-relative path. */
  getFile$(path: string): Observable<Blob> {
    return this.httpClient.get(this.serverSettings.getServerAddress() + path, {
      responseType: 'blob',
    });
  }

  /** Download image content by image ID. */
  getImage$(id: string): Observable<Blob> {
    return this.getFile$('images/' + id);
  }

  /** Read attachment metadata without downloading the file. */
  getFilesnippet$(id: string): Observable<Filesnippet> {
    return this.getJson<Filesnippet>('filesnippet/' + id);
  }

  /** Delete an entry by ID. */
  deleteLogbookItem(snippetId: string): Promise<void> {
    return this.deleteSnippet('basesnippets', snippetId);
  }

  /** Read a snippet, optionally applying the feed’s child filters and edit locks. */
  getBasesnippet$(id: string, filter?: WidgetItemConfig['filter']): Observable<Basesnippets> {
    return this.getJson<Basesnippets>('basesnippets/' + id, {
      include: [{ relation: 'subsnippets', ...(filter ? this.addIncludeScope(filter) : {}) }],
    });
  }

  /** Find the snippet position in the filtered and ordered feed. */
  getIndex$(id: string, config: WidgetItemConfig): Observable<number> {
    return this.getSnippets<number>('basesnippets/index=' + id, {
      params: this._prepareParams(config),
    });
  }

  // Retain successful uploads only until their paragraph commits or the draft drops the File.
  private readonly uploads = new WeakMap<File, { scope: string; result: Promise<UploadedFile> }>();

  private async uploadAttachments(payload: ChangeStreamNotification, id?: string): Promise<void> {
    const { files, ownerGroup, accessGroups, isPrivate, parentId } = payload;
    if (!files?.length) return;
    const dimensions = new Map<string, NonNullable<Filesnippet['imageDimensions']>>();
    await Promise.all(
      files.map(async (attachment) => {
        if (!attachment.file) return;
        const fields = {
          ownerGroup,
          accessGroups,
          isPrivate,
          fileExtension: attachment.fileExtension.split('/')[1],
        };
        const scope = JSON.stringify([this.session.token, id, parentId, fields]);
        const file = attachment.file;
        let cached = this.uploads.get(file);
        if (cached?.scope !== scope) {
          cached = { scope, result: this.postFilesnippet(fields, file) };
          this.uploads.set(file, cached);
        }
        let uploaded: UploadedFile;
        try {
          uploaded = await cached.result;
        } catch (error) {
          if (this.uploads.get(file) === cached) this.uploads.delete(file);
          throw error;
        }
        delete attachment.file;
        attachment.fileId = uploaded.id;
        attachment.accessHash = uploaded.accessHash;
        if (attachment.fileHash && uploaded.imageDimensions) {
          dimensions.set(attachment.fileHash, uploaded.imageDimensions);
        }
      }),
    );
    if (!dimensions.size || !payload.textcontent) return;
    const body = parseInertHtml(payload.textcontent);
    for (const image of body.querySelectorAll<HTMLImageElement>('img[title]')) {
      const size = dimensions.get(image.title);
      if (!size) continue;
      image.width = size.width;
      image.height = size.height;
      if (image.style.aspectRatio) image.style.aspectRatio = `${size.width}/${size.height}`;
    }
    payload.textcontent = body.innerHTML;
  }

  /** Upload attachments and save the paragraph without mutating the editor draft. */
  async uploadParagraph(
    message: ChangeStreamNotification,
    id?: string,
    canPatch?: () => boolean,
  ): Promise<void | EditMarker> {
    const token = this.session.token;
    if (message.snippetType === 'edit' && message.toDelete) {
      await this.postJson<void>('basesnippets', message, utf8, true);
      return;
    }
    const checkSession = (): void => {
      if (token !== this.session.token) throw new Error('The editor session has ended');
    };
    const { subsnippets, ...payload } = message;
    if (payload.files) payload.files = payload.files.map((file) => ({ ...file }));
    await this.uploadAttachments(payload, id);
    checkSession();
    if (id && canPatch && !canPatch()) throw new Error('The edit lock has expired');
    const parent = id
      ? await this.patchJson('basesnippets/' + id, payload, utf8)
      : await this.postJson<Basesnippets>('basesnippets', payload, utf8);
    if (message.snippetType === 'edit') {
      checkSession();
      if (!parent || !parent.id) throw new Error('Missing edit marker ID');
      return { markerId: parent.id };
    }
    for (const attachment of message.files ?? []) {
      if (attachment.file) this.uploads.delete(attachment.file);
    }
    if (!parent || !subsnippets?.length) return;
    const quote = structuredClone({
      ...subsnippets[0],
      parentId: parent.id,
      linkType: LinkType.QUOTE,
    });
    const saveQuote = async (): Promise<void> => {
      checkSession();
      await this.postJson('basesnippets', quote, utf8);
    };
    try {
      await saveQuote();
    } catch (error) {
      throw new QuoteSaveError(saveQuote, error);
    }
  }

  /** Remove the entry's edit markers after the live feed receives its release. */
  deleteAllInProgressEditing(entryId: string): Promise<void> {
    return this.deleteSnippet('edits/paragraphs-to-delete', entryId);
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

  private readonly session = inject(AuthSessionService);
  private readonly locations = defer(() =>
    this.getJson<Basesnippets[]>('basesnippets', {
      order: ['defaultOrder ASC'],
      where: { snippetType: 'location', location: 'root' },
      include: [{ relation: 'subsnippets' }],
    }),
  ).pipe(takeUntil(this.session.changes), share());

  /** Share the pending location read until completion, session change or the last unsubscribe. */
  getLocations$(): Observable<Basesnippets[]> {
    return this.locations;
  }

  /** Read the metadata for one logbook. */
  getLogbookInfo$(id: string): Observable<Logbooks> {
    return this.getJson<Logbooks>('logbooks/' + id);
  }

  /** List all logbooks visible to the current user. */
  getAvailableLogbooks$(): Observable<Logbooks[]> {
    return this.getJson<Logbooks[]>('logbooks');
  }

  protected _prepareFilters(
    config: WidgetItemConfig,
    index: number = 0,
    count: number = Infinity,
    search = '',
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
}

@Injectable({
  providedIn: 'root',
})
export class SnippetViewerDataService extends RemoteDataService {
  /** Look up a pinned snippet, returning an empty list if absent. */
  getSnippetViewerData$(id: string): Observable<Basesnippets[]> {
    return this.getJson<Basesnippets[]>('basesnippets', { where: { id } });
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
  getTasks$(parents: string[]): Observable<Tasks[]> {
    return this.getJson<Tasks[]>(
      'tasks',
      {
        where: { parentId: { inq: parents }, deleted: { neq: true } },
        order: ['defaultOrder ASC', 'id ASC'],
      },
      json,
    );
  }

  /** Traverse one level at a time. A book switch cancels the active batch. */
  getTaskTree$(id: string): Observable<Tasks[]> {
    return defer(() => {
      const seen = new Set([id]);
      const level = (parents: string[]) =>
        from(parents).pipe(
          bufferCount(100),
          concatMap((batch) => this.getTasks$(batch)),
          concatMap((rows) => rows),
          // Older and generic snippets can omit the task title.
          map((task) => (task.content == null ? { ...task, content: '' } : task)),
          filter((task) => {
            if (!task.id || seen.has(task.id)) return false;
            seen.add(task.id);
            return true;
          }),
          toArray(),
        );

      return level([id]).pipe(
        expand((rows) => (rows.length ? level(rows.map((task) => task.id)) : EMPTY)),
        toArray(),
        map((levels) => levels.flat()),
      );
    });
  }

  /** Create a task in its parent logbook. */
  addTask(task: Tasks): Promise<Tasks> {
    return this.postJson('tasks', task);
  }

  patchTask(task: Partial<Tasks>, id: string): Promise<void> {
    return this.patchJson('tasks/' + id, task);
  }

  setCompletion(id: string, isDone: boolean, confirmed: boolean): Promise<void> {
    return this.patchJson('tasks/' + id + '/completion', { isDone, confirmed });
  }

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

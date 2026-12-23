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
import { Images } from '@model/images';
import _ from 'lodash';
import { TagsStat } from '@model/tags';
import { firstValueFrom } from 'rxjs';
import { filterWords } from './feed-filter/feed-filter.service';

interface Count {
  count: number;
}

@Injectable({
  providedIn: 'root',
})
export class RemoteDataService {
  get imagesLocation() {
    return `${this.serverSettings.getServerAddress()}/images`;
  }

  constructor(
    protected httpClient: HttpClient,
    protected serverSettings: ServerSettingsService,
  ) {}

  protected deleteSnippet(snippetPath: string, snippetId: string) {
    return this.httpClient.delete(
      this.serverSettings.getServerAddress() + snippetPath + '/' + snippetId,
    );
  }

  protected patchSnippet<T>(
    snippetPath: string,
    snippetId: string,
    payload: any,
    headers: HttpHeaders,
  ) {
    return this.httpClient.patch<T>(
      this.serverSettings.getServerAddress() + snippetPath + '/' + snippetId,
      payload,
      { headers },
    );
  }

  protected postSnippet<T>(snippetPath: string, payload: any, headers: HttpHeaders) {
    return this.httpClient.post<T>(this.serverSettings.getServerAddress() + snippetPath, payload, {
      headers,
    });
  }

  protected uploadFile(formData: any, header: HttpHeaders = null) {
    if (header == null) {
      header = new HttpHeaders().append('accept', 'application/json');
    }
    return this.httpClient.post(
      this.serverSettings.getServerAddress() + 'filesnippet/files',
      formData,
      { headers: header },
    );
  }

  protected getSnippets<T>(snippetPath: string, options: Object) {
    return this.httpClient.get<T>(this.serverSettings.getServerAddress() + snippetPath, options);
  }

  protected async postImage(payloadImage: Images) {
    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json; charset=utf-8');
    let data = await this.postSnippet<Images>(
      'images',
      JSON.stringify(payloadImage),
      headers,
    ).toPromise();
    return data;
  }

  protected async postFilesnippet(payload: Filesnippet, file: File) {
    let formData = new FormData();
    let headersFile = new HttpHeaders();
    headersFile = headersFile.append('accept', 'application/json');
    formData.append('file', file);
    formData.append('fields', JSON.stringify(payload));
    return this.postSnippet<Filesnippet>('filesnippet/files', formData, headersFile).toPromise();
  }

  protected _prepareParams(
    config: WidgetItemConfig,
    index: number = 0,
    count: number = Infinity,
  ): HttpParams {
    let params = new HttpParams();
    params = params.set('filter', JSON.stringify(this._prepareFilters(config, index, count)));
    return params;
  }

  protected _prepareFilters(
    config: WidgetItemConfig,
    index: number = 0,
    count: number = Infinity,
  ): Object {
    let httpFilter: Object = {};
    if (typeof config.view.order != 'undefined') {
      httpFilter['order'] = config.view.order;
    } else {
      httpFilter['order'] = ['defaultOrder ASC'];
    }

    httpFilter['include'] = [{ relation: 'subsnippets', ...this.addIncludeScope(config.filter) }];
    httpFilter['where'] = {
      and: [
        ...this.staticFilters(),
        ...this.tagsFilter(config.filter),
        ...this.parentFilter(config.filter),
        ...this.readerFilter(config.filter),
      ],
    };

    if (count < Infinity) {
      httpFilter['limit'] = count;
    }
    if (index > 0) {
      httpFilter['skip'] = index;
    }
    return httpFilter;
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

  private readerFilter(configFilter: WidgetItemConfig['filter']) {
    const reader = configFilter?.reader;
    if (!reader) return [];
    return [
      ...reader.tags.map((tag) => ({ tags: tag })),
      ...this.readerParts(reader).map((part, i) =>
        reader.commented?.[i]?.length ? { or: [part, { id: { inq: reader.commented[i] } }] } : part,
      ),
    ];
  }

  protected readerParts(reader: WidgetItemConfig['filter']['reader']) {
    return [
      ...(reader.authors.length > 0 ? [{ createdBy: { inq: reader.authors } }] : []),
      ...filterWords(reader.text).map((word) => ({
        htmlTextcontent: { like: _.escapeRegExp(word), options: 'i' },
      })),
    ];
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

  async getCount(config: any) {
    let filter = this._prepareFilters(config);
    console.log(filter);
    let params = new HttpParams();
    params = params.set('where', JSON.stringify(filter['where']));
    return this.getSnippets<Count>('basesnippets/count', { params: params }).toPromise();
  }
}

@Injectable({
  providedIn: 'root',
})
export class LogbookItemDataService extends RemoteDataService {
  private _searchString = '';

  public get searchString(): string {
    return this._searchString;
  }
  public set searchString(value: string) {
    this._searchString = value;
  }

  getDataBuffer(index: number, count: number, config: WidgetItemConfig) {
    console.log(index, count);

    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json; charset=utf-8');
    this._searchString = this._searchString.trim();
    if (this._searchString.length == 0) {
      return this.getSnippets<any[]>('basesnippets', {
        headers: headers,
        params: this._prepareParams(config, index, count),
      }).toPromise();
    } else {
      return this.getSnippets<any[]>(
        `basesnippets/search=${encodeURIComponent(this._searchString)}`,
        {
          headers: headers,
          params: this._prepareParams(config, index, count),
        },
      ).toPromise();
    }
  }

  protected addIncludeScope(configFilter: { tags?: string[]; excludeTags?: string[] }): Object {
    const scope = super.addIncludeScope() as { scope: { where?: {} } };
    const tags = this.tagsFilter(configFilter);
    if (tags.length === 0) return scope;
    scope.scope.where = { or: [{ snippetType: 'edit' }, { and: tags }] };
    return scope;
  }

  async getCommented(config: WidgetItemConfig): Promise<string[][]> {
    const { targetId, additionalLogbooks = [] } = config.filter;
    const logbooks = [targetId, ...additionalLogbooks].filter(Boolean);
    const ask = (fields: string[], limit: number, ...where: object[]) => {
      const filter = { fields, limit, order: ['createdAt DESC'], where: { and: where } };
      const params = new HttpParams().set('filter', JSON.stringify(filter));
      return firstValueFrom(this.getSnippets<Basesnippets[]>('basesnippets', { params }));
    };
    return Promise.all(
      this.readerParts(config.filter.reader).map(async (part) => {
        const comments = await ask(
          ['id', 'parentId'],
          500,
          { linkType: LinkType.COMMENT },
          { deleted: false },
          part,
        );
        const parents = _.uniq(comments.map(({ parentId }) => parentId));
        const entries = await Promise.all(
          _.chunk(parents, 100).map((ids) =>
            ask(['id'], 100, { id: { inq: ids } }, { parentId: { inq: logbooks } }),
          ),
        );
        return entries
          .flat()
          .map(({ id }) => id)
          .slice(0, 100);
      }),
    );
  }

  async getAuthors(logbookId: string): Promise<string[]> {
    const filter = {
      fields: ['id', 'createdBy'],
      order: ['createdAt DESC'],
      limit: 1000,
      where: {
        and: [
          { snippetType: { inq: ['paragraph', 'image'] } },
          { deleted: false },
          { parentId: logbookId },
        ],
      },
    };
    const params = new HttpParams().set('filter', JSON.stringify(filter));
    const entries = await firstValueFrom(
      this.getSnippets<Basesnippets[]>('basesnippets', { params }),
    );
    return [...new Set(entries.map(({ createdBy }) => createdBy).filter(Boolean))];
  }

  getFile(imageSnippetUrl: string): Promise<Blob> {
    return this.getSnippets<Blob>(imageSnippetUrl, { responseType: 'blob' }).toPromise();
  }

  getImage(id: string) {
    // first retrieve image snippet, then filesnippet and then file
    // let fileSnippet = await this.getFilesnippet(id);
    // console.log(fileSnippet)
    // let headers = new HttpHeaders();
    // headers = headers.set('Accept', 'application/json');
    return this.getSnippets<Blob>('images/' + id, { responseType: 'blob' }).toPromise();
  }

  getFilesnippet(id: string) {
    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json; charset=utf-8');
    return this.getSnippets<Filesnippet>('filesnippet/' + id, { headers: headers }).toPromise();
  }

  deleteLogbookItem(snippetId: string): Promise<any> {
    // const headers = new HttpHeaders().set('Content-Type', 'application/json');
    // let payload: ChangeStreamNotification = {
    //   tags: ["_delete_" + snippetId]
    // };
    return this.deleteSnippet('basesnippets', snippetId).toPromise();
  }

  getBasesnippet(id: string) {
    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json; charset=utf-8');
    let httpFilter: Object = {};
    httpFilter['include'] = [{ relation: 'subsnippets' }];

    let params = new HttpParams();
    params = params.set('filter', JSON.stringify(httpFilter));

    return this.getSnippets<Basesnippets>('basesnippets/' + id, {
      headers: headers,
      params: params,
    }).toPromise();
  }

  async getIndex(id: string, config: any) {
    let filter = this._prepareFilters(config);
    console.log(filter);
    let params = new HttpParams();
    params = params.set('filter', JSON.stringify(filter));
    return this.getSnippets<number>('basesnippets/index=' + id, { params: params }).toPromise();
  }

  private async _uploadImageFile(
    payload: ChangeStreamNotification,
  ): Promise<ChangeStreamNotification> {
    if (payload.files) {
      console.log(payload);
      await Promise.all(
        payload.files.map(async (file) => {
          if (file.file) {
            // first upload filesnippet then set file id for basesnippet
            // let imgPayload: Images = _.pick(payload, ['ownerGroup', 'accessGroups', 'isPrivate']);
            let filePayload: Filesnippet = _.pick(payload, [
              'ownerGroup',
              'accessGroups',
              'isPrivate',
            ]);
            filePayload.fileExtension = file.fileExtension.split('/')[1];
            let dataFile = await this.postFilesnippet(filePayload, file.file);
            console.log(filePayload);
            delete file.file;

            console.log(file);

            file.fileId = dataFile.id;
            file.accessHash = dataFile.accessHash; // TODO: remove this static assignment and instead retrieve the accessHash dynamically
          }
        }),
      );
    }
    console.log(payload);
    return payload;
  }

  async uploadParagraph(payload: ChangeStreamNotification, id?: string) {
    // let files: FilesSnippet[] = [];
    let subsnippet: ChangeStreamNotification = null;
    if (payload?.subsnippets && payload.subsnippets.length > 0) {
      subsnippet = JSON.parse(JSON.stringify(payload.subsnippets[0]));
    }
    delete payload.subsnippets;

    if (id) {
      // patch existing snippet
      console.log('PATCH', payload);
      payload = await this._uploadImageFile(payload);

      let headers = new HttpHeaders();
      headers = headers.set('Content-Type', 'application/json; charset=utf-8');
      await this.patchSnippet('basesnippets', id, JSON.stringify(payload), headers).toPromise();
    } else {
      payload = await this._uploadImageFile(payload);

      let headers = new HttpHeaders();
      headers = headers.set('Content-Type', 'application/json; charset=utf-8');
      console.log(payload);
      let data = await this.postSnippet<Basesnippets>(
        'basesnippets',
        JSON.stringify(payload),
        headers,
      ).toPromise();
      if (subsnippet != null) {
        subsnippet.parentId = data.id;
        subsnippet.linkType = LinkType.QUOTE;
        await this.postSnippet<Basesnippets>(
          'basesnippets',
          JSON.stringify(subsnippet),
          headers,
        ).toPromise();
      }
    }
  }

  deleteAllInProgressEditing(editId: string): void {
    this.deleteSnippet('edits/paragraphs-to-delete', editId).toPromise();
  }

  exportLogbook(exportType: string, config: any, skip: number, limit: number): Promise<Blob> {
    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json');
    return this.getSnippets<Blob>('basesnippets/export=' + exportType + '', {
      headers: headers,
      responseType: 'blob',
      params: this._prepareParams(config, skip, limit),
    }).toPromise();
  }

  exportELN(logbookId: string): Promise<Blob> {
    return this.httpClient
      .get(`${this.serverSettings.getServerAddress()}logbooks/export/${logbookId}/eln`, {
        responseType: 'blob',
      })
      .toPromise();
  }

  exportScicatRoCrate(logbookId: string, linkedDatasetPids: string[] = []): Promise<Blob> {
    return this.httpClient
      .post(
        `${this.serverSettings.getServerAddress()}logbooks/export/${logbookId}/scicat-rocrate`,
        { linkedDatasets: linkedDatasetPids },
        { responseType: 'blob' },
      )
      .toPromise();
  }
}

@Injectable({
  providedIn: 'root',
})
export class LogbookDataService extends RemoteDataService {
  private _searchString = '';

  public get searchString(): string {
    return this._searchString;
  }
  public set searchString(value: string) {
    this._searchString = value;
  }

  deleteLogbook(logbookId: string): Promise<any> {
    return this.deleteSnippet('logbooks', logbookId).toPromise();
  }

  patchLogbook(logbookId: string, payload: any): Promise<Logbooks> {
    const headers = new HttpHeaders().set('Content-Type', 'application/json');
    return this.patchSnippet<Logbooks>(
      'logbooks',
      logbookId,
      JSON.stringify(payload),
      headers,
    ).toPromise();
  }

  touchLogbook(logbookId: string): Promise<void> {
    const headers = new HttpHeaders().set('Content-Type', 'application/json');
    return this.httpClient
      .patch<void>(
        this.serverSettings.getServerAddress() + 'logbooks/' + logbookId + '/touch',
        {},
        { headers },
      )
      .toPromise();
  }

  postLogbook(payload: any): Promise<Logbooks> {
    const headers = new HttpHeaders().set('Content-Type', 'application/json');
    return this.postSnippet<Logbooks>('logbooks', JSON.stringify(payload), headers).toPromise();
  }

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

  uploadLogbookThumbnail(formData: any, header: HttpHeaders = null): Promise<any> {
    return this.uploadFile(formData, header).toPromise();
  }

  getLocations() {
    let params = new HttpParams();
    let httpFilter: Object = {};
    httpFilter['order'] = ['defaultOrder ASC'];
    httpFilter['where'] = { snippetType: 'location', location: 'root' };
    httpFilter['include'] = [{ relation: 'subsnippets' }];
    // console.log(JSON.stringify(httpFilter));
    params = params.set('filter', JSON.stringify(httpFilter));
    // console.log(params);
    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json; charset=utf-8');
    return this.getSnippets<Basesnippets[]>('basesnippets', {
      headers: headers,
      params: params,
    }).toPromise();
  }

  _getLogbookInfo(id: string): Promise<Logbooks> {
    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json; charset=utf-8');
    return this.getSnippets<Logbooks>('logbooks/' + id, { headers: headers }).toPromise();
  }

  getLogbookInfo(id: string): Promise<Logbooks> {
    return this._getLogbookInfo(id);
  }

  getLogbooksInfo(ids: string[]): Promise<Logbooks[]> {
    if (ids.length === 0) return Promise.resolve([]);
    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json; charset=utf-8');
    let params = new HttpParams();
    params = params.set('filter', JSON.stringify({ where: { id: { inq: ids } } }));
    return this.getSnippets<Logbooks[]>('logbooks', {
      headers: headers,
      params: params,
    }).toPromise();
  }

  _getAvailLogbooks(): Promise<Logbooks[]> {
    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json; charset=utf-8');
    return this.getSnippets<Logbooks[]>('logbooks', { headers: headers }).toPromise();
  }

  getDataBuffer(index: number, count: number, config: WidgetItemConfig) {
    console.log(index, count);

    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json; charset=utf-8');
    this._searchString = this._searchString.trim();

    let httpFilter: Object = this._prepareFilters(config, index, count);
    let params = new HttpParams();
    params = params.set('filter', JSON.stringify(httpFilter));

    if (this._searchString.length == 0) {
      return this.getSnippets<any[]>('basesnippets', {
        headers: headers,
        params: params,
      }).toPromise();
    } else {
      return this.getSnippets<any[]>(
        `basesnippets/search=${encodeURIComponent(this._searchString)}`,
        {
          headers: headers,
          params: params,
        },
      ).toPromise();
    }
  }

  protected _prepareFilters(
    config: WidgetItemConfig,
    index: number = 0,
    count: number = Infinity,
  ): Object {
    let httpFilter: Object = {};
    httpFilter['order'] = [...(config.view.order ?? ['defaultOrder DESC']), 'id DESC'];

    let whereFilter: Object[] = [];
    whereFilter.push({ snippetType: 'logbook', deleted: false });

    httpFilter['where'] = { and: whereFilter };

    if (count < Infinity) {
      httpFilter['limit'] = count;
    }
    if (index > 0) {
      httpFilter['skip'] = index;
    }

    if (this._searchString.length > 0) {
      httpFilter['include'] = [{ relation: 'subsnippets' }];
    }
    return httpFilter;
  }
}

@Injectable({
  providedIn: 'root',
})
export class WidgetPreferencesDataService extends RemoteDataService {
  getSnippetsForLogbook(logbookId: string): Promise<Basesnippets[]> {
    let params = new HttpParams();
    let httpFilter: Object = {};
    httpFilter['where'] = { parentId: logbookId };
    params = params.set('filter', JSON.stringify(httpFilter));
    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json; charset=utf-8');
    return this.getSnippets<Basesnippets[]>('basesnippets', {
      headers: headers,
      params: params,
    }).toPromise();
  }
}

@Injectable({
  providedIn: 'root',
})
export class SnippetViewerDataService extends RemoteDataService {
  getSnippetViewerData(snippetId: string): Promise<Basesnippets[]> {
    let params = new HttpParams();
    let httpFilter: Object = {};
    httpFilter['where'] = { id: snippetId };
    params = params.set('filter', JSON.stringify(httpFilter));
    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json; charset=utf-8');
    return this.getSnippets<Basesnippets[]>('basesnippets', {
      headers: headers,
      params: params,
    }).toPromise();
  }
}

@Injectable({
  providedIn: 'root',
})
export class AuthDataService extends RemoteDataService {
  login(principal: string, password: string) {
    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json; charset=utf-8');
    return this.postSnippet<{ token: string }>('users/login', { principal, password }, headers);
  }
}

@Injectable({
  providedIn: 'root',
})
export class TaskDataService extends RemoteDataService {
  getTasksData(id: string): Promise<Tasks[]> {
    const headers = new HttpHeaders().set('Content-Type', 'application/json');
    let httpFilter: Object = {};
    httpFilter['where'] = { parentId: id };
    let params = new HttpParams();
    params = params.set('filter', JSON.stringify(httpFilter));
    return this.getSnippets<Tasks[]>('tasks', { headers: headers, params: params }).toPromise();
  }

  addTask(task: Tasks): Promise<any> {
    const headers = new HttpHeaders().set('Content-Type', 'application/json');
    return this.postSnippet<any>('tasks', JSON.stringify(task), headers).toPromise();
  }

  patchTask(task: Object, id: string): Promise<any> {
    const headers = new HttpHeaders().set('Content-Type', 'application/json');
    return this.patchSnippet<any>('tasks', id, JSON.stringify(task), headers).toPromise();
  }

  deleteTask(id: string): Promise<any> {
    return this.deleteSnippet('tasks', id).toPromise();
  }
}

@Injectable({
  providedIn: 'root',
})
export class TagDataService extends RemoteDataService {
  private isValidTag(tag: string) {
    if (tag.includes('_delete_')) {
      return false;
    }
    return true;
  }
  async getTags(id: string): Promise<TagsStat[]> {
    let httpFilter: Object = {};
    httpFilter['where'] = { parentId: id };
    httpFilter['fields'] = { tags: true };
    let params = new HttpParams();
    params = params.set('filter', JSON.stringify(httpFilter));
    const headers = new HttpHeaders().set('Content-Type', 'application/json');
    let data = await this.getSnippets<Basesnippets[]>('basesnippets/', {
      headers: headers,
      params: params,
    }).toPromise();
    let tags = _.compact(
      data.map((x) => {
        if (x.tags && x.tags.length > 0) {
          return x.tags.filter((tag) => {
            return this.isValidTag(tag);
          });
        } else {
          return null;
        }
      }),
    );

    let res: TagsStat[] = [];

    tags.forEach((snippet) => {
      snippet.forEach((tag) => {
        let entry = res.find((e) => e.name == tag);
        typeof entry == 'undefined' ? res.push({ name: tag, count: 1 }) : (entry.count += 1);
      });
    });
    return _.orderBy(res, ['count'], ['desc']);
  }
  getLastEntry(config: WidgetItemConfig) {
    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json; charset=utf-8');
    console.log(config);
    let _config = JSON.parse(JSON.stringify(config));
    if (typeof _config.view.order != 'undefined') {
      let order = _config.view.order[0].split(' ');
      _config.view.order = order[0] + ' DESC';
    } else {
      _config.view.order = ['defaultOrder DESC'];
    }
    console.log(_config);
    return this.getSnippets<any[]>('basesnippets', {
      headers: headers,
      params: this._prepareParams(_config, 0, 1),
    }).toPromise();
  }
}

@Injectable({
  providedIn: 'root',
})
export class UserPreferencesDataService extends RemoteDataService {
  getUserPreferences() {
    const headers = new HttpHeaders().set('Content-Type', 'application/json');
    return this.getSnippets<UserPreferences[]>('user-preferences', { headers: headers });
  }

  getUserInfo() {
    const headers = new HttpHeaders().set('Content-Type', 'application/json');
    return this.getSnippets<UserInfo>('users/me', { headers: headers }).toPromise();
  }

  postUserPreferences(payload: Object): Promise<any> {
    const headers = new HttpHeaders().set('Content-Type', 'application/json');
    return this.postSnippet<any>('user-preferences', JSON.stringify(payload), headers).toPromise();
  }

  deleteUserPreferences(id: string): Promise<any> {
    return this.deleteSnippet('user-preferences', id).toPromise();
  }
}

@Injectable({
  providedIn: 'root',
})
export class ViewDataService extends RemoteDataService {
  getViews(id: string): Promise<Views[]> {
    let params = new HttpParams();
    let httpFilter: Object = {};
    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json; charset=utf-8');
    httpFilter['where'] = { parentId: id };
    params = params.set('filter', JSON.stringify(httpFilter));
    return this.getSnippets<Views[]>('views', { headers: headers, params: params }).toPromise();
  }

  postView(payload: any): Promise<Views> {
    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json');
    return this.postSnippet<Views>('views', JSON.stringify(payload), headers).toPromise();
  }

  patchView(payload: any, id: string): Promise<Views> {
    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json');
    return this.patchSnippet<Views>('views', id, JSON.stringify(payload), headers).toPromise();
  }
}

@Injectable({
  providedIn: 'root',
})
export class SearchDataService extends RemoteDataService {
  private _searchString = '';

  public get searchString(): string {
    return this._searchString;
  }
  public set searchString(value: string) {
    this._searchString = value ?? '';
  }

  protected addIncludeScope(): Object {
    return {};
  }

  getDataBuffer(index: number, count: number, config: WidgetItemConfig) {
    console.log(index, count);

    let headers = new HttpHeaders();
    headers = headers.set('Content-Type', 'application/json; charset=utf-8');
    this._searchString = this._searchString.trim();
    if (this._searchString.length == 0) {
      return this.getSnippets<any[]>('basesnippets', {
        headers: headers,
        params: this._prepareParams(config, index, count),
      }).toPromise();
    } else {
      return this.getSnippets<any[]>(
        `basesnippets/search=${encodeURIComponent(this._searchString)}`,
        { headers: headers, params: this._prepareParams(config, index, count) },
      ).toPromise();
    }
  }
}

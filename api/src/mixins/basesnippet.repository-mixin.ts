import {Getter, inject, MixinTarget} from '@loopback/core';
import {
  DefaultCrudRepository,
  Entity,
  Filter,
  Options,
  Where,
  Inclusion,
  InclusionFilter,
} from '@loopback/repository';
import {Basesnippet, Logbook, Paragraph} from '../models';
import {UserProfile} from '@loopback/security';
import {HttpErrors, Response} from '@loopback/rest';
import _ from 'lodash';
import {fuzzySearch, searchFields} from '../utils/fuzzy-search';
import {EXPORT_SERVICE} from '../keys';
import {ExportService} from '../services/export-snippets.service';
import {
  arrayOfUniqueFrom,
  concatOwnerAccessGroups,
  filterEmptySubsnippets,
  standardiseIncludes,
} from '../utils/misc';
import {AutoAddRepository} from '../repositories/autoadd.repository.base';
const fs = require('fs');

type ExpandedBasesnippet = Basesnippet & {
  ownerGroup?: string;
  accessGroups?: string[];
  tags?: string[];
};

function UpdateAndDeleteRepositoryMixin<
  M extends Entity & {
    expiresAt: Date;
    versionable?: boolean;
    parentId?: string;
    id: string;
    deleted?: boolean;
    snippetType: string;
  },
  ID,
  Relations extends object,
  R extends MixinTarget<DefaultCrudRepository<M, ID, Relations>>,
>(superClass: R) {
  class Mixed extends superClass {
    readonly baseSnippetRepository: Function;

    get baseACLS() {
      const self = this as unknown as AutoAddRepository<M, ID, Relations>;
      return self.acls;
    }

    get expandedACLS() {
      return [...this.baseACLS, 'ownerGroup', 'accessGroups'] as const;
    }

    async updateByIdWithHistory(
      id: ID,
      basesnippet: ExpandedBasesnippet,
      options?: Options,
      checkExpiration = true,
    ): Promise<void> {
      const baseSnippetRepository = await this.baseSnippetRepository();
      const snippet = await baseSnippetRepository.findById(id, {}, options);
      const patches = await this.applyFromOwnerAccessAndGetChanged(
        basesnippet,
        snippet,
      );
      if (Object.keys(patches).length === 0) return;
      if (!basesnippet.deleted) {
        if (
          checkExpiration &&
          !this.isSharing(patches) &&
          (snippet.expiresAt?.getTime() < Date.now() || !snippet?.expiresAt)
        ) {
          throw new HttpErrors.Forbidden('Cannot modify expired data snippet.');
        }
        await baseSnippetRepository.updateById(id, patches, options);
        if (snippet?.versionable) {
          await this.addToHistory(snippet, options?.currentUser);
        }
        if (this.isSharing(patches))
          await this.applyACLSToChildren(
            {
              ...patches,
              id: snippet.id,
              snippetType: snippet.snippetType,
            } as Basesnippet,
            options?.currentUser,
          );
      } else await baseSnippetRepository.updateById(id, patches, options);
    }

    private async applyACLSToChildren(
      basesnippet: Basesnippet,
      user: UserProfile,
    ) {
      if (
        !basesnippet ||
        basesnippet?.snippetType === 'location' ||
        !basesnippet.id
      )
        return;
      const currentUser = {currentUser: user};
      const baseSnippetRepository = await this.baseSnippetRepository();
      const children = await baseSnippetRepository.find(
        {
          where: {
            parentId: basesnippet.id,
            snippetType: {inq: ['paragraph', 'task']},
          },
        },
        currentUser,
      );
      for (const child of children) {
        await this.applyACLSToChild(basesnippet, child, currentUser);
      }
    }

    private async applyACLSToChild(
      basesnippet: Basesnippet,
      child: Basesnippet,
      currentUser: {currentUser: UserProfile},
    ) {
      const updateAcls = this.baseACLS.reduce((currentValue, previousValue) => {
        if (basesnippet[previousValue])
          currentValue[previousValue] = arrayOfUniqueFrom(
            basesnippet[previousValue],
            child[previousValue],
          );
        return currentValue;
      }, {} as ExpandedBasesnippet);
      await this.updateByIdWithHistory(child.id as ID, updateAcls, currentUser);
    }

    private async applyFromOwnerAccessAndGetChanged(
      basesnippet: ExpandedBasesnippet,
      snippet: M & Relations,
    ) {
      const self = this as unknown as AutoAddRepository<M, ID, Relations>;
      const merge: typeof basesnippet = {
        ..._.omit(snippet, this.expandedACLS),
        ...basesnippet,
      };
      concatOwnerAccessGroups(merge);
      if (
        ['ownerGroup', 'accessGroups'].some(
          acl => basesnippet[acl as keyof typeof basesnippet],
        )
      )
        await self['aclDefaultOnCreation'](merge, false);
      return this.getChanged(merge, snippet);
    }

    private getChanged(merge: ExpandedBasesnippet, snippet: M & Relations) {
      return _.pickBy(
        merge,
        (v, k: keyof M) => JSON.stringify(snippet[k]) !== JSON.stringify(v),
      );
    }

    private isSharing(patches: Partial<Basesnippet>) {
      if (Object.keys(patches).length === 0) return false;
      return Object.keys(patches).every(d =>
        this.expandedACLS.includes(d as (typeof this.expandedACLS)[number]),
      );
    }

    private async addToHistory(snippet: M, user: UserProfile): Promise<void> {
      const historySnippet = await this.getHistorySnippet(snippet, user);
      const snippetCopy = _.omit(snippet, 'id');
      snippetCopy.parentId = historySnippet.id;
      snippetCopy.snippetType = 'updated';
      const baseSnippetRepository = await this.baseSnippetRepository();
      await baseSnippetRepository.create(snippetCopy, {currentUser: user});
    }

    private async getHistorySnippet(
      snippet: M,
      user: UserProfile,
    ): Promise<Basesnippet> {
      const baseSnippetRepository = await this.baseSnippetRepository();
      let historySnippet = await baseSnippetRepository.findOne(
        {where: {snippetType: 'history', parentId: snippet.id}},
        {currentUser: user},
      );

      if (historySnippet == null) {
        const historySnippetPayload = _.pick(snippet, [
          'isPrivate',
          'ownerGroup',
          'accessGroups',
          'readACL',
          'updateACL',
          'adminACL',
          'shareACL',
          'deleteACL',
          'createACL',
        ]);
        historySnippetPayload.parentId = snippet.id;
        historySnippetPayload.snippetType = 'history';
        historySnippet = await baseSnippetRepository.create(
          historySnippetPayload,
          {currentUser: user},
        );
      }
      return historySnippet;
    }

    async deleteByIdWithHistory(id: ID, options?: Options): Promise<void> {
      // Two steps:
      // 1. set snippet to 'deleted=true'
      // 2. inside websocket and after informing the clients, replace the parentId or delete the snippet
      await this.updateById(id as ID, {deleted: true}, options);
      const snippet = await this.findById(id, {}, options);
      if (snippet?.versionable) {
        if (snippet?.parentId) {
          const baseSnippetRepository = await this.baseSnippetRepository();
          const parent = await baseSnippetRepository.findById(
            snippet.parentId as unknown as ID,
            {},
            options,
          );
          const parentHistory = await this.getHistorySnippet(
            parent,
            options?.currentUser,
          );
          console.log('deleteById:parentHistory:', parentHistory);
          await this.updateById(
            id as ID,
            {parentId: parentHistory.id},
            options,
          );
        }
      } else {
        await this.deleteById(id as ID, options);
      }
    }

    async restoreDeletedId(id: ID, user: UserProfile): Promise<void> {
      const snippet = await this.findById(id, {}, {currentUser: user});
      if (snippet?.deleted && snippet.parentId) {
        const baseSnippetRepository = await this.baseSnippetRepository();
        const historySnippet = await baseSnippetRepository.findById(
          snippet.parentId as unknown as ID,
          {},
          {currentUser: user},
        );
        const restoredSnippet = {
          deleted: false,
          parentId: historySnippet.parentId,
        };
        await this.updateById(id, restoredSnippet, {
          currentUser: user,
        });
      }
    }

    private async updateParentTagsOnComment(basesnippet: Paragraph) {
      if (basesnippet.linkType !== 'comment') return;
      const self = this as unknown as AutoAddRepository<M, ID, Relations>;
      const parent = (await self.getParent(basesnippet)) as Paragraph;
      const tags = arrayOfUniqueFrom(parent.tags, basesnippet.tags);
      if (!_.isEqual(tags, parent.tags))
        await this.updateByIdWithHistory(
          parent.id as ID,
          {tags: tags} as ExpandedBasesnippet,
          {currentUser: {roles: ['admin']}},
          false,
        );
    }
  }
  return Mixed;
}

export interface SearchOptions {
  regex?: boolean;
  caseSensitive?: boolean;
  fuzzy?: boolean;
  logbookId?: string;
}

/** Search for literal occurrences unless regular expressions are explicitly enabled. */
export function createSearchRegExp(
  text: string,
  {regex = false, caseSensitive = false}: Omit<SearchOptions, 'fuzzy'> = {},
): RegExp {
  const pattern = regex ? text : text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    return new RegExp(pattern, caseSensitive ? '' : 'i');
  } catch {
    throw new HttpErrors.BadRequest('Invalid search regular expression.');
  }
}

function FindWithSearchRepositoryMixin<
  M extends Basesnippet & {id: ID},
  ID,
  Relations extends {subsnippets: M},
  R extends MixinTarget<DefaultCrudRepository<M, ID, Relations>>,
>(superClass: R) {
  class Mixed extends superClass {
    async recursivelyApplySearchCondition(
      user: UserProfile,
      fullFilter: Filter<M> | undefined,
      condition: Where<M>,
      filter: Filter<M> | undefined,
      snippets: {[id: string]: Basesnippet} = {},
      depth = 0,
    ) {
      const original = filter?.where;
      if (filter && !_.isEmpty(condition))
        filter.where = original ? {and: [original, condition]} : condition;
      let snippet;
      try {
        snippet = await this.find(fullFilter, {currentUser: user});
      } finally {
        if (filter) filter.where = original;
      }
      const fakeFirstLevel = {subsnippets: snippet} as unknown as Basesnippet;
      depth += 1;
      filterEmptySubsnippets(fakeFirstLevel, depth);
      fakeFirstLevel.subsnippets?.map(snip => {
        if (!_.has(snippets, snip.id)) snippets[snip.id] = snip;
      });
      if (!filter?.include || filter.include.length === 0) return snippets;
      for (const relation of filter?.include as Inclusion[]) {
        relation.scope = relation.scope ?? {};
        await this.recursivelyApplySearchCondition(
          user,
          fullFilter,
          condition,
          relation.scope as Filter<M>,
          snippets,
          depth,
        );
      }
    }

    async findWithSearch(
      search: string,
      user: UserProfile,
      filter: Filter<M> = {},
      searchOptions: SearchOptions = {},
    ): Promise<Basesnippet[]> {
      delete filter?.fields;
      standardiseIncludes(filter);
      const {searchCondition, fuzzy} = this.buildAdditionalConditions(
        search,
        searchOptions,
      );
      const {logbookId} = searchOptions;
      if (fuzzy && !logbookId?.trim())
        throw new HttpErrors.BadRequest('Fuzzy search requires a logbookId.');
      if (logbookId) {
        const [book] = await this.find(
          {
            where: {
              id: logbookId,
              snippetType: 'logbook',
              deleted: {neq: true},
            } as Where<M>,
            fields: {id: true} as Filter<M>['fields'],
            limit: 1,
          },
          {currentUser: user},
        );
        if (!book) throw new HttpErrors.NotFound('Logbook not found.');
        const scope = {parentId: book.id} as Where<M>;
        filter.where = filter.where ? {and: [scope, filter.where]} : scope;
      }
      if (fuzzy) return this.findFuzzyPage(user, filter, fuzzy);
      const snippets: {[id: string]: Basesnippet} = {};
      await this.recursivelyApplySearchCondition(
        user,
        filter,
        searchCondition,
        filter,
        snippets,
      );
      const desc = filter.order?.[0] === 'defaultOrder DESC';
      return Object.values(snippets).sort((first, second) =>
        desc
          ? second.defaultOrder - first.defaultOrder
          : first.defaultOrder - second.defaultOrder,
      );
    }

    private async findFuzzyPage(
      user: UserProfile,
      filter: Filter<M>,
      match: ReturnType<typeof fuzzySearch>,
    ): Promise<Basesnippet[]> {
      const where: Where<M> = {
        and: [
          filter.where!,
          {
            snippetType: {inq: ['paragraph', 'image']},
            deleted: {neq: true},
          } as Where<M>,
        ],
      };
      const childScope = (filter.include as Inclusion[] | undefined)?.find(
        item => item.relation === 'subsnippets',
      )?.scope?.where as Where<M> | undefined;
      // Keep ties stable across candidate batches and the final fetch.
      const order = [...(filter.order ?? [])];
      if (!order.some(key => /^id(?:\s|$)/.test(key))) order.push('id ASC');
      const deadline = performance.now() + 1000;
      const remaining = () => {
        const ms = Math.ceil(deadline - performance.now());
        if (ms <= 0)
          throw new HttpErrors.GatewayTimeout('Fuzzy search timed out.');
        return ms;
      };
      // Only readable entries in the selected logbook can be parents of matches.
      // Page in timeline order so a thread occupies one slot regardless of hit count.
      const ids: ID[] = [];
      let offset = filter.skip ?? filter.offset ?? 0;
      const limit = filter.limit ?? Infinity;
      const batchSize = 1024;
      const fields = [
        'id',
        'parentId',
        ...searchFields,
        'tags',
        'readACL',
      ] as unknown as Filter<M>['fields'];
      const children = this.inclusionResolvers.get('subsnippets')!;
      const inclusion = {
        relation: 'subsnippets',
        scope: {
          fields,
          where: {
            and: [
              {snippetType: 'paragraph', deleted: {neq: true}},
              ...(childScope ? [childScope] : []),
            ],
          },
        },
      };
      for (let skip = 0; ids.length < limit; skip += batchSize) {
        const entries = await this.find(
          {
            where,
            order,
            skip,
            limit: batchSize,
            fields,
          },
          {currentUser: user, maxTimeMS: remaining(), hint: {parentId: 1}},
        );
        if (!entries.length) break;
        const hits = new Set<string>();
        let level: {row: M; root: string}[] = entries.map(row => ({
          row,
          root: String(row.id),
        }));
        while (level.length) {
          const matched = new Set(match(level.map(item => item.row)));
          for (const {row, root} of level) if (matched.has(row)) hits.add(root);
          const pending = level.filter(item => !hits.has(item.root));
          if (!pending.length) break;
          // Resolve one level for all remaining threads, preserving each timeline root.
          const groups = (await children(
            pending.map(item => item.row),
            inclusion,
            {currentUser: user, maxTimeMS: remaining(), hint: {parentId: 1}},
          )) as (M[] | undefined)[];
          level = groups.flatMap((group, i) =>
            (group ?? []).map(row => ({row, root: pending[i].root})),
          );
        }
        for (const {id} of entries) {
          if (!hits.has(String(id))) continue;
          if (offset > 0) offset--;
          else ids.push(id);
          if (ids.length === limit) break;
        }
        if (entries.length < batchSize) break;
      }
      if (!ids.length) return [];
      // Reapply the original scope and permissions when hydrating matches.
      return this.find(
        {
          ...filter,
          order,
          skip: 0,
          offset: 0,
          where: {and: [where, {id: {inq: ids}} as Where<M>]},
        },
        {currentUser: user, maxTimeMS: remaining()},
      ) as unknown as Promise<Basesnippet[]>;
    }

    private buildAdditionalConditions(search: string, options: SearchOptions) {
      if (options.fuzzy && options.regex)
        throw new HttpErrors.BadRequest('Choose fuzzy search or regex search.');

      const selectors: Record<string, {inq?: string[]; nin?: string[]}> = {};
      const words: string[] = [];
      for (const part of search.split(options.fuzzy ? /\s+/ : ' ')) {
        const selector = /^(-?)([#@])/.exec(part);
        if (!selector) {
          const word = part.trimEnd();
          if (word) words.push(word);
          continue;
        }
        const field = selector[2] === '#' ? 'tags' : 'readACL';
        const operator = selector[1] ? 'nin' : 'inq';
        const values = (selectors[field] ??= {});
        (values[operator] ??= []).push(part.slice(selector[0].length));
      }

      if (options.fuzzy) {
        return {
          searchCondition: {} as Where<M>,
          fuzzy: fuzzySearch(
            [...new Set(words)],
            options.caseSensitive,
            selectors,
          ),
        };
      }
      const clauses: Where<M>[] = Object.entries(selectors).map(
        ([field, value]) => ({[field]: value}) as Where<M>,
      );
      const addPattern = (regexp: RegExp) => {
        clauses.push({
          or: searchFields.map(field => ({[field]: {regexp}}) as Where<M>),
        });
      };
      if (words.length)
        addPattern(createSearchRegExp(words.join(' ').trimStart(), options));
      return {
        searchCondition:
          clauses.length > 1 ? {and: clauses} : (clauses[0] ?? {}),
      };
    }

    async findIndexInBuffer(
      id: ID,
      user: UserProfile,
      filter?: Filter<M>,
    ): Promise<number> {
      const snippets = await this.find(filter, {
        currentUser: user,
      });
      return snippets.findIndex((snippet: M) => snippet.id === id);
    }
  }

  return Mixed;
}

function ExportRepositoryMixin<
  M extends Entity & {
    ownerGroup: string;
    accessGroups: string[];
    parentId?: string;
    id: string;
  },
  ID,
  Relations extends object,
  R extends MixinTarget<DefaultCrudRepository<M, ID, Relations>>,
>(superClass: R) {
  class Mixed extends superClass {
    @inject.getter(EXPORT_SERVICE)
    readonly exportServiceGetter: Getter<ExportService>;

    private exportFile = 'export.pdf';
    private basePath = '/tmp/';

    async prepareExport(
      exportType: string,
      response: Response,
      user: UserProfile,
      filter?: Filter<M>,
    ): Promise<Response> {
      this.excludeHistorySnippets(filter);
      const snippets = await this.find(filter, {
        currentUser: user,
      });
      const parentName = await this.getParentName(filter, snippets, user);
      const jobEntity = await this.createExportJob(snippets, filter, user);
      const {exportFile, exportDir} = this.createPathsFromJob(jobEntity);
      const removeTempFiles = () => {
        try {
          fs.rmSync(exportDir, {recursive: true, force: true});
        } catch (error) {
          console.error('Failed to remove temporary export files', error);
        }
      };
      try {
        const exportService = await this.exportServiceGetter();
        const outFile = await exportService.exportToPdf(
          snippets as unknown as Paragraph[],
          {exportFile, exportDir},
          _.pick(response?.req?.headers, 'authorization'),
          parentName,
        );
        response.download(outFile, err => {
          if (err) console.error('PDF export download failed', err);
          else console.log('File transferred successfully');
          removeTempFiles();
        });
        return response;
      } catch (error) {
        removeTempFiles();
        throw error;
      }
    }

    private excludeHistorySnippets(filter: Filter<M> | undefined) {
      filter?.include?.map((i: InclusionFilter) => {
        if (i === 'subsnippets') i = {relation: 'subsnippets'};
        i = i as Inclusion;
        if (i.relation === 'subsnippets') {
          i.relation = 'subsnippets';
          const sub = {snippetType: {nin: ['history', 'updated']}};
          if (!i.scope) i.scope = {where: sub};
          else if (i.scope.where) i.scope.where = {and: [i.scope.where, sub]};
          else i.scope.where = sub;
        }
      });
    }

    private async getParentName(
      filter: Filter<M> | undefined,
      snippets: (M & Relations)[],
      user: UserProfile,
    ) {
      if (!JSON.stringify(filter ?? '').includes('parentId')) return;
      const parentSnippet = await this.findById(
        snippets[0].parentId as ID,
        undefined,
        {currentUser: user},
      );
      return (parentSnippet as unknown as Logbook)?.name;
    }

    private async createExportJob(
      snippets: (M & Relations)[],
      filter: Filter<M> | undefined,
      user: UserProfile,
    ) {
      let job: Object = {};
      if (snippets.length > 0) {
        if (snippets[0]?.parentId) {
          const parent = await this.findById(
            snippets[0].parentId as unknown as ID,
            filter,
            {currentUser: user},
          );
          job = {
            ownerGroup: parent.ownerGroup,
            accessGroups: parent.accessGroups,
            parentId: parent.id,
            description: 'export',
            params: filter,
            snippetType: 'job',
          };
        } else {
          job = {
            description: 'export',
            params: filter,
            snippetType: 'job',
          };
        }
      } else {
        throw new HttpErrors.RangeNotSatisfiable();
      }

      const jobEntity = await this.create(job, {
        currentUser: user,
      });
      return jobEntity;
    }

    private createPathsFromJob(jobEntity: M) {
      const exportDir = this.basePath + jobEntity.id;
      if (!fs.existsSync(exportDir)) {
        fs.mkdirSync(exportDir, {recursive: true});
      }
      const exportFile = `${exportDir}/${this.exportFile}`;
      return {exportFile, exportDir};
    }
  }
  return Mixed;
}

export function SnippetRepositoryMixin<
  M extends Entity & {
    expiresAt: Date;
    versionable?: boolean;
    parentId?: string;
    id: string;
    deleted?: boolean;
  },
  ID,
  Relations extends object,
  R extends MixinTarget<DefaultCrudRepository<M, ID, Relations>>,
>(superClass: R) {
  return [
    UpdateAndDeleteRepositoryMixin,
    FindWithSearchRepositoryMixin,
    ExportRepositoryMixin,
  ].reduce(
    // eslint-disable-next-line  @typescript-eslint/no-explicit-any
    (previousValue, currentValue: any) => currentValue(previousValue),
    // eslint-disable-next-line  @typescript-eslint/no-explicit-any
    superClass as any,
  );
}

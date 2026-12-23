/**
 * Older views and templates use Gridster coordinates, missing widget IDs
 * and flat tag filters. Dockview needs stable panel IDs and WebSocket v2
 * reads grouped conditions. Convert both together so opening a saved view
 * preserves its filters and uses the same placement as the desktop client.
 * Omit null logbook destinations so templates resolve them on opening.
 * Keep Dockview state and explicit conditions, applying the web client's
 * five-distinct-tag limit to oversized exactlyOne groups.
 */
import {Db} from 'mongodb';
import {isDeepStrictEqual} from 'node:util';
import * as z from 'zod/mini';
import {
  MAX_EXACTLY_ONE_TAGS,
  viewConfigurationSchema,
} from '../models/view-configuration';
import {planUpdates} from './apply-updates';
import {defaultDockviewLayout} from './dockview-layout';
import type {Migration} from './migration';

export default class ViewConfigurationMigration implements Migration {
  readonly breaking = true;

  wouldChange(db: Db): Promise<boolean> {
    return this.plan(db).wouldChange();
  }

  migrate(db: Db): Promise<number> {
    return this.plan(db).apply();
  }

  private plan(db: Db) {
    const views = db.collection('Basesnippet');
    const cursor = views.find(
      {snippetType: 'view'},
      {projection: {configuration: 1}},
    );
    return planUpdates(cursor, views, ({_id, configuration}) => {
      let updated;
      try {
        updated = convert(configuration, String(_id));
      } catch (error) {
        throw new Error(`Invalid configuration in view ${_id}: ${error}`);
      }
      if (isDeepStrictEqual(configuration, updated)) return;
      return {
        filter: {_id, snippetType: 'view', configuration},
        update: {$set: {configuration: updated}},
      };
    });
  }
}

const legacyConfiguration = z.looseObject({
  widgetConfig: z.array(
    z.looseObject({
      id: z.optional(z.unknown()),
      config: z.looseObject({
        general: z.optional(z.looseObject({type: z.optional(z.string())})),
        filter: z.optional(z.looseObject({})),
      }),
    }),
  ),
});

function convert(input: unknown, viewId: string) {
  const configuration = legacyConfiguration.parse(input);
  const widgets = configuration.widgetConfig;
  const reserved = new Set(widgets.map(item => item.id));
  const seen = new Set<string>();
  const firstTasks = widgets.findIndex(
    item => item.config.general?.type === 'tasks',
  );
  const widgetConfig = widgets.flatMap((item, index) => {
    const {config} = item;
    const tasks = config.general?.type === 'tasks';
    // The web client opens only the first Tasks sidebar.
    if (tasks && index !== firstTasks) return [];
    let id = typeof item.id === 'string' ? item.id : '';
    if (!id.trim() || seen.has(id)) {
      // Keep the client key for local Tasks preferences across upgrades.
      const base = tasks ? `tasks-${viewId}` : `widget-${viewId}-${index}`;
      id = base;
      for (let suffix = 1; reserved.has(id); suffix++) id = `${base}-${suffix}`;
      reserved.add(id);
      delete configuration.dockviewLayout;
    }
    seen.add(id);
    for (const key of ['x', 'y', 'cols', 'rows']) delete item[key];
    const filter = config.filter ?? {};
    if (config.general?.type === 'logbook' && filter.targetId === null)
      delete filter.targetId;
    if ('tags' in filter || 'excludeTags' in filter) {
      filter.tagConditions ??= [
        {mode: 'any', tags: distinct(filter.tags)},
        {mode: 'none', tags: distinct(filter.excludeTags)},
      ].filter(rule => rule.tags.length);
      delete filter.tags;
      delete filter.excludeTags;
    }
    if (Array.isArray(filter.tagConditions)) {
      filter.tagConditions = filter.tagConditions.map(rule => {
        if (rule?.mode !== 'exactlyOne' || !Array.isArray(rule.tags))
          return rule;
        const tags = distinct(rule.tags);
        return tags.length > MAX_EXACTLY_ONE_TAGS
          ? {...rule, tags: tags.slice(0, MAX_EXACTLY_ONE_TAGS)}
          : rule;
      });
    }
    return [{...item, id, config: {view: {}, ...config, filter}}];
  });
  const result = viewConfigurationSchema.parse({
    isTemplate: false,
    ...configuration,
    widgetConfig,
  });
  result.dockviewLayout ??= defaultDockviewLayout(result.widgetConfig);
  return result;
}

function distinct(tags: unknown) {
  if (tags == null) return [];
  if (!Array.isArray(tags) || !tags.every(tag => typeof tag === 'string')) {
    throw new Error('Expected a list of strings in a saved view tag filter');
  }
  return [...new Set(tags)];
}

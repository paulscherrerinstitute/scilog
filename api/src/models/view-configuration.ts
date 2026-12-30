import * as z from 'zod/mini';

// Keep in sync with web/src/app/core/tag-filter.ts. Each candidate
// expands to a separate alternative in the REST filter.
export const MAX_EXACTLY_ONE_TAGS = 5;
const strings = z.array(z.string());
const tagConditionSchema = z
  .strictObject({
    mode: z.enum(['any', 'all', 'none', 'exactlyOne']),
    tags: strings,
  })
  .check(
    z.refine(
      rule =>
        rule.mode !== 'exactlyOne' ||
        new Set(rule.tags).size <= MAX_EXACTLY_ONE_TAGS,
      {
        error: `exactlyOne supports at most ${MAX_EXACTLY_ONE_TAGS} distinct tags.`,
      },
    ),
  );

// Subscriptions and persisted dashboards must interpret the same filters.
// Keep widget-specific settings while explicitly rejecting removed fields.
export const widgetFilterSchema = z
  .looseObject({
    targetId: z.optional(z.string()),
    additionalLogbooks: z.optional(strings),
    tagConditions: z.optional(z.array(tagConditionSchema)),
    ownerGroup: z.optional(z.string()),
    accessGroups: z.optional(strings),
    snippetType: z.optional(z.nullable(strings)),
  })
  .check(
    z.refine(filter => !('tags' in filter || 'excludeTags' in filter), {
      error: 'Use tagConditions instead of tags or excludeTags.',
    }),
  );

const widgetConfigSchema = z
  .looseObject({
    id: z.string().check(z.regex(/\S/)),
    config: z.looseObject({
      general: z.looseObject({
        type: z.optional(z.string()),
        title: z.optional(z.string()),
        readonly: z.optional(z.boolean()),
      }),
      filter: widgetFilterSchema,
      view: z.looseObject({
        order: z.optional(strings),
        hideMetadata: z.optional(z.boolean()),
        showSnippetHeader: z.optional(z.boolean()),
      }),
    }),
  })
  .check(
    z.refine(widget => !['x', 'y', 'cols', 'rows'].some(key => key in widget), {
      error: 'Use dockviewLayout instead of Gridster coordinates.',
    }),
  );

// Dockview owns the nested split tree and tab state. Retain its extensions.
const dockviewLayoutSchema = z.looseObject({
  grid: z.looseObject({
    root: z.looseObject({
      type: z.literal('branch'),
      data: z.array(z.unknown()),
    }),
    width: z.number(),
    height: z.number(),
    orientation: z.enum(['HORIZONTAL', 'VERTICAL']),
  }),
  panels: z.record(
    z.string(),
    z.looseObject({id: z.string(), contentComponent: z.string()}),
  ),
  activeGroup: z.optional(z.string()),
  edgeGroups: z.optional(z.looseObject({})),
});

export const viewConfigurationSchema = z.looseObject({
  isTemplate: z.boolean(),
  widgetConfig: z.array(widgetConfigSchema).check(
    z.refine(
      items => new Set(items.map(item => item.id)).size === items.length,
      {
        error: 'Widget IDs must be unique.',
      },
    ),
    z.refine(
      items => items.every(item => item.config.general.type !== 'tasks'),
      {
        error: 'Tasks is built into the sidebar. Remove it from widgetConfig.',
      },
    ),
  ),
  dockviewLayout: z.optional(dockviewLayoutSchema),
});

export type TagCondition = z.infer<typeof tagConditionSchema>;
export type WidgetFilter = z.infer<typeof widgetFilterSchema>;
export type WidgetConfig = z.infer<typeof widgetConfigSchema>;
export type ViewConfiguration = z.infer<typeof viewConfigurationSchema>;

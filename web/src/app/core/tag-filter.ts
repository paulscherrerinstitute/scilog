import { TagCondition, WidgetItemConfig } from '@model/config';

type Filter = WidgetItemConfig['filter'];
type TagClause = { tags: { inq: string[] } | { nin: string[] } } | { or: { and: TagClause[] }[] };

// Each selected tag adds an alternative that repeats all the other tags in the URL.
export const MAX_EXACTLY_ONE_TAGS = 5;

export const tagModeLabels: Record<TagCondition['mode'], string> = {
  any: 'Any of',
  all: 'All of',
  exactlyOne: 'Exactly one of',
  none: 'None of',
};

/** Read old views without mutating the stored filters. Empty rows have no effect. */
export function tagConditions(filter?: Filter): TagCondition[] {
  const rules: TagCondition[] = filter?.tagConditions ?? [
    { mode: 'any', tags: filter?.tags ?? [] },
    { mode: 'none', tags: filter?.excludeTags ?? [] },
  ];
  return rules
    .filter((rule) => rule.tags.length)
    .map(({ mode, tags }) => {
      const unique = [...new Set(tags)];
      return {
        mode,
        tags: mode === 'exactlyOne' ? unique.slice(0, MAX_EXACTLY_ONE_TAGS) : unique,
      };
    });
}

/** These clauses are ANDed in both LoopBack queries and the live feed. */
export function tagClauses(filter?: Filter): TagClause[] {
  return tagConditions(filter).flatMap(({ mode, tags }): TagClause[] => {
    switch (mode) {
      case 'any':
        return [{ tags: { inq: tags } }];
      case 'none':
        return [{ tags: { nin: tags } }];
      case 'all':
        return tags.map((tag) => ({ tags: { inq: [tag] } }));
      case 'exactlyOne':
        if (tags.length === 1) return [{ tags: { inq: tags } }];
        // Each alternative requires one selected tag and excludes all other selected tags.
        return [
          {
            or: tags.map((tag) => ({
              and: [
                { tags: { inq: [tag] } },
                { tags: { nin: tags.filter((other) => other !== tag) } },
              ],
            })),
          },
        ];
    }
  });
}

export function matchesTags(filter: Filter, values?: string[]): boolean {
  function matches(clause: TagClause): boolean {
    if ('or' in clause) return clause.or.some((group) => group.and.every(matches));
    const { tags } = clause;
    return 'inq' in tags
      ? tags.inq.some((tag) => values?.includes(tag))
      : !tags.nin.some((tag) => values?.includes(tag));
  }
  return tagClauses(filter).every(matches);
}

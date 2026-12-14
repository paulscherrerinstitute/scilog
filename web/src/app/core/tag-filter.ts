import { WidgetItemConfig } from '@model/config';

type Filter = WidgetItemConfig['filter'];
type TagClause = { tags: { inq: string[] } | { nin: string[] } };

/** These clauses are ANDed in both LoopBack queries and the live feed. */
export function tagClauses(filter?: Filter): TagClause[] {
  const clauses: TagClause[] = [];
  if (filter?.tags?.length) clauses.push({ tags: { inq: filter.tags } });
  if (filter?.excludeTags?.length) clauses.push({ tags: { nin: filter.excludeTags } });
  return clauses;
}

export function matchesTags(filter: Filter, values?: string[]): boolean {
  return tagClauses(filter).every(({ tags }) =>
    'inq' in tags
      ? tags.inq.some((tag) => values?.includes(tag))
      : !tags.nin.some((tag) => values?.includes(tag)),
  );
}

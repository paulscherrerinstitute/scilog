import {Searcher} from 'fast-fuzzy';
import {get} from 'lodash';
import type {Basesnippet} from '../models';

export const searchFields = ['name', 'description', 'htmlTextcontent'] as const;

export function fuzzySearch(
  terms: string[],
  caseSensitive: boolean | undefined,
  selectors: Record<string, {inq?: string[]; nin?: string[]}>,
) {
  // Search each distinct word once per request, even across batches.
  const seen = new Set<string>();
  const matches = terms.map(() => new Set<string>());
  return (rows: Basesnippet[]) => {
    const fresh = new Set<string>();
    const tokens = rows.map(row => {
      const words: string[] = [];
      for (const field of searchFields) {
        const text: unknown = get(row, field);
        if (typeof text !== 'string') continue;
        for (const word of text.split(/\s+/)) {
          if (!word) continue;
          words.push(word);
          if (!seen.has(word)) fresh.add(word);
        }
      }
      return words;
    });
    if (fresh.size) {
      const searcher = new Searcher([...fresh], {ignoreCase: !caseSensitive});
      terms.forEach((term, i) => {
        for (const word of searcher.search(term)) matches[i].add(word);
      });
      for (const word of fresh) seen.add(word);
    }
    return rows.filter(
      (row, i) =>
        matches.every(set => tokens[i].some(word => set.has(word))) &&
        Object.entries(selectors).every(([field, {inq, nin}]) => {
          const values: string[] = get(row, field) ?? [];
          return (
            (!inq || inq.some(v => values.includes(v))) &&
            !nin?.some(v => values.includes(v))
          );
        }),
    );
  };
}

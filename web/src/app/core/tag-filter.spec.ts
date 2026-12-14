import { matchesTags, tagClauses } from './tag-filter';

describe('logbook tags', () => {
  it('requires any included tag and gives exclusions precedence', () => {
    const filter = { tags: ['red', 'blue'], excludeTags: ['blue', 'test'] };
    expect(matchesTags(filter, ['red'])).toBe(true);
    expect(matchesTags(filter, ['red', 'test'])).toBe(false);
    expect(matchesTags(filter, ['blue'])).toBe(false);
    expect(matchesTags(filter, undefined)).toBe(false);
  });

  it('includes untagged entries unless a positive condition is present', () => {
    expect(tagClauses({ tags: [], excludeTags: [] })).toEqual([]);
    expect(matchesTags({ excludeTags: ['test'] }, undefined)).toBe(true);
  });
});

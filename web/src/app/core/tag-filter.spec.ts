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

describe('structured tag conditions', () => {
  it.each([
    ['any', [false, true, true, true]],
    ['all', [false, false, false, true]],
    ['none', [true, false, false, false]],
    ['exactlyOne', [false, true, false, false]],
  ] as const)('matches %s against distinct selected tags', (mode, expected) => {
    const filter = { tagConditions: [{ mode, tags: ['a', 'b', 'c', 'c'] }] };
    expect(
      [[], ['a', 'a', 'other'], ['a', 'c'], ['a', 'b', 'c']].map((tags) =>
        matchesTags(filter, tags),
      ),
    ).toEqual(expected);
  });

  it('combines conditions and ignores obsolete tags and empty groups', () => {
    const filter = {
      tags: ['old'],
      tagConditions: [
        { mode: 'all' as const, tags: ['a', 'b'] },
        { mode: 'none' as const, tags: ['draft'] },
        { mode: 'any' as const, tags: [] },
      ],
    };
    expect(tagClauses(filter)).toEqual([
      { tags: { inq: ['a'] } },
      { tags: { inq: ['b'] } },
      { tags: { nin: ['draft'] } },
    ]);
    expect(matchesTags(filter, ['a', 'b'])).toBe(true);
    expect(matchesTags(filter, ['a', 'b', 'draft'])).toBe(false);
  });

  it('expresses exactly one with standard LoopBack operators', () => {
    expect(tagClauses({ tagConditions: [{ mode: 'exactlyOne', tags: ['a', 'b'] }] })).toEqual([
      {
        or: [
          { and: [{ tags: { inq: ['a'] } }, { tags: { nin: ['b'] } }] },
          { and: [{ tags: { inq: ['b'] } }, { tags: { nin: ['a'] } }] },
        ],
      },
    ]);
  });
});

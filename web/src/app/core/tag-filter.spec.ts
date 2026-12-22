import {
  entryTagClauses,
  matchesEntryTags,
  matchesTags,
  tagClauses,
  tagConditions,
} from './tag-filter';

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

  it('limits each exactly-one group to the first five distinct tags across queries and live updates', () => {
    const tags = ['a', 'a', 'b', 'c', 'd', 'e', 'f'];
    const filter = { tagConditions: [{ mode: 'exactlyOne' as const, tags }] };
    expect(tagConditions(filter)[0].tags).toEqual(['a', 'b', 'c', 'd', 'e']);
    const [clause] = tagClauses(filter);
    expect('or' in clause && clause.or.length).toBe(5);
    expect(matchesTags(filter, ['e'])).toBe(true);
    expect(matchesTags(filter, ['f'])).toBe(false);
    expect(matchesTags(filter, ['a', 'e'])).toBe(false);
    for (const mode of ['any', 'all', 'none'] as const) {
      expect(tagConditions({ tagConditions: [{ mode, tags }] })[0].tags).toHaveLength(6);
    }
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

describe('tags picked in a feed', () => {
  const filter = { tags: ['ops'], excludeTags: ['draft'], entryTags: ['plan', 'S1', 'plan'] };

  it('asks an entry for every picked tag on top of the conditions of the view', () => {
    expect(entryTagClauses(filter)).toEqual([
      { tags: { inq: ['ops'] } },
      { tags: { nin: ['draft'] } },
      { tags: { inq: ['plan'] } },
      { tags: { inq: ['S1'] } },
    ]);
    expect(matchesEntryTags(filter, ['ops', 'plan', 'S1'])).toBe(true);
    expect(matchesEntryTags(filter, ['ops', 'plan'])).toBe(false);
    expect(matchesEntryTags(filter, ['plan', 'S1'])).toBe(false);
    expect(matchesEntryTags(filter, ['ops', 'plan', 'S1', 'draft'])).toBe(false);
  });

  it('leaves them out of what a reply has to match', () => {
    expect(tagClauses(filter)).toEqual([{ tags: { inq: ['ops'] } }, { tags: { nin: ['draft'] } }]);
    expect(matchesTags(filter, ['ops'])).toBe(true);
    expect(matchesTags(filter, ['plan', 'S1'])).toBe(false);
  });
});

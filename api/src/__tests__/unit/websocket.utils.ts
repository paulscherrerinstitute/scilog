import {expect} from '@loopback/testlab';
import {Suite} from 'mocha';
import {UpdateDescription} from 'mongodb';
import {Basesnippet} from '../../models';
import {matchesFilterSettings} from '../../utils/websocket-subscriptions';

describe('Websocket unit tests', function (this: Suite) {
  [
    {
      input: [{tags: ['a']}, {filter: {}}],
      expected: true,
    },
    {
      input: [
        {tags: ['a', 'p']},
        {filter: {tagConditions: [{mode: 'any' as const, tags: ['b', 'c']}]}},
      ],
      expected: false,
    },
    {
      input: [{snippetType: 'anotherType'}, {filter: {snippetType: ['aType']}}],
      expected: false,
    },
    {
      input: [{snippetType: 'aType'}, {filter: {snippetType: ['aType']}}],
      expected: true,
    },
    {
      input: [
        {tags: ['a', 'p']},
        {filter: {tagConditions: [{mode: 'any' as const, tags: ['a', 'c']}]}},
      ],
      expected: true,
    },
    {
      input: [
        {tags: ['a', 'p'], snippetType: 'anotherType'},
        {
          filter: {
            tagConditions: [{mode: 'any' as const, tags: ['a', 'c']}],
            snippetType: ['aType'],
          },
        },
      ],
      expected: false,
    },
    {
      input: [
        {tags: ['a', 'p'], snippetType: 'aType'},
        {
          filter: {
            tagConditions: [{mode: 'any' as const, tags: ['a', 'c']}],
            snippetType: ['aType'],
          },
        },
      ],
      expected: true,
    },
    {
      input: [
        {tags: ['b', 'p'], snippetType: 'aType'},
        {
          filter: {
            tagConditions: [{mode: 'any' as const, tags: ['a', 'c']}],
            snippetType: ['aType'],
          },
        },
      ],
      expected: false,
    },
    {
      input: [
        {tags: ['b', 'p'], snippetType: 'aType'},
        {filter: {snippetType: []}},
      ],
      expected: true,
    },
    {
      input: [
        {tags: ['b', 'p'], snippetType: 'aType'},
        {filter: {tagConditions: [{mode: 'any' as const, tags: []}]}},
      ],
      expected: true,
    },
    {
      input: [
        {tags: ['b', 'p'], snippetType: 'aType'},
        {
          filter: {
            tagConditions: [{mode: 'any' as const, tags: []}],
            snippetType: [],
          },
        },
      ],
      expected: true,
    },
    {
      input: [
        {tags: [], snippetType: 'aType'},
        {
          filter: {
            tagConditions: [{mode: 'any' as const, tags: ['a', 'c']}],
            snippetType: ['aType'],
          },
        },
      ],
      expected: false,
    },
    {
      input: [
        {tags: [], snippetType: 'aType'},
        {
          filter: {
            tagConditions: [{mode: 'any' as const, tags: ['a', 'c']}],
            snippetType: ['aType'],
          },
        },
        {updatedFields: {tags: []}, removedFields: []},
      ],
      expected: true,
    },
  ].forEach((t, i) => {
    it(`Should test matchesFilterSettings ${i}`, () => {
      expect(
        matchesFilterSettings(
          t.input[0] as Basesnippet,
          t.input[1],
          t.input[2] as UpdateDescription<Basesnippet>,
        ),
      ).to.be.eql(t.expected);
    });
  });
});

for (const field of ['tags', 'snippetType'] as const) {
  it(`notifies filtered subscribers when MongoDB removes ${field}`, () => {
    expect(
      matchesFilterSettings(
        {snippetType: 'paragraph', tags: []},
        {
          filter:
            field === 'tags'
              ? {tagConditions: [{mode: 'any', tags: ['matching-value']}]}
              : {snippetType: ['matching-value']},
        },
        {updatedFields: {}, removedFields: [field]},
      ),
    ).to.equal(true);
  });
}

describe('WebSocket tag conditions', () => {
  const accepts = (tags?: string[]) =>
    matchesFilterSettings(
      {snippetType: 'paragraph', tags},
      {
        filter: {
          tagConditions: [
            {mode: 'all', tags: ['a', 'b']},
            {mode: 'exactlyOne', tags: ['x', 'x', 'y']},
            {mode: 'none', tags: ['hidden']},
            {mode: 'any', tags: []},
          ],
        },
      },
    );

  it('combines groups, counts distinct tags and ignores empty groups', () => {
    expect(accepts(['a', 'b'])).to.equal(false);
    expect(accepts(['a', 'b', 'x'])).to.equal(true);
    expect(accepts(['a', 'b', 'x', 'y'])).to.equal(false);
    expect(accepts(['a', 'x'])).to.equal(false);
    expect(accepts(['a', 'b', 'x', 'hidden'])).to.equal(false);
    expect(accepts()).to.equal(false);
    expect(
      matchesFilterSettings(
        {snippetType: 'paragraph'},
        {filter: {tagConditions: [{mode: 'none', tags: ['hidden']}]}},
      ),
    ).to.equal(true);
  });

  it('delivers individual tag edits and truncations that remove a match', () => {
    const config = {
      filter: {tagConditions: [{mode: 'any' as const, tags: ['old']}]},
    };
    const snippet = {snippetType: 'paragraph', tags: ['new']};
    expect(matchesFilterSettings(snippet, config)).to.equal(false);
    expect(
      matchesFilterSettings(snippet, config, {
        updatedFields: {'tags.0': 'new'},
        removedFields: [],
      } as UpdateDescription<Basesnippet>),
    ).to.equal(true);
    expect(
      matchesFilterSettings(snippet, config, {
        updatedFields: {},
        removedFields: [],
        truncatedArrays: [{field: 'tags', newSize: 1}],
      }),
    ).to.equal(true);
  });
});

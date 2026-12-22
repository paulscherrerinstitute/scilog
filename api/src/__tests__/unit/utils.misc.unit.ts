import {modelToJsonSchema} from '@loopback/rest';
import {expect} from '@loopback/testlab';
import {Suite} from 'mocha';
import {Basesnippet} from '../../models';
import {
  validateFieldsVSModel,
  defaultSequentially,
  concatOwnerAccessGroups,
  arrayOfUniqueFrom,
  filterEmptySubsnippets,
  standardiseIncludes,
  setHtmlTextcontent,
} from '../../utils/misc';

describe('Utils unit tests', function (this: Suite) {
  it('Should filterEmptySubsnippets', () => {
    const snippet = {
      id: '1',
      subsnippets: [
        {
          id: '2',
          subsnippets: [
            undefined,
            {id: '3', subsnippets: [{id: '7'}, undefined]},
            {id: '4', subsnippets: [undefined, undefined]},
            {id: '5', subsnippets: undefined},
            {id: '6', subsnippets: []},
          ],
        },
      ],
    } as Basesnippet;
    filterEmptySubsnippets(snippet);
    expect(snippet).to.eql({
      id: '1',
      subsnippets: [
        {id: '2', subsnippets: [{id: '3', subsnippets: [{id: '7'}]}]},
      ],
    });
  });

  [
    {
      id: '1',
      subsnippets: [
        {
          id: '2',
          subsnippets: [
            undefined,
            {id: '3', subsnippets: [{id: '7'}, undefined]},
            {id: '4', subsnippets: [undefined, undefined]},
            {id: '5', subsnippets: undefined},
            {id: '6', subsnippets: []},
          ],
        },
        undefined,
      ],
    },
    {
      id: '1',
      subsnippets: [
        {
          id: '2',
          subsnippets: [
            undefined,
            {id: '3', subsnippets: [{id: '7'}, undefined]},
            {id: '4', subsnippets: [undefined, undefined]},
            {id: '5', subsnippets: undefined},
            {id: '6', subsnippets: []},
          ],
        },
      ],
    },
    {
      id: '1',
      subsnippets: [
        {
          id: '2',
          subsnippets: [
            {id: '3', subsnippets: [{id: '7'}, undefined]},
            {id: '4', subsnippets: [undefined, undefined]},
            {id: '5', subsnippets: undefined},
            {id: '6', subsnippets: []},
          ],
        },
      ],
    },
    {
      id: '1',
      subsnippets: [
        {id: '2', subsnippets: [{id: '3', subsnippets: [{id: '7'}]}]},
      ],
    },
  ].forEach((t, i) => {
    it(`Should filterEmptySubsnippets with maxDept ${i}`, () => {
      const snippet = {
        id: '1',
        subsnippets: [
          {
            id: '2',
            subsnippets: [
              undefined,
              {id: '3', subsnippets: [{id: '7'}, undefined]},
              {id: '4', subsnippets: [undefined, undefined]},
              {id: '5', subsnippets: undefined},
              {id: '6', subsnippets: []},
            ],
          },
          undefined,
        ],
      } as Basesnippet;
      filterEmptySubsnippets(snippet, i);
      expect(snippet).to.eql(t);
    });
  });

  it('Should check a valid object against a model schema', () => {
    // eslint-disable-next-line no-unused-expressions
    expect(
      validateFieldsVSModel(
        {snippetType: 'aSnippetType'},
        modelToJsonSchema(Basesnippet),
        function (p: object) {
          return p;
        },
      ),
    ).to.be.null;
  });

  it('Should check an invalid object against a model schema', () => {
    const error = validateFieldsVSModel(
      {something: 'something'},
      modelToJsonSchema(Basesnippet),
      function (p: object) {
        return p;
      },
    );
    expect(error.code).to.be.eql('VALIDATION_FAILED');
    expect(error.message).to.be.eql('Validation error');
    expect(error).to.be.instanceOf(Error);
    expect(error.statusCode).to.be.eql(422);
    expect(error.details.messages).to.be.eql({
      something: ['is not defined in the model'],
    });
  });

  it('Should default to the first non undefined or non empty list or non empty object value or last element', () => {
    expect(defaultSequentially(1, 2, 3)).to.be.eql(1);
    expect(defaultSequentially(1, undefined, 3)).to.be.eql(1);
    expect(defaultSequentially(1, 2, undefined)).to.be.eql(1);
    expect(defaultSequentially(1, false, 3)).to.be.eql(1);
    expect(defaultSequentially(1, 2, false)).to.be.eql(1);
    expect(defaultSequentially(1, [], 3)).to.be.eql(1);
    expect(defaultSequentially(1, 2, [])).to.be.eql(1);
    expect(defaultSequentially(1, {}, 3)).to.be.eql(1);
    expect(defaultSequentially(1, 2, {})).to.be.eql(1);
    expect(defaultSequentially({}, 2, {})).to.be.eql(2);
    expect(defaultSequentially([], 2, {})).to.be.eql(2);
    expect(defaultSequentially({}, [], 3)).to.be.eql(3);
    expect(defaultSequentially({}, [], undefined, false, null, 5)).to.be.eql(5);
    expect(defaultSequentially({}, [], undefined, false, [])).to.be.eql([]);
    expect(defaultSequentially({}, [], undefined, false, {})).to.be.eql({});
    expect(defaultSequentially({}, [], undefined, false, undefined)).to.be.eql(
      undefined,
    );
    expect(defaultSequentially({}, [], undefined, false, false)).to.be.eql(
      false,
    );
    expect(defaultSequentially({}, [], undefined, false, null)).to.be.eql(null);
  });

  [
    {
      input: {
        ownerGroup: 'a',
        accessGroups: ['b'],
      },
      expected: {ownerGroup: 'a', accessGroups: ['a', 'b']},
    },
    {
      input: {},
      expected: {},
    },
    {
      input: {readACL: ['a']},
      expected: {readACL: ['a']},
    },
    {
      input: {readACL: ['a'], ownerGroup: 'b'},
      expected: {readACL: ['a'], ownerGroup: 'b'},
    },
    {
      input: {ownerGroup: 'b'},
      expected: 'error',
    },
    {
      input: {accessGroups: ['b']},
      expected: 'error',
    },
  ].forEach((t, i) => {
    it(`Should test concatOwnerAccessGroups ${i}`, () => {
      if (t.expected === 'error')
        try {
          concatOwnerAccessGroups(t.input);
        } catch (err) {
          expect(err.name).to.be.eql('ForbiddenError');
        }
      else {
        concatOwnerAccessGroups(t.input);
        expect(t.input).to.be.eql(t.expected);
      }
    });
  });

  [
    {
      input: ['a', null, 'b', undefined, 'a'],
      expected: ['a', 'b'],
    },
    {
      input: [null, undefined],
      expected: [],
    },
    {
      input: ['a', null, 'b', undefined, 'a', [1], [2], [2]],
      expected: ['a', 'b', 1, 2],
    },
    {
      input: [[1], [2], [2], 'a', null, 'b', undefined, 'a', [2]],
      expected: [1, 2, 'a', 'b'],
    },
  ].forEach((t, i) => {
    it(`Should test arrayOfUniqueFrom ${i}`, () => {
      expect(arrayOfUniqueFrom(...t.input)).to.be.eql(t.expected);
    });
  });

  [
    {
      input: {include: ['a']},
      expected: {include: [{relation: 'a'}]},
    },
    {
      input: {include: [{relation: 'a'}]},
      expected: {include: [{relation: 'a'}]},
    },
    {
      input: {},
      expected: {},
    },
    {
      input: {include: ['a'], where: 'b'},
      expected: {include: [{relation: 'a'}], where: 'b'},
    },
    {
      input: {include: [{relation: 'a', include: ['c']}]},
      expected: {include: [{relation: 'a', include: [{relation: 'c'}]}]},
    },
  ].forEach((t, i) => {
    it(`Should test standardiseIncludes ${i}`, () => {
      standardiseIncludes(t.input);
      expect(t.input).to.be.eql(t.expected);
    });
  });

  [
    {input: undefined, expected: undefined},
    {input: {textcontent: undefined}, expected: {textcontent: undefined}},
    {
      input: {textcontent: '<p></p>'},
      expected: {textcontent: '<p></p>', htmlTextcontent: ''},
    },
    {
      input: {textcontent: '<p>a</p>'},
      expected: {textcontent: '<p>a</p>', htmlTextcontent: 'a'},
    },
    {
      input: {textcontent: '<p><div>abc</div>def</p>'},
      expected: {
        textcontent: '<p><div>abc</div>def</p>',
        htmlTextcontent: 'abcdef',
      },
    },
    {
      input: {textcontent: '<p>def</p><div>ghi</div>'},
      expected: {
        textcontent: '<p>def</p><div>ghi</div>',
        htmlTextcontent: 'defghi',
      },
    },
    {
      input: {textcontent: '<p>h &hearts;</p>'},
      expected: {textcontent: '<p>h &hearts;</p>', htmlTextcontent: 'h ♥'},
    },
  ].forEach((t, i) => {
    it(`Should test setHtmlTextcontent ${i}`, () => {
      setHtmlTextcontent(t.input);
      expect(t.input).to.be.eql(t.expected);
    });
  });
});

import {
  parseWebsocketMessage,
  websocketClientMessageSchema,
  websocketServerMessageSchema,
} from '../../utils/websocket-protocol';
import {expect} from '@loopback/testlab';

describe('Websocket protocol', () => {
  it('limits only exactlyOne and counts distinct tags per group', () => {
    const tags = ['a', 'b', 'c', 'd', 'e'];
    const config = {
      filter: {
        tagConditions: [
          {mode: 'exactlyOne', tags: [...tags, 'a']},
          {mode: 'exactlyOne', tags: ['f']},
          {mode: 'any', tags: [...tags, 'f']},
        ],
      },
    };
    const message = {
      type: 'subscribe',
      subscriptionId: 'channel',
      logbookId: 'book',
      config,
    };
    expect(parseWebsocketMessage(JSON.stringify(message))).to.eql({
      status: 'valid',
      message,
    });
  });
  for (const message of [
    {type: 'authenticate', token: 'jwt', version: 2},
    {
      type: 'subscribe',
      subscriptionId: 'channel',
      logbookId: 'book',
      config: {
        filter: {tagConditions: [{mode: 'any' as const, tags: ['one']}]},
      },
    },
    {
      type: 'subscribe',
      subscriptionId: 'channel',
      logbookId: 'book',
      config: null,
    },
    {type: 'unsubscribe', subscriptionId: 'channel'},
  ]) {
    it('parses command ' + JSON.stringify(message), () => {
      const frame = message;
      expect(parseWebsocketMessage(JSON.stringify(frame))).to.eql({
        status: 'valid',
        message: frame,
      });
    });
  }
  for (const frame of ['{', 'null', '[]', '{}', '{"message":null}']) {
    it('rejects invalid frame ' + frame, () => {
      expect(parseWebsocketMessage(frame).status).to.equal('invalid');
    });
  }
  for (const message of [
    {join: 'book', token: 'jwt'},
    {message: {join: 'book', token: 'jwt'}},
    {type: {toString: null}},
    {type: ['subscribe']},
    {type: 'authenticate', token: 'jwt'},
    {type: 'authenticate', token: 'jwt', version: 0},
    {type: 'authenticate', token: 'jwt', version: 1},
  ]) {
    it('rejects unsupported protocol ' + JSON.stringify(message), () => {
      const result = parseWebsocketMessage(JSON.stringify(message));
      expect(result).to.containEql({
        status: 'invalid',
        code: 'PROTOCOL_MISMATCH',
        close: true,
      });
    });
  }
  for (const config of [
    [],
    {filter: []},
    {filter: {tagConditions: [{mode: 'any' as const, tags: [1]}]}},
    {
      filter: {
        tagConditions: [
          {mode: 'exactlyOne', tags: ['a', 'b', 'c', 'd', 'e', 'f']},
        ],
      },
    },
    {filter: {tags: ['old']}},
    {filter: {excludeTags: []}},
    {filter: {tagConditions: [{mode: 'unknown', tags: ['test']}]}},
    {filter: {snippetType: 'task'}},
  ]) {
    it('rejects malformed addressed filters ' + JSON.stringify(config), () => {
      expect(
        parseWebsocketMessage(
          JSON.stringify({
            type: 'subscribe',
            subscriptionId: 'channel',
            logbookId: 'book',
            config,
          }),
        ),
      ).to.containEql({
        status: 'invalid',
        code: 'INVALID_SUBSCRIPTION',
        subscriptionId: 'channel',
      });
    });
  }
});

describe('WebSocket schemas', () => {
  const subscribe = {
    type: 'subscribe',
    subscriptionId: 'channel',
    logbookId: 'book',
  };

  it('preserves widget configuration without accepting mixed commands', () => {
    const config = {
      filter: {
        tagConditions: [{mode: 'any' as const, tags: ['tag']}],
        customFilter: true,
      },
      view: {expanded: true},
    };
    expect(websocketClientMessageSchema.parse({...subscribe, config})).to.eql({
      ...subscribe,
      config,
    });
    expect(
      websocketClientMessageSchema.safeParse({...subscribe, token: 'jwt'})
        .success,
    ).to.equal(false);
  });

  for (const subscriptionId of ['', ' ', 'a'.repeat(129), 1, null]) {
    it(`rejects invalid subscription identifiers: ${JSON.stringify(subscriptionId)}`, () => {
      expect(
        websocketClientMessageSchema.safeParse({...subscribe, subscriptionId})
          .success,
      ).to.equal(false);
    });
  }

  for (const frame of [
    {type: 'error', code: 'UNKNOWN_ERROR', message: 'failure'},
    {type: 'authenticated', version: 1},
    {type: 'joined', subscriptionId: 'channel'},
    {type: 'ping', authenticated: true},
    {
      type: 'notification',
      subscriptionId: 'channel',
      event: {operationType: 'unknown', documentKey: {_id: 'entry'}},
    },
    {
      type: 'notification',
      subscriptionId: 'channel',
      event: {operationType: 'insert', documentKey: {_id: 'entry'}},
    },
    {
      type: 'notification',
      subscriptionId: 'channel',
      event: {
        operationType: 'update',
        documentKey: {_id: 'entry'},
        updateDescription: {updatedFields: {}, removedFields: [12]},
      },
    },
  ]) {
    it(`rejects an invalid server frame: ${JSON.stringify(frame)}`, () => {
      expect(websocketServerMessageSchema.safeParse(frame).success).to.equal(
        false,
      );
    });
  }

  it('preserves JSON document fields and Mongo update metadata', () => {
    const frame = {
      type: 'notification',
      subscriptionId: 'channel',
      event: {
        operationType: 'update',
        documentKey: {_id: 'entry'},
        fullDocument: null,
        updateDescription: {
          updatedFields: {textcontent: 'new', nested: {value: 4}},
          removedFields: ['title'],
          truncatedArrays: [],
        },
        clusterTime: {$timestamp: {t: 1, i: 2}},
      },
    };
    expect(websocketServerMessageSchema.parse(frame)).to.eql(frame);
  });
});

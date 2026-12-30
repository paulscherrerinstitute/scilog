import {TokenService} from '@loopback/authentication';
import {securityId} from '@loopback/security';
import {expect} from '@loopback/testlab';
import * as fc from 'fast-check';
import {randomInt} from 'node:crypto';
import {
  parseWebsocketMessage,
  WebsocketServerMessage,
} from '../../utils/websocket-protocol';
import {
  WebsocketContainer,
  WebsocketSession,
} from '../../utils/websocket-subscriptions';

const jwt: {
  sign(payload: {exp: number}, secret: string): string;
} = require('jsonwebtoken');

// Replay a CI failure with WS_FUZZ_SEED=<reported seed> npm test.
const configuredSeed = process.env.WS_FUZZ_SEED;
const seeds =
  configuredSeed === undefined
    ? [randomInt(-0x80000000, 0x80000000), randomInt(-0x80000000, 0x80000000)]
    : [Number(configuredSeed)];
if (
  configuredSeed !== undefined &&
  (!/^-?\d+$/.test(configuredSeed) ||
    !Number.isInteger(seeds[0]) ||
    seeds[0] < -0x80000000 ||
    seeds[0] > 0x7fffffff)
)
  throw new Error('WS_FUZZ_SEED must be a signed 32-bit integer');
console.info(
  `WebSocket input fuzz seeds: ${seeds.join(', ')} (replay: WS_FUZZ_SEED=<seed>)`,
);
const json = fc.jsonValue({maxDepth: 4});
const id = fc.oneof(
  fc.constantFrom('__proto__', 'constructor', 'toString', '雪', '\u0000'),
  fc.string({maxLength: 127}).map(value => 's' + value),
);
const invalidId = fc.oneof(
  fc.constantFrom('', ' ', null),
  fc.integer(),
  fc.array(fc.string(), {maxLength: 4}),
  fc.string({minLength: 129, maxLength: 160}),
);
const invalidTags = fc.oneof(
  fc.integer(),
  fc.boolean(),
  fc.string(),
  fc.array(fc.integer(), {minLength: 1, maxLength: 8}),
);
const invalidConfig = invalidTags.map(tags => ({
  filter: {tagConditions: [{mode: 'any', tags}]},
}));
const config = fc.record({
  filter: fc.record({
    tagConditions: fc.array(
      fc.oneof(
        fc.record({
          mode: fc.constantFrom('any', 'all', 'none'),
          tags: fc.array(fc.string(), {maxLength: 8}),
        }),
        fc.record({
          mode: fc.constant('exactlyOne'),
          tags: fc.array(fc.string(), {maxLength: 5}),
        }),
      ),
      {maxLength: 4},
    ),
    snippetType: fc.option(fc.array(fc.string(), {maxLength: 8})),
  }),
  metadata: json,
});
const validCommand = fc.oneof(
  fc.record({
    type: fc.constant('authenticate'),
    token: fc.string().map(value => 'token-' + value),
    version: fc.constant(2),
  }),
  fc.record({
    type: fc.constant('subscribe'),
    subscriptionId: id,
    logbookId: id,
    config: fc.option(config),
  }),
  fc.record({type: fc.constant('unsubscribe'), subscriptionId: id}),
);
const invalidCommand = fc.oneof(
  fc.record({
    type: fc.constant('authenticate'),
    token: fc.oneof(fc.integer(), fc.boolean(), fc.constant(null)),
    version: fc.constant(2),
  }),
  fc.record({
    type: fc.constant('authenticate'),
    token: fc.constant('jwt'),
    version: fc.integer().filter(version => version !== 2),
  }),
  fc.record({
    type: fc.constant('subscribe'),
    subscriptionId: invalidId,
    logbookId: id,
  }),
  fc.record({
    type: fc.constant('subscribe'),
    subscriptionId: id,
    logbookId: invalidId,
  }),
  fc.record({
    type: fc.constant('subscribe'),
    subscriptionId: id,
    logbookId: id,
    config: invalidConfig,
  }),
  fc.record({type: fc.constant('unsubscribe'), subscriptionId: invalidId}),
  fc.record({
    type: fc.constantFrom({toString: null}, ['subscribe'], null, true),
  }),
);

for (const seed of seeds) {
  describe(`WebSocket input fuzzing (seed ${seed})`, () => {
    const parameters = {seed, numRuns: 1000};

    it('classifies arbitrary text, UTF-8 bytes, and nested JSON without throwing', () => {
      const wire = fc.oneof(
        fc.string({maxLength: 512}),
        fc
          .uint8Array({maxLength: 512})
          .map(bytes => Buffer.from(bytes).toString('utf8')),
        json.map(value => JSON.stringify(value)),
      );
      fc.assert(
        fc.property(wire, text => {
          const result = parseWebsocketMessage(text);
          if (result.status === 'valid') {
            expect(result.message).to.eql(JSON.parse(text));
          } else {
            expect(result.error).to.be.a.String();
            expect(result.code).to.be.oneOf(
              'INVALID_MESSAGE',
              'PROTOCOL_MISMATCH',
              'INVALID_SUBSCRIPTION',
            );
          }
        }),
        parameters,
      );
    });

    it('rejects truncated valid commands as malformed JSON', () => {
      fc.assert(
        fc.property(validCommand, message => {
          const wire = JSON.stringify(message);
          expect(parseWebsocketMessage(wire.slice(0, -1))).to.containEql({
            status: 'invalid',
            code: 'INVALID_MESSAGE',
          });
        }),
        parameters,
      );
    });

    it('round-trips valid commands and preserves their configuration', () => {
      fc.assert(
        fc.property(validCommand, message => {
          const wire = JSON.stringify(message);
          expect(parseWebsocketMessage(wire)).to.eql({
            status: 'valid',
            message: JSON.parse(wire),
          });
        }),
        parameters,
      );
    });

    it('rejects mutated command fields and unsupported versions', () => {
      fc.assert(
        fc.property(invalidCommand, message => {
          const result = parseWebsocketMessage(JSON.stringify(message));
          expect(result.status).to.equal('invalid');
          if (message.type === 'subscribe' || message.type === 'unsubscribe') {
            expect(result).to.containEql({code: 'INVALID_SUBSCRIPTION'});
            expect(result).not.to.containEql({close: true});
          }
          if (
            message.type === 'authenticate' &&
            'version' in message &&
            message.version !== 2
          )
            expect(result).to.containEql({
              code: 'PROTOCOL_MISMATCH',
              close: true,
            });
        }),
        parameters,
      );
    });

    it('keeps existing subscriptions after malformed replacement requests', async () => {
      const token = jwt.sign(
        {exp: Math.floor(Date.now() / 1000) + 3600},
        'fuzz-test-secret',
      );
      const verifier = {
        verifyToken: async () => ({[securityId]: 'user', roles: ['group']}),
      } as unknown as TokenService;
      await fc.assert(
        fc.asyncProperty(invalidConfig, async malformedConfig => {
          const registry: WebsocketContainer = Object.create(null);
          const sent: WebsocketServerMessage[] = [];
          let closed = false;
          const session = new WebsocketSession(
            {
              readyState: 1,
              send: text => sent.push(JSON.parse(text)),
              close: () => {
                closed = true;
              },
            },
            verifier,
            registry,
          );
          const send = (message: object) =>
            session.handleMessage(JSON.stringify(message));
          try {
            await send({type: 'authenticate', token, version: 2});
            await send({
              type: 'subscribe',
              subscriptionId: 'one',
              logbookId: 'book',
            });
            await send({
              type: 'subscribe',
              subscriptionId: 'two',
              logbookId: 'other',
            });
            const first = registry.book[0];
            const second = registry.other[0];
            await send({
              type: 'subscribe',
              subscriptionId: 'one',
              logbookId: 'other',
              config: malformedConfig,
            });
            expect(registry.book).to.eql([first]);
            expect(registry.other).to.eql([second]);
            expect(session.isAuthenticated()).to.equal(true);
            expect(closed).to.equal(false);
            expect(sent[sent.length - 1]).to.containEql({
              type: 'error',
              code: 'INVALID_SUBSCRIPTION',
              subscriptionId: 'one',
            });
          } finally {
            session.close();
          }
          expect(Object.keys(registry)).to.eql([]);
        }),
        {seed, numRuns: 250},
      );
    });
  });
}

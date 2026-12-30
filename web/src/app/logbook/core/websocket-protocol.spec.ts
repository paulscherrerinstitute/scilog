import * as fc from 'fast-check';
import { inject } from 'vitest';
import * as z from 'zod/mini';
import { parseNotification, parseServerMessage, websocketConfigSchema } from './websocket-protocol';

declare module 'vitest' {
  export interface ProvidedContext {
    websocketFuzzSeed: string | null;
  }
}

const configuredSeed = inject('websocketFuzzSeed') ?? undefined;
// Replay a CI failure with WS_FUZZ_SEED=<reported seed> npm test.
const seeds =
  configuredSeed === undefined
    ? Array.from(crypto.getRandomValues(new Int32Array(2)))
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
  `WebSocket server input fuzz seeds: ${seeds.join(', ')} (replay: WS_FUZZ_SEED=<seed>)`,
);
const json = fc.jsonValue({ maxDepth: 4 });
const id = fc.oneof(
  fc.constantFrom('__proto__', 'constructor', 'toString', '雪', '\u0000'),
  fc.string({ maxLength: 127 }).map((value) => 's' + value),
);
const event = id.chain((documentId) =>
  fc.oneof(
    fc.record({
      documentKey: fc.constant({ _id: documentId }),
      operationType: fc.constantFrom('insert' as const, 'replace' as const),
      fullDocument: fc.record({
        _id: fc.constant(documentId),
        textcontent: fc.string(),
        metadata: json,
      }),
    }),
    fc.record({
      documentKey: fc.constant({ _id: documentId }),
      operationType: fc.constant('update' as const),
      updateDescription: fc.record({
        updatedFields: fc.record({ textcontent: fc.string(), metadata: json }),
        removedFields: fc.array(fc.string(), { maxLength: 8 }),
      }),
    }),
  ),
);
const validMessage = fc.oneof(
  fc.constant({ type: 'ping' }),
  fc.constant({ type: 'authenticated', version: 2 }),
  fc.record({ type: fc.constant('joined'), subscriptionId: id, logbookId: id }),
  fc.record({ type: fc.constant('unsubscribed'), subscriptionId: id }),
  fc.record({ type: fc.constant('notification'), subscriptionId: id, event }),
  fc.record({
    type: fc.constant('error'),
    code: fc.constantFrom(
      'PROTOCOL_MISMATCH',
      'INVALID_MESSAGE',
      'INVALID_SUBSCRIPTION',
      'AUTHENTICATION_FAILED',
      'SUBSCRIPTION_FAILED',
    ),
    message: fc.string(),
    subscriptionId: fc.option(id, { nil: undefined }),
  }),
);
const invalidId = fc.oneof(
  fc.constantFrom('', ' ', null),
  fc.integer(),
  fc.string({ minLength: 129, maxLength: 160 }),
);
const invalidMessage = fc.oneof(
  fc.record({ type: fc.constantFrom({ toString: null }, null, ['joined'], true) }),
  fc.record({ type: fc.string().map((value) => 'unknown-' + value) }),
  fc.record({
    type: fc.constant('authenticated'),
    version: fc.integer().filter((version) => version !== 2),
  }),
  fc.record({ type: fc.constant('joined'), subscriptionId: invalidId, logbookId: id }),
  fc.record({ type: fc.constant('ping'), extra: json }),
  fc.record({
    type: fc.constant('error'),
    code: fc.string().map((value) => 'UNKNOWN_' + value),
    message: fc.string(),
  }),
  fc.record({
    type: fc.constant('notification'),
    subscriptionId: id,
    event: fc.record({
      documentKey: fc.record({ _id: fc.integer() }),
      operationType: fc.constant('insert'),
      fullDocument: fc.record({ _id: id }),
    }),
  }),
  fc.record({
    type: fc.constant('notification'),
    subscriptionId: id,
    event: fc.record({
      documentKey: fc.record({ _id: id }),
      operationType: fc.constant('update'),
      updateDescription: fc.record({
        updatedFields: fc.constant({}),
        removedFields: fc.array(fc.integer(), { minLength: 1, maxLength: 8 }),
      }),
    }),
  }),
);

/** Distinguish deliberate input rejection from accidental parser exceptions. */
function isValidationError(error: unknown): boolean {
  return error instanceof SyntaxError || error instanceof z.core.$ZodError;
}

for (const seed of seeds) {
  describe(`WebSocket server input fuzzing (seed ${seed})`, () => {
    const parameters = { seed, numRuns: 1000 };

    it('handles arbitrary text with only deliberate validation errors', () => {
      fc.assert(
        fc.property(fc.string({ maxLength: 512 }), (text) => {
          try {
            parseServerMessage(text);
            return true;
          } catch (error) {
            return isValidationError(error);
          }
        }),
        parameters,
      );
    });

    it('handles nested JSON without unexpected exceptions', () => {
      fc.assert(
        fc.property(json, (value) => {
          try {
            parseServerMessage(JSON.stringify(value));
            return true;
          } catch (error) {
            return error instanceof z.core.$ZodError;
          }
        }),
        parameters,
      );
    });

    it('rejects truncated valid frames as malformed JSON', () => {
      fc.assert(
        fc.property(validMessage, (message) => {
          const wire = JSON.stringify(message);
          try {
            parseServerMessage(wire.slice(0, -1));
            return false;
          } catch (error) {
            return error instanceof SyntaxError;
          }
        }),
        parameters,
      );
    });

    it('round-trips every valid frame variant without losing payload fields', () => {
      fc.assert(
        fc.property(validMessage, (message) => {
          const wire = JSON.stringify(message);
          return JSON.stringify(parseServerMessage(wire)) === wire;
        }),
        parameters,
      );
    });

    it('rejects mutated discriminators, versions, identifiers and event fields', () => {
      fc.assert(
        fc.property(invalidMessage, (message) => {
          try {
            parseServerMessage(JSON.stringify(message));
            return false;
          } catch (error) {
            return error instanceof z.core.$ZodError;
          }
        }),
        parameters,
      );
    });

    it('preserves identifiers and payloads for every generated change operation', () => {
      fc.assert(
        fc.property(event, (value) => {
          const parsed = parseServerMessage(
            JSON.stringify({
              type: 'notification',
              subscriptionId: 'one',
              event: value,
            }),
          );
          if (parsed.type !== 'notification') return false;
          const notification = parseNotification(parsed.event);
          if (
            notification.id !== value.documentKey._id ||
            notification.operationType !== value.operationType
          )
            return false;
          if (value.operationType === 'update')
            return (
              JSON.stringify(notification.content) ===
              JSON.stringify(value.updateDescription.updatedFields)
            );
          if (value.operationType === 'insert' || value.operationType === 'replace') {
            const { _id, ...document } = value.fullDocument;
            return (
              JSON.stringify(notification.content) === JSON.stringify({ ...document, id: _id })
            );
          }
          return false;
        }),
        parameters,
      );
    });
  });
}

it('allows five distinct exactlyOne tags per subscription group without limiting other modes', () => {
  const valid = (mode: string, tags: string[]) =>
    websocketConfigSchema.safeParse({ filter: { tagConditions: [{ mode, tags }] } }).success;
  const five = ['a', 'b', 'c', 'd', 'e'];
  expect(valid('exactlyOne', [...five, 'a'])).toBe(true);
  expect(valid('exactlyOne', [...five, 'f'])).toBe(false);
  expect(valid('all', [...five, 'f'])).toBe(true);
});

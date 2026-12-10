import * as z from 'zod/mini';

/** Version required when a connection authenticates. */
export const WEBSOCKET_PROTOCOL_VERSION = 1;

/** Nonempty identifiers used by logbooks and addressed subscriptions. */
export const subscriptionIdSchema = z.string().check(
  z.minLength(1),
  z.maxLength(128),
  z.refine(value => value.trim().length > 0),
);

const optionalStrings = z.optional(z.nullable(z.array(z.string())));

/** Widget configuration preserves additional fields; empty filters impose no restriction. */
export const websocketConfigSchema = z.looseObject({
  filter: z.optional(
    z.nullable(
      z.looseObject({
        tags: optionalStrings,
        snippetType: optionalStrings,
        excludeTags: optionalStrings,
      }),
    ),
  ),
});

/** Commands accepted from clients; authentication must precede subscriptions. */
export const websocketClientMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('authenticate'),
    token: z.string().check(z.refine(value => value.trim().length > 0)),
    version: z.literal(WEBSOCKET_PROTOCOL_VERSION),
  }),
  z.strictObject({
    type: z.literal('subscribe'),
    subscriptionId: subscriptionIdSchema,
    logbookId: subscriptionIdSchema,
    config: z.optional(z.nullable(websocketConfigSchema)),
  }),
  z.strictObject({
    type: z.literal('unsubscribe'),
    subscriptionId: subscriptionIdSchema,
  }),
]);

/** Reportable protocol errors, including terminal authentication/version failures. */
export const websocketErrorCodeSchema = z.enum([
  'PROTOCOL_MISMATCH',
  'INVALID_MESSAGE',
  'INVALID_SUBSCRIPTION',
  'AUTHENTICATION_FAILED',
  'SUBSCRIPTION_FAILED',
]);

// Snippet fields vary by widget; preserve them while validating event structure.
const documentSchema = z.looseObject({_id: z.string()});
const eventFields = {documentKey: z.looseObject({_id: z.string()})};

/** JSON change events delivered by the API; Mongo-specific metadata is preserved. */
export const changeEventSchema = z.discriminatedUnion('operationType', [
  z.looseObject({
    ...eventFields,
    operationType: z.literal('insert'),
    fullDocument: documentSchema,
  }),
  z.looseObject({
    ...eventFields,
    operationType: z.literal('update'),
    fullDocument: z.optional(z.nullable(documentSchema)),
    updateDescription: z.looseObject({
      updatedFields: z.record(z.string(), z.unknown()),
      removedFields: z.array(z.string()),
    }),
  }),
  z.looseObject({
    ...eventFields,
    operationType: z.literal('replace'),
    fullDocument: documentSchema,
  }),
]);

/** Server frames with typed control messages and addressed notifications. */
export const websocketServerMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({type: z.literal('ping')}),
  z.strictObject({
    type: z.literal('authenticated'),
    version: z.literal(WEBSOCKET_PROTOCOL_VERSION),
  }),
  z.strictObject({
    type: z.literal('joined'),
    subscriptionId: subscriptionIdSchema,
    logbookId: subscriptionIdSchema,
  }),
  z.strictObject({
    type: z.literal('unsubscribed'),
    subscriptionId: subscriptionIdSchema,
  }),
  z.strictObject({
    type: z.literal('notification'),
    subscriptionId: subscriptionIdSchema,
    event: changeEventSchema,
  }),
  z.strictObject({
    type: z.literal('error'),
    code: websocketErrorCodeSchema,
    message: z.string(),
    subscriptionId: z.optional(subscriptionIdSchema),
  }),
]);

export type WebsocketConfig = z.infer<typeof websocketConfigSchema>;
export type WebsocketClientMessage = z.infer<
  typeof websocketClientMessageSchema
>;
export type WebsocketErrorCode = z.infer<typeof websocketErrorCodeSchema>;
export type ChangeEvent = z.infer<typeof changeEventSchema>;
export type WebsocketServerMessage = z.infer<
  typeof websocketServerMessageSchema
>;
export type WebsocketMessage = WebsocketClientMessage | WebsocketServerMessage;

/** Parsing either produces a protocol command or a reportable validation error. */
export type WebsocketParseResult =
  | {status: 'valid'; message: WebsocketClientMessage}
  | {
      status: 'invalid';
      error: string;
      code: WebsocketErrorCode;
      subscriptionId?: string;
      close?: boolean;
    };

/**
 * Decode a client frame using the client schema and classify validation failures.
 * Unsupported versions and commands close the connection; malformed subscription
 * requests report their scope without affecting other registrations.
 * @param message - Untrusted JSON received from the connection.
 */
export function parseWebsocketMessage(message: string): WebsocketParseResult {
  let request: unknown;
  try {
    request = JSON.parse(message);
  } catch {
    return {
      status: 'invalid',
      code: 'INVALID_MESSAGE',
      error: 'Message invalid',
    };
  }
  const parsed = websocketClientMessageSchema.safeParse(request);
  if (parsed.success) return {status: 'valid', message: parsed.data};
  if (typeof request !== 'object' || request === null || Array.isArray(request))
    return {
      status: 'invalid',
      code: 'INVALID_MESSAGE',
      error: 'Message invalid',
    };
  if (
    !('type' in request) ||
    typeof request.type !== 'string' ||
    !['authenticate', 'subscribe', 'unsubscribe'].includes(request.type) ||
    (request.type === 'authenticate' &&
      (!('version' in request) ||
        request.version !== WEBSOCKET_PROTOCOL_VERSION))
  )
    return {
      status: 'invalid',
      code: 'PROTOCOL_MISMATCH',
      error: 'Unsupported live-update protocol. Refresh to reconnect.',
      close: true,
    };
  if (request.type === 'subscribe' || request.type === 'unsubscribe') {
    const id = subscriptionIdSchema.safeParse(
      'subscriptionId' in request ? request.subscriptionId : undefined,
    );
    return {
      status: 'invalid',
      code: 'INVALID_SUBSCRIPTION',
      error: 'Subscription invalid',
      ...(id.success ? {subscriptionId: id.data} : {}),
    };
  }
  return {
    status: 'invalid',
    code: 'INVALID_MESSAGE',
    error: 'Authentication invalid',
  };
}

import { MAX_EXACTLY_ONE_TAGS } from '@shared/tag-filter';
import { ChangeStreamNotification } from './changestreamnotification.model';
import * as z from 'zod/mini';

/** Version required when a connection authenticates. */
export const WEBSOCKET_PROTOCOL_VERSION = 2;

/** Nonempty identifiers used by logbooks and addressed subscriptions. */
export const subscriptionIdSchema = z.string().check(
  z.minLength(1),
  z.maxLength(128),
  z.refine((value) => value.trim().length > 0),
);

const optionalStrings = z.optional(z.nullable(z.array(z.string())));

/** Widget configuration preserves additional fields; empty filters impose no restriction. */
export const websocketConfigSchema = z.looseObject({
  filter: z.optional(
    z.nullable(
      z.looseObject({
        tagConditions: z.optional(
          z.array(
            z
              .strictObject({
                mode: z.enum(['any', 'all', 'none', 'exactlyOne']),
                tags: z.array(z.string()),
              })
              .check(
                z.refine(
                  (rule) =>
                    rule.mode !== 'exactlyOne' || new Set(rule.tags).size <= MAX_EXACTLY_ONE_TAGS,
                ),
              ),
          ),
        ),
        // Reject v1 fields rather than silently subscribing without a filter.
        tags: z.optional(z.never()),
        snippetType: optionalStrings,
        excludeTags: z.optional(z.never()),
      }),
    ),
  ),
});

/** Commands accepted from clients; authentication must precede subscriptions. */
export const websocketClientMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('authenticate'),
    token: z.string().check(z.refine((value) => value.trim().length > 0)),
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
const documentSchema = z.looseObject({ _id: z.string() });
const eventFields = { documentKey: z.looseObject({ _id: z.string() }) };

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
  z.strictObject({ type: z.literal('ping') }),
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
export type WebsocketClientMessage = z.infer<typeof websocketClientMessageSchema>;
export type WebsocketErrorCode = z.infer<typeof websocketErrorCodeSchema>;
export type ChangeEvent = z.infer<typeof changeEventSchema>;
export type WebsocketServerMessage = z.infer<typeof websocketServerMessageSchema>;
export type WebsocketMessage = WebsocketClientMessage | WebsocketServerMessage;

/** Decode a server frame using the server schema. */
export function parseServerMessage(data: unknown): WebsocketServerMessage {
  const frame: unknown = typeof data === 'string' ? JSON.parse(data) : undefined;
  return websocketServerMessageSchema.parse(frame);
}

/** Translate a Mongo change payload to the notification model consumed by widgets. */
export function parseNotification(event: ChangeEvent): ChangeStreamNotification {
  const notification: ChangeStreamNotification = {
    id: event.documentKey._id,
    operationType: event.operationType,
  };
  if (event.operationType === 'update') {
    const { updatedFields, removedFields } = event.updateDescription;
    notification.content = updatedFields;
    if (removedFields.length) notification.removedFields = removedFields;
  } else if (
    (event.operationType === 'insert' || event.operationType === 'replace') &&
    event.fullDocument
  ) {
    const { _id, ...document } = event.fullDocument;
    notification.content = _id ? { ...document, id: _id } : document;
  }
  return notification;
}

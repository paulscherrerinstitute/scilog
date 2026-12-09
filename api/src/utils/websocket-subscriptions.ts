import {TokenService} from '@loopback/authentication';
import {UserProfile} from '@loopback/security';
import {ChangeStreamDocument, UpdateDescription} from 'mongodb';
import WebSocket from 'ws';
import type {Basesnippet} from '../models';

/**
 * Optional subscription filters supplied by the client.
 *
 * Missing, null, or empty filter arrays impose no restriction. Additional
 * configuration fields are accepted; excludeTags is validated but not applied.
 */
export interface WebsocketConfig {
  filter?: {
    tags?: string[] | null;
    snippetType?: string[] | null;
    excludeTags?: string[] | null;
    [field: string]: unknown;
  } | null;
  [field: string]: unknown;
}

/** Transport operations needed to deliver protocol messages to a client. */
export interface WebsocketConnection {
  /** Connection state; when supplied, sends require WebSocket.OPEN. */
  readonly readyState?: number;
  send(message: string): void;
}

interface WebsocketUser extends UserProfile {
  roles: string[];
}

/** An authenticated logbook subscription and its notification filters. */
export interface WebsocketClient {
  ws: WebsocketConnection;
  user: WebsocketUser;
  config: WebsocketConfig;
}

/** Active subscriptions indexed by logbook ID. */
export type WebsocketContainer = Record<string, WebsocketClient[]>;

type FilterField = 'tags' | 'snippetType';
type FilteredSnippet = Pick<Basesnippet, 'tags' | 'snippetType'>;

/**
 * Serialize and send a server message if the connection is open.
 *
 * Serialization and synchronous send failures are logged without propagating.
 *
 * @param socket - Recipient connection.
 * @param message - Server protocol frame to serialize as JSON.
 */
export function sendSocketMessage(
  socket: WebsocketConnection,
  message:
    | {error: string}
    | {ping: 'ping'}
    | Record<'new-notification', ChangeStreamDocument<Basesnippet>>,
): void {
  if (socket.readyState !== undefined && socket.readyState !== WebSocket.OPEN)
    return;
  try {
    socket.send(JSON.stringify(message));
  } catch (error) {
    console.error('Failed to send live update', error);
  }
}

/**
 * Remove every subscription owned by a connection and delete empty logbook lists.
 * Calling this repeatedly is safe; the transport itself is not closed.
 *
 * @param socket - Connection whose subscriptions should be removed.
 * @param subscriptions - Registry to update in place.
 */
export function closeWebsocketSession(
  socket: WebsocketConnection,
  subscriptions: WebsocketContainer,
): void {
  for (const key of Object.keys(subscriptions)) {
    subscriptions[key] = subscriptions[key].filter(
      client => client.ws !== socket,
    );
    if (subscriptions[key].length === 0) delete subscriptions[key];
  }
}

/**
 * Validate a client frame, authenticate its JWT, and register a subscription.
 *
 * Invalid input and tokens receive error frames; incomplete requests are ignored.
 * Each accepted join appends a subscription without a success acknowledgment.
 * A connection closed during authentication is not registered.
 *
 * @param socket - Connection receiving the request and any error response.
 * @param message - Untrusted client JSON.
 * @param jwtService - Token verifier used for this join.
 * @param subscriptions - Registry to update after successful authentication.
 * @returns Resolves after processing; unexpected failures propagate to the caller.
 */
export async function handleWebsocketMessage(
  socket: WebsocketConnection,
  message: string,
  jwtService: TokenService,
  subscriptions: WebsocketContainer,
): Promise<void> {
  let container: unknown;
  try {
    container = JSON.parse(message);
  } catch {
    sendSocketMessage(socket, {error: 'Message invalid'});
    return;
  }
  if (!isObject(container)) {
    sendSocketMessage(socket, {error: 'Message invalid'});
    return;
  }
  const request = container.message;
  if (!isObject(request) || !('join' in request) || !('token' in request))
    return;
  const {join, token, config} = request;
  if (
    typeof join !== 'string' ||
    typeof token !== 'string' ||
    (config != null && !isConfig(config))
  ) {
    sendSocketMessage(socket, {error: 'Message invalid'});
    return;
  }
  const subscriptionConfig = config ?? {filter: {}};
  let user: UserProfile;
  try {
    user = await jwtService.verifyToken(token);
  } catch {
    sendSocketMessage(socket, {error: 'Token invalid'});
    return;
  }
  if (!hasRoles(user)) {
    sendSocketMessage(socket, {error: 'Token invalid'});
    return;
  }
  // Authentication can finish after the socket closes.
  if (socket.readyState !== undefined && socket.readyState !== WebSocket.OPEN)
    return;
  if (!Object.prototype.hasOwnProperty.call(subscriptions, join)) {
    Object.defineProperty(subscriptions, join, {
      value: [],
      writable: true,
      configurable: true,
      enumerable: true,
    });
  }
  subscriptions[join].push({ws: socket, user, config: subscriptionConfig});
}

/**
 * Check tag and snippet-type filters against a snippet and its changed fields.
 *
 * Edit snippets always match. A field also matches when its filter is empty or
 * MongoDB reports that field as updated or removed, so clients can reconcile it.
 * Both tag and snippet-type conditions must match. excludeTags is not applied.
 *
 * @param snippet - Current snippet values.
 * @param config - Subscription filters.
 * @param changeUpdate - MongoDB field changes, when available for an update.
 * @returns Whether the subscription should receive the notification.
 */
export function matchesFilterSettings(
  snippet: FilteredSnippet,
  config: WebsocketConfig,
  changeUpdate?: UpdateDescription<Basesnippet>,
): boolean {
  if (snippet.snippetType === 'edit') return true;
  const tagCondition =
    matchFilterField(config, changeUpdate, 'tags') ||
    (config.filter?.tags?.some(tag => snippet.tags?.includes(tag)) ?? false);
  const snippetTypeCondition =
    matchFilterField(config, changeUpdate, 'snippetType') ||
    (config.filter?.snippetType?.includes(snippet.snippetType) ?? false);
  return tagCondition && snippetTypeCondition;
}

function matchFilterField(
  config: WebsocketConfig,
  changeUpdate: UpdateDescription<Basesnippet> | undefined,
  field: FilterField,
): boolean {
  return (
    !config.filter?.[field]?.length ||
    changeUpdate?.removedFields?.includes(field) === true ||
    changeUpdate?.updatedFields?.[field] !== undefined
  );
}

function hasRoles(user: UserProfile): user is WebsocketUser {
  const roles: unknown = user.roles;
  return Array.isArray(roles) && roles.every(role => typeof role === 'string');
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isConfig(value: unknown): value is WebsocketConfig {
  if (!isObject(value)) return false;
  if (value.filter == null) return true;
  if (!isObject(value.filter)) return false;
  const filter = value.filter;
  return ['tags', 'snippetType', 'excludeTags'].every(field =>
    isOptionalStringArray(filter[field]),
  );
}

function isOptionalStringArray(
  value: unknown,
): value is string[] | null | undefined {
  return (
    value == null ||
    (Array.isArray(value) && value.every(item => typeof item === 'string'))
  );
}

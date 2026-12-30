import {TokenService} from '@loopback/authentication';
import {UserProfile} from '@loopback/security';
import {UpdateDescription} from 'mongodb';
import WebSocket from 'ws';
import type {Basesnippet} from '../models';
import {
  parseWebsocketMessage,
  WebsocketConfig,
  WebsocketServerMessage,
  WEBSOCKET_PROTOCOL_VERSION,
} from './websocket-protocol';

const jwt: {decode(token: string): unknown} = require('jsonwebtoken');

/** Operations needed for server delivery and protocol-driven connection closure. */
export interface WebsocketConnection {
  readonly readyState?: number;
  send(message: string): void;
  close(code: number, reason: string): void;
}

interface WebsocketUser extends UserProfile {
  roles: string[];
}

/** An addressed subscription owned by one authenticated connection. */
export interface WebsocketClient {
  ws: WebsocketConnection;
  user: WebsocketUser;
  config: WebsocketConfig;
  subscriptionId: string;
  logbookId: string;
  session: WebsocketSession;
}

/** Active subscriptions indexed by logbook ID. */
export type WebsocketContainer = Record<string, WebsocketClient[]>;
type FilterField = 'tags' | 'snippetType';
type FilteredSnippet = Pick<Basesnippet, 'tags' | 'snippetType'>;

/** Serialize a server frame; closed sockets and synchronous send failures are contained. */
export function sendSocketMessage(
  socket: WebsocketConnection,
  message: WebsocketServerMessage,
): void {
  if (socket.readyState !== undefined && socket.readyState !== WebSocket.OPEN)
    return;
  try {
    socket.send(JSON.stringify(message));
  } catch (error) {
    console.error('Failed to send live update', error);
  }
}

/** Own authentication, expiry, and independent subscriptions for one connection. */
export class WebsocketSession {
  private user?: WebsocketUser;
  private expiresAt = 0;
  private expiry?: ReturnType<typeof setTimeout>;
  private attempt = 0;
  private closed = false;
  private readonly registrations = new Map<string, WebsocketClient>();

  constructor(
    private readonly socket: WebsocketConnection,
    private readonly jwtService: TokenService,
    private readonly subscriptions: WebsocketContainer,
  ) {}

  /** Whether this connection may currently receive authenticated updates. */
  isAuthenticated(): boolean {
    return !this.closed && !!this.user && this.expiresAt > Date.now();
  }

  /**
   * Validate a frame and authenticate, register, or cancel its addressed subscription.
   *
   * Reauthentication invalidates existing registrations before verification starts.
   * Closed or superseded authentication attempts cannot register a session.
   * @param message - Untrusted JSON received from this connection.
   */
  async handleMessage(message: string): Promise<void> {
    if (this.closed) return;
    const parsed = parseWebsocketMessage(message);
    if (parsed.status === 'invalid') {
      sendSocketMessage(this.socket, {
        type: 'error',
        message: parsed.error,
        code: parsed.code,
        ...(parsed.subscriptionId
          ? {subscriptionId: parsed.subscriptionId}
          : {}),
      });
      if (parsed.close) {
        this.close();
        this.socket.close(1002, 'Unsupported protocol');
      }
      return;
    }
    const request = parsed.message;
    if (request.type === 'authenticate') {
      await this.authenticate(request.token);
      return;
    }
    const user = this.user;
    if (!this.isAuthenticated() || !user) {
      this.rejectAuthentication('Session not authenticated');
      return;
    }
    if (request.type === 'unsubscribe') {
      this.removeSubscription(request.subscriptionId);
      sendSocketMessage(this.socket, {
        subscriptionId: request.subscriptionId,
        type: 'unsubscribed',
      });
      return;
    }
    this.removeSubscription(request.subscriptionId);
    if (
      !Object.prototype.hasOwnProperty.call(
        this.subscriptions,
        request.logbookId,
      )
    )
      Object.defineProperty(this.subscriptions, request.logbookId, {
        value: [],
        writable: true,
        configurable: true,
        enumerable: true,
      });
    const client: WebsocketClient = {
      ws: this.socket,
      user,
      config: request.config ?? {filter: {}},
      subscriptionId: request.subscriptionId,
      logbookId: request.logbookId,
      session: this,
    };
    this.registrations.set(request.subscriptionId, client);
    this.subscriptions[request.logbookId].push(client);
    sendSocketMessage(this.socket, {
      subscriptionId: request.subscriptionId,
      type: 'joined',
      logbookId: request.logbookId,
    });
  }

  /** Cancel authentication, expiry, and every owned subscription; safe to repeat. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    ++this.attempt;
    this.resetAuthentication();
  }

  private async authenticate(token: string): Promise<void> {
    const attempt = ++this.attempt;
    this.resetAuthentication();
    let user: UserProfile;
    let claims: unknown;
    try {
      user = await this.jwtService.verifyToken(token);
      claims = jwt.decode(token);
    } catch {
      if (!this.closed && attempt === this.attempt)
        this.rejectAuthentication('Token invalid');
      return;
    }
    if (
      this.closed ||
      attempt !== this.attempt ||
      (this.socket.readyState !== undefined &&
        this.socket.readyState !== WebSocket.OPEN)
    )
      return;
    if (
      !hasRoles(user) ||
      !hasExpiry(claims) ||
      claims.exp * 1000 <= Date.now()
    ) {
      this.rejectAuthentication('Token invalid or expired');
      return;
    }
    this.user = user;
    this.expiresAt = claims.exp * 1000;
    this.checkExpiry(attempt);
    sendSocketMessage(this.socket, {
      type: 'authenticated',
      version: WEBSOCKET_PROTOCOL_VERSION,
    });
  }

  private checkExpiry(attempt: number): void {
    if (this.closed || attempt !== this.attempt) return;
    const remaining = this.expiresAt - Date.now();
    if (remaining <= 0) {
      this.rejectAuthentication('Token expired');
      return;
    }
    this.expiry = setTimeout(
      () => this.checkExpiry(attempt),
      Math.min(remaining, 2_147_483_647),
    );
  }

  private rejectAuthentication(error: string): void {
    sendSocketMessage(this.socket, {
      type: 'error',
      message: error,
      code: 'AUTHENTICATION_FAILED',
    });
    this.close();
    this.socket.close(1008, 'Authentication failed');
  }

  private resetAuthentication(): void {
    clearTimeout(this.expiry);
    this.user = undefined;
    this.expiresAt = 0;
    for (const id of this.registrations.keys()) this.removeSubscription(id);
  }

  private removeSubscription(id: string): void {
    const client = this.registrations.get(id);
    if (!client) return;
    this.registrations.delete(id);
    const remaining = this.subscriptions[client.logbookId].filter(
      entry => entry !== client,
    );
    if (remaining.length) this.subscriptions[client.logbookId] = remaining;
    else delete this.subscriptions[client.logbookId];
  }
}

function hasExpiry(value: unknown): value is {exp: number} {
  return (
    typeof value === 'object' &&
    value !== null &&
    'exp' in value &&
    typeof value.exp === 'number' &&
    Number.isFinite(value.exp)
  );
}

function hasRoles(user: UserProfile): user is WebsocketUser {
  const roles: unknown = user.roles;
  return Array.isArray(roles) && roles.every(role => typeof role === 'string');
}

/**
 * Check tag and snippet-type filters against a snippet and its changed fields.
 *
 * Edit snippets always match. A field also matches when its filter is empty or
 * MongoDB reports that field as updated or removed, so clients can reconcile it.
 * All tag groups and the snippet-type restriction must match.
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
  const {tagConditions = [], snippetType} = config.filter ?? {};
  if (
    snippetType?.length &&
    !changed(changeUpdate, 'snippetType') &&
    !snippetType.includes(snippet.snippetType)
  )
    return false;
  if (!tagConditions.length || changed(changeUpdate, 'tags')) return true;
  const values = new Set(snippet.tags);
  return tagConditions.every(({mode, tags}) => {
    if (!tags.length) return true;
    switch (mode) {
      case 'any':
        return tags.some(tag => values.has(tag));
      case 'all':
        return tags.every(tag => values.has(tag));
      case 'none':
        return !tags.some(tag => values.has(tag));
      case 'exactlyOne':
        return [...new Set(tags)].filter(tag => values.has(tag)).length === 1;
    }
  });
}

// MongoDB may describe an array edit as tags.0 or as a truncation.
// Deliver membership changes even when the new values no longer match.
function changed(
  update: UpdateDescription<Basesnippet> | undefined,
  field: FilterField,
): boolean {
  if (!update) return false;
  const affects = (key: string) => key === field || key.startsWith(field + '.');
  return (
    Object.keys(update.updatedFields ?? {}).some(affects) ||
    !!update.removedFields?.some(affects) ||
    !!update.truncatedArrays?.some(item => affects(item.field))
  );
}

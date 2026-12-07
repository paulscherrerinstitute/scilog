import {TokenService} from '@loopback/authentication';
import {TokenServiceBindings} from '@loopback/authentication-jwt';
import {CoreTags} from '@loopback/core';
import {ChangeStream, MongoClient} from 'mongodb';
import WebSocket, {RawData, WebSocketServer} from 'ws';
import type {SciLogDbApplication} from '../application';
import type {MongoDataSource} from '../datasources';
import type {Basesnippet} from '../models';
import {WebsocketChangeDispatcher} from './websocket-changes';
import {
  sendSocketMessage,
  WebsocketContainer,
  WebsocketSession,
} from './websocket-subscriptions';

/**
 * Start the WebSocket server, heartbeat, and MongoDB change stream.
 *
 * Registers application shutdown cleanup before allocating resources. A startup
 * failure releases allocated resources and propagates to the caller.
 *
 * @param app - Application providing the HTTP server, token service, and datasource.
 * @returns Resolves once startup finishes or application shutdown overtakes it.
 */
export async function startWebsocket(app: SciLogDbApplication): Promise<void> {
  const runtime = new WebsocketRuntime(app);
  // Stop upgraded sockets alongside HTTP, before HTTP close waits for them.
  app
    .onStop(() => runtime.stop())
    .tag({
      [CoreTags.LIFE_CYCLE_OBSERVER_GROUP]: 'server',
    });
  await runtime.start();
}

/** Owns the sockets, heartbeat, and database resources for one application. */
class WebsocketRuntime {
  private server?: WebSocketServer;
  private readonly subscriptions: WebsocketContainer = Object.create(null);
  private readonly sessions = new Map<WebSocket, WebsocketSession>();
  private readonly alive = new WeakSet<WebSocket>();
  private heartbeat?: ReturnType<typeof setInterval>;
  private client?: MongoClient;
  private changeStream?: ChangeStream<Basesnippet>;
  private dispatcher?: WebsocketChangeDispatcher;
  private stopped = false;

  constructor(private readonly app: SciLogDbApplication) {}

  async start(): Promise<void> {
    try {
      const jwtService = await this.app.get(TokenServiceBindings.TOKEN_SERVICE);
      if (this.stopped) return;
      this.server = new WebSocketServer({
        server: this.app.restServer.httpServer?.server,
      });
      this.server.on('connection', socket =>
        this.onConnection(socket, jwtService),
      );
      this.heartbeat = setInterval(() => this.sendHeartbeat(), 10_000);
      await this.startChangeStream();
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.dispatcher?.stop();
    clearInterval(this.heartbeat);
    const server = this.server;
    if (server) {
      for (const socket of server.clients) {
        this.sessions.get(socket)?.close();
        socket.terminate();
      }
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
    try {
      await this.changeStream?.close();
    } finally {
      await this.client?.close();
    }
  }

  private onConnection(socket: WebSocket, jwtService: TokenService): void {
    const session = new WebsocketSession(
      socket,
      jwtService,
      this.subscriptions,
    );
    this.sessions.set(socket, session);
    this.alive.add(socket);
    socket.on('message', message => this.onMessage(socket, session, message));
    socket.on('pong', () => {
      this.alive.add(socket);
    });
    socket.on('close', () => {
      session.close();
      this.sessions.delete(socket);
    });
    socket.on('error', (error: Error) =>
      console.error('WebSocket connection failed', error),
    );
  }

  private onMessage(
    socket: WebSocket,
    session: WebsocketSession,
    message: RawData,
  ): void {
    session.handleMessage(message.toString()).catch((error: unknown) => {
      console.error('Live subscription request failed', error);
      sendSocketMessage(socket, {
        type: 'error',
        message: 'Subscription failed',
        code: 'SUBSCRIPTION_FAILED',
      });
      session.close();
      socket.close(1011, 'Subscription failed');
    });
  }

  private sendHeartbeat(): void {
    for (const socket of this.server?.clients ?? []) {
      if (!this.alive.has(socket)) {
        socket.terminate();
        continue;
      }
      this.alive.delete(socket);
      socket.ping(() => sendSocketMessage(socket, {type: 'ping'}));
    }
  }

  private async startChangeStream(): Promise<void> {
    const settings =
      this.app.getSync<MongoDataSource>('datasources.mongo').settings;
    const url: unknown = settings.url;
    const database: unknown = settings.database;
    if (
      typeof url !== 'string' ||
      (database !== undefined && typeof database !== 'string')
    ) {
      throw new Error('MongoDB URL and optional database must be strings');
    }
    this.client = await MongoClient.connect(url);
    if (this.stopped) {
      await this.client.close();
      return;
    }
    const collection = this.client
      .db(database)
      .collection<Basesnippet>('Basesnippet');
    const dispatcher = new WebsocketChangeDispatcher(
      collection,
      this.subscriptions,
    );
    this.dispatcher = dispatcher;
    this.changeStream = collection.watch();
    // EventEmitter does not await listeners, so observe delivery failures here.
    this.changeStream.on('change', change => {
      dispatcher
        .deliver(change)
        .catch(error => console.error('Failed to deliver live update', error));
    });
    this.changeStream.on('error', error =>
      console.error('MongoDB change stream failed', error),
    );
  }
}

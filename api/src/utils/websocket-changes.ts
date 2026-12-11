import {changeEventSchema, ChangeEvent} from './websocket-protocol';
import {ChangeStreamDocument, Collection, ObjectId} from 'mongodb';
import type {Basesnippet} from '../models';
import {
  matchesFilterSettings,
  sendSocketMessage,
  WebsocketContainer,
} from './websocket-subscriptions';

/** Resolve changed snippets to their logbook and deliver authorized updates. */
export class WebsocketChangeDispatcher {
  private stopped = false;

  constructor(
    private readonly collection: Collection<Basesnippet>,
    private readonly subscriptions: WebsocketContainer,
  ) {}

  /** Prevent further delivery, including changes awaiting database lookups. */
  stop(): void {
    this.stopped = true;
  }

  /**
   * Deliver an insert, update, or replacement to matching logbook subscribers.
   *
   * Uses the current document's read ACL, with the same admin bypass as REST,
   * for authorization and normalizes ACL fields on the event's fullDocument
   * before sending. Other event types,
   * missing documents, and cyclic parent chains produce no notifications.
   * Registrations must exist when delivery starts and still be active after
   * lookups finish; new or replaced subscriptions do not receive older changes.
   * Replacements bypass content filters so clients can remove items that no
   * longer match after fields are replaced.
   *
   * @param change - MongoDB event to resolve and deliver.
   * @returns Resolves after delivery; database lookup failures propagate.
   */
  async deliver(change: ChangeStreamDocument<Basesnippet>): Promise<void> {
    if (
      this.stopped ||
      (change.operationType !== 'insert' &&
        change.operationType !== 'update' &&
        change.operationType !== 'replace') ||
      !change.documentKey?._id
    )
      return;
    const eligibleSubscribers = new Set(
      Object.values(this.subscriptions).flat(),
    );
    const id = await this.findLogbook(change.documentKey._id);
    if (!id || this.stopped) return;
    const document = await this.collection.findOne({
      _id: new ObjectId(change.documentKey._id),
    });
    if (!document || this.stopped) return;
    if (change.fullDocument) {
      change.fullDocument.ownerGroup = change.fullDocument.readACL?.[0] ?? '';
      change.fullDocument.accessGroups = change.fullDocument.readACL ?? [];
    }
    const update =
      change.operationType === 'update' ? change.updateDescription : undefined;
    let event: ChangeEvent | undefined;
    for (const subscriber of this.subscriptions[String(id)] ?? []) {
      if (!eligibleSubscribers.has(subscriber)) continue;
      if (!subscriber.session.isAuthenticated()) continue;
      if (
        !subscriber.user.roles.includes('admin') &&
        !document.readACL?.some(role => subscriber.user.roles.includes(role))
      )
        continue;
      if (
        change.operationType !== 'replace' &&
        !matchesFilterSettings(document, subscriber.config, update)
      )
        continue;
      event ??= changeEventSchema.parse(JSON.parse(JSON.stringify(change)));
      sendSocketMessage(subscriber.ws, {
        subscriptionId: subscriber.subscriptionId,
        type: 'notification',
        event,
      });
    }
  }

  /** Walk parent links to a logbook; return null for missing or cyclic ancestry. */
  private async findLogbook(
    id: string | ObjectId,
    visited = new Set<string>(),
  ): Promise<ObjectId | null> {
    const key = String(id);
    if (visited.has(key)) return null;
    visited.add(key);
    const document = await this.collection.findOne({_id: new ObjectId(id)});
    if (document?.snippetType === 'logbook') return document._id;
    return document?.parentId
      ? this.findLogbook(document.parentId, visited)
      : null;
  }
}

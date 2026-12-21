import { inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthSessionService } from '@shared/auth-services/auth-session.service';
import { EditMarker, latestEdit } from '@model/edits';
import { firstValueFrom, Subscription, timeout } from 'rxjs';
import { ChangeStreamNotification } from './changestreamnotification.model';
import { LogbookItemDataService, LogbookDataService } from '@shared/remote-data.service';
import { UserPreferencesService } from '@shared/user-preferences.service';
type EditorReference = ChangeStreamNotification & {
  canPatch?: () => boolean;
  lockExpiresAt?: number;
};
type LockWrite = { pending: Promise<void | EditMarker>; expiresAt: number };
type Handler = (message: ChangeStreamNotification) => Promise<void | EditMarker> | void;

/** A successful read no longer shows the heartbeat that this editor posted. */
export class EditLockLostError extends Error {}

@Injectable({
  providedIn: 'root',
})
export class AddContentService {
  private readonly books = inject(LogbookDataService);
  private readonly session = inject(AuthSessionService);
  private locks = new Map<string, LockWrite>();
  private readonly handlers = new Map<string, Handler>();
  private readonly savedHandlers = new Map<string, (message: ChangeStreamNotification) => void>();
  constructor(
    private logbookItemDataService: LogbookItemDataService,
    private userPreferences: UserPreferencesService,
  ) {
    this.session.changes.pipe(takeUntilDestroyed()).subscribe(() => (this.locks = new Map()));
  }

  /** Let a departing document release immediately, even if a heartbeat has not replied. */
  detachPendingHeartbeat(entryId: string): void {
    const current = this.locks.get(entryId);
    if (current && Date.now() < current.expiresAt) this.locks.delete(entryId);
  }

  /** Check the revision before and after renewal. The second read must find our own live marker. */
  async canResumeEdit(
    source: ChangeStreamNotification,
    renewal?: Partial<EditMarker>,
  ): Promise<boolean> {
    const token = this.session.token;
    const current = await firstValueFrom(
      this.logbookItemDataService.getBasesnippet$(source.id).pipe(timeout(30_000)),
    );
    if (
      token !== this.session.token ||
      !source.updatedAt ||
      current.id !== source.id ||
      current.deleted ||
      current.updatedAt !== source.updatedAt
    )
      return false;
    const lock = latestEdit(current.subsnippets?.filter((child) => !child.deleted));
    if (renewal) {
      if (
        !renewal.markerId ||
        lock?.id !== renewal.markerId ||
        lock.toDelete ||
        !(Date.parse(lock.createdAt) + 300_000 > Date.now())
      )
        throw new EditLockLostError('Cannot confirm edit lock ownership');
      return true;
    }
    // A delayed renewal may still be visible. Allow another retry after it expires.
    if (lock && !lock.toDelete && !(Date.parse(lock.createdAt) + 300_000 <= Date.now()))
      throw new Error('Entry still locked');
    return true;
  }

  /** Submit an editor command using its original entry permissions. */
  async submitContent(
    message: ChangeStreamNotification,
    reference: EditorReference,
  ): Promise<void | EditMarker> {
    if (message.snippetType === 'edit') {
      const locks = this.locks;
      const token = this.session.token;
      const now = Date.now();
      const current = locks.get(message.id);
      const previous =
        current && (message.toDelete || current.expiresAt > now) ? current : undefined;
      // A queued release belongs to the original heartbeat, not a fresh five-minute lease.
      const expiresAt = reference.lockExpiresAt ?? previous?.expiresAt ?? now + 300_000;
      const send = async (): Promise<void | EditMarker> => {
        if (locks !== this.locks || token !== this.session.token) return;
        if (Date.now() >= expiresAt) {
          if (message.toDelete) return;
          throw new Error('The edit lock has expired');
        }
        return this.logbookItemDataService.uploadParagraph({
          ownerGroup: reference.ownerGroup,
          accessGroups: reference.accessGroups,
          snippetType: message.snippetType,
          parentId: message.id,
          toDelete: message.toDelete,
          linkType: message.linkType,
        });
      };
      // A slow heartbeat must finish before the corresponding release.
      const sendQueued = (): Promise<void | EditMarker> | void => {
        if (locks.get(message.id)?.pending === pending) return send();
      };
      const pending = previous ? previous.pending.then(sendQueued, sendQueued) : send();
      locks.set(message.id, { pending, expiresAt });
      return pending.finally(() => {
        if (locks.get(message.id)?.pending === pending) locks.delete(message.id);
      });
    }

    if (message.id) {
      const payload: ChangeStreamNotification = {
        isPrivate: reference.isPrivate,
        tags: message.tags,
        snippetType: 'paragraph',
        textcontent: message.textcontent,
        id_session: localStorage.getItem('id_session'),
        files: message.files,
      };
      if (message.isMessage) {
        payload.isMessage = true;
      }
      return this.logbookItemDataService.uploadParagraph(payload, message.id, reference.canPatch);
    }

    if (
      reference.snippetType === 'logbook' &&
      message.parentId &&
      message.parentId !== reference.id
    ) {
      const token = this.session.token;
      reference = await firstValueFrom(
        this.books.getLogbookInfo$(message.parentId).pipe(timeout(30_000)),
      );
      if (token !== this.session.token || reference.id !== message.parentId || reference.deleted) {
        throw new Error('Invalid entry destination');
      }
    }

    const payload: ChangeStreamNotification = {
      ownerGroup: reference.ownerGroup,
      accessGroups: reference.accessGroups,
      isPrivate: reference.isPrivate,
      tags: message.tags,
      snippetType: 'paragraph',
      linkType: message.linkType,
      textcontent: message.textcontent,
      files: message.files,
      subsnippets: message.subsnippets,
    };
    if (message.parentId) {
      payload.parentId = message.parentId;
    }
    if (message.isMessage) {
      payload.isMessage = true;
      payload.ownerGroup = this.userPreferences.userInfo.username;
    }
    return this.logbookItemDataService.uploadParagraph(payload);
  }
  /** Resolve after the owning widget saves. A closed widget cannot accept a submission. */
  async changeMessage(
    message: ChangeStreamNotification,
    originId: string,
    reference?: EditorReference,
  ): Promise<boolean | EditMarker> {
    if (!originId) console.warn('Cannot publish editor content without an originating widget ID.');
    const handler = this.handlers.get(originId);
    if (!handler) return false;
    const result = reference
      ? await this.submitContent(message, reference)
      : await handler(message);
    if (this.handlers.get(originId) === handler) this.savedHandlers.get(originId)?.(message);
    return result ? result : true;
  }

  /** Route commands to the live widget without replaying old messages. */
  handleMessages(
    originId: string,
    handler: Handler,
    saved?: (message: ChangeStreamNotification) => void,
  ): Subscription {
    this.handlers.set(originId, handler);
    if (saved) this.savedHandlers.set(originId, saved);
    else this.savedHandlers.delete(originId);
    return new Subscription(() => {
      if (this.handlers.get(originId) !== handler) return;
      this.handlers.delete(originId);
      this.savedHandlers.delete(originId);
    });
  }
}

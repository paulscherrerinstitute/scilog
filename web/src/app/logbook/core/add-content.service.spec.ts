import { AuthSessionService } from '@shared/auth-services/auth-session.service';
import { deferred } from 'src/testing/deferred';
import { Subject, of, TimeoutError } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { AddContentService, EditLockLostError } from './add-content.service';
import { LogbookItemDataService, LogbookDataService } from '@shared/remote-data.service';
import { UserPreferencesService } from '@shared/user-preferences.service';

describe('AddContentService', () => {
  let service: AddContentService;
  let auth: { token: string; changes: Subject<void> };

  beforeEach(() => {
    auth = { token: 'A', changes: new Subject<void>() };
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthSessionService, useValue: auth },
        { provide: LogbookDataService, useValue: { getLogbookInfo$: vi.fn() } },
        {
          provide: LogbookItemDataService,
          useValue: {
            getBasesnippet$: vi.fn(),
            uploadParagraph: vi.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: UserPreferencesService,
          useValue: {
            userInfo: { username: 'test-user' },
          },
        },
      ],
    });

    service = TestBed.inject(AddContentService);
  });

  it('uses the destination book permissions for a cross-book submission', async () => {
    const lookup = vi.mocked(TestBed.inject(LogbookDataService).getLogbookInfo$);
    const upload = vi.mocked(TestBed.inject(LogbookItemDataService).uploadParagraph);
    lookup.mockReturnValue(
      of({
        id: 'target',
        ownerGroup: 'target-owner',
        accessGroups: ['target-readers'],
        isPrivate: true,
      }),
    );
    await service.submitContent(
      { parentId: 'target', textcontent: 'entry' },
      { snippetType: 'logbook', id: 'current', ownerGroup: 'current-owner' },
    );
    expect(lookup).toHaveBeenCalledExactlyOnceWith('target');
    expect(upload).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        parentId: 'target',
        ownerGroup: 'target-owner',
        accessGroups: ['target-readers'],
        isPrivate: true,
      }),
    );
  });

  it('cancels a stalled destination lookup before upload and allows a fresh submission', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const stalled = new Subject<never>();
      vi.mocked(TestBed.inject(LogbookDataService).getLogbookInfo$)
        .mockReturnValueOnce(stalled)
        .mockReturnValueOnce(of({ id: 'target', ownerGroup: 'target-owner' }));
      const upload = vi.mocked(TestBed.inject(LogbookItemDataService).uploadParagraph);
      const submit = () =>
        service.submitContent(
          { parentId: 'target', textcontent: 'draft' },
          { snippetType: 'logbook', id: 'current' },
        );
      const failure = expect(submit()).rejects.toBeInstanceOf(TimeoutError);
      vi.advanceTimersByTime(30_000);
      await failure;
      expect(stalled.observed).toBe(false);
      expect(upload).not.toHaveBeenCalled();
      await submit();
      expect(upload).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ parentId: 'target', ownerGroup: 'target-owner' }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels a stalled revision read and permits a fresh check', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const source = { id: 'entry', updatedAt: 'original' };
      const stalled = new Subject<never>();
      vi.mocked(TestBed.inject(LogbookItemDataService).getBasesnippet$)
        .mockReturnValueOnce(stalled)
        .mockReturnValueOnce(of(source));
      const failure = expect(
        service.canResumeEdit(source, { markerId: 'mine' }),
      ).rejects.toBeInstanceOf(TimeoutError);
      vi.advanceTimersByTime(30_000);
      await failure;
      expect(stalled.observed).toBe(false);
      expect(await service.canResumeEdit(source)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('checks current revision and active locks when a retry outlives the lock', async () => {
    const read = vi.mocked(TestBed.inject(LogbookItemDataService).getBasesnippet$);
    const source = { id: 'entry', updatedAt: 'initial' };
    read
      .mockReturnValueOnce(of({ ...source, updatedAt: 'changed' }))
      .mockReturnValueOnce(
        of({
          ...source,
          subsnippets: [{ snippetType: 'edit', createdAt: new Date().toISOString() }],
        }),
      )
      .mockReturnValueOnce(of(source));
    expect(await service.canResumeEdit(source)).toBe(false);
    await expect(service.canResumeEdit(source)).rejects.toThrow('Entry still locked');
    expect(await service.canResumeEdit(source)).toBe(true);
    expect(read.mock.calls).toEqual([['entry'], ['entry'], ['entry']]);
  });

  it.each([true, false])(
    'checks the POST marker through a widget (reference %s)',
    async (direct) => {
      const items = TestBed.inject(LogbookItemDataService);
      const source = { id: 'entry', updatedAt: 'initial' };
      const mine = { snippetType: 'edit', id: 'mine', createdAt: new Date().toISOString() };
      const other = { ...mine, id: 'other' };
      vi.mocked(items.uploadParagraph).mockResolvedValue({ markerId: mine.id });
      const owner = service.handleMessages('widget', (message) =>
        service.submitContent(message, {}),
      );
      const result = await service.changeMessage(
        { id: source.id, snippetType: 'edit' },
        'widget',
        direct ? {} : undefined,
      );
      owner.unsubscribe();
      if (typeof result !== 'object') throw new Error('Expected marker');
      expect(result.markerId).toBe(mine.id);

      const read = vi.mocked(items.getBasesnippet$);
      for (const subsnippets of [
        [other, mine],
        [{ ...mine, toDelete: true }],
        [{ ...mine, createdAt: new Date(Date.now() - 300_000).toISOString() }],
        [{ ...mine, createdAt: 'invalid' }],
        [],
      ]) {
        read.mockReturnValueOnce(of({ ...source, subsnippets }));
        await expect(service.canResumeEdit(source, result)).rejects.toBeInstanceOf(
          EditLockLostError,
        );
      }
      read.mockReturnValueOnce(of({ ...source, subsnippets: [mine, { ...other, deleted: true }] }));
      expect(await service.canResumeEdit(source, result)).toBe(true);
    },
  );

  it('allows retry when the same unreleased heartbeat expires', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const source = { id: 'entry', updatedAt: 'initial' };
      const marker = { snippetType: 'edit', createdAt: new Date().toISOString() };
      vi.mocked(TestBed.inject(LogbookItemDataService).getBasesnippet$).mockReturnValue(
        of({ ...source, subsnippets: [marker] }),
      );
      vi.advanceTimersByTime(299999);
      await expect(service.canResumeEdit(source)).rejects.toThrow('Entry still locked');
      vi.advanceTimersByTime(1);
      expect(await service.canResumeEdit(source)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('honors a release only if it follows the latest heartbeat', async () => {
    const read = vi.mocked(TestBed.inject(LogbookItemDataService).getBasesnippet$);
    const source = { id: 'entry', updatedAt: 'initial' };
    const marker = {
      snippetType: 'edit',
      createdAt: new Date(Date.now() - 1000).toISOString(),
      toDelete: true,
    };
    const before = { snippetType: 'edit', createdAt: new Date(Date.now() - 2000).toISOString() };
    const after = { snippetType: 'edit', createdAt: new Date().toISOString() };
    read
      .mockReturnValueOnce(of({ ...source, subsnippets: [marker, before] }))
      .mockReturnValueOnce(of({ ...source, subsnippets: [marker, after] }));
    expect(await service.canResumeEdit(source)).toBe(true);
    await expect(service.canResumeEdit(source)).rejects.toThrow('Entry still locked');
  });

  it.each([false, true])(
    'posts a paragraph with its original permissions (message %s)',
    async (isMessage) => {
      const upload = vi.mocked(TestBed.inject(LogbookItemDataService).uploadParagraph);
      await service.submitContent(
        {
          ownerGroup: 'ignored',
          parentId: 'book',
          textcontent: '<p>new</p>',
          tags: ['shift'],
          files: [{ fileId: 'photo' }],
          linkType: 'paragraph',
          subsnippets: [{ linkType: 'quote' }],
          isMessage,
        },
        { ownerGroup: 'source', accessGroups: ['readers'], isPrivate: true },
      );
      expect(upload).toHaveBeenCalledExactlyOnceWith({
        ownerGroup: isMessage ? 'test-user' : 'source',
        accessGroups: ['readers'],
        isPrivate: true,
        parentId: 'book',
        snippetType: 'paragraph',
        textcontent: '<p>new</p>',
        tags: ['shift'],
        files: [{ fileId: 'photo' }],
        linkType: 'paragraph',
        subsnippets: [{ linkType: 'quote' }],
        ...(isMessage ? { isMessage: true } : {}),
      });
    },
  );

  it('patches only editable paragraph fields and the current session ID', async () => {
    const upload = vi.mocked(TestBed.inject(LogbookItemDataService).uploadParagraph);
    const canPatch = () => true;
    const storage = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (
      this: Storage,
      key: string,
    ): string | null {
      return this === localStorage && key === 'id_session' ? 'session' : null;
    });
    try {
      await service.submitContent(
        {
          id: 'entry',
          parentId: 'book',
          textcontent: '<p>edited</p>',
          tags: ['updated'],
          files: [{ fileId: 'plot' }],
          isMessage: true,
        },
        { ownerGroup: 'source', accessGroups: ['readers'], isPrivate: true, canPatch },
      );
      expect(upload).toHaveBeenCalledExactlyOnceWith(
        {
          isPrivate: true,
          snippetType: 'paragraph',
          textcontent: '<p>edited</p>',
          tags: ['updated'],
          files: [{ fileId: 'plot' }],
          isMessage: true,
          id_session: 'session',
        },
        'entry',
        canPatch,
      );
    } finally {
      storage.mockRestore();
    }
  });

  it('retains entry permissions and finishes a heartbeat before releasing after navigation', async () => {
    const upload = vi.mocked(TestBed.inject(LogbookItemDataService).uploadParagraph);
    let finish!: () => void;
    upload.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
    const owner = service.handleMessages('widget', vi.fn());
    const reference = { ownerGroup: 'source', accessGroups: ['source-read'], isPrivate: true };
    const lock = { id: 'entry', snippetType: 'edit' };
    const first = service.changeMessage(lock, 'widget', reference);
    const stale = service.changeMessage(lock, 'widget', reference);
    const release = service.changeMessage({ ...lock, toDelete: true }, 'widget', reference);
    owner.unsubscribe();
    await Promise.resolve();
    expect(upload).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        parentId: 'entry',
        ownerGroup: 'source',
        accessGroups: ['source-read'],
        snippetType: 'edit',
        toDelete: undefined,
      }),
    );
    finish();
    await Promise.all([first, stale, release]);
    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload).toHaveBeenLastCalledWith(
      expect.objectContaining({
        parentId: 'entry',
        ownerGroup: 'source',
        accessGroups: ['source-read'],
        toDelete: true,
      }),
    );
    expect(await service.changeMessage(lock, 'widget', reference)).toBe(false);
  });

  it.each(['acquisition', 'renewal', 'pagehide'])(
    'drops a late release at the original lock deadline during %s',
    async (phase) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        const upload = vi.mocked(TestBed.inject(LogbookItemDataService).uploadParagraph);
        const pending = deferred<void>();
        upload.mockReturnValueOnce(pending.promise);
        const lock = { id: 'entry', snippetType: 'edit' };
        const remaining = phase === 'renewal' ? 60_000 : 300_000;
        const reference = phase === 'renewal' ? { lockExpiresAt: Date.now() + remaining } : {};
        const first = service.submitContent(lock, reference);
        vi.advanceTimersByTime(remaining - 1);
        if (phase === 'pagehide') {
          vi.advanceTimersByTime(1);
          service.detachPendingHeartbeat(lock.id);
        }
        const release = service.submitContent({ ...lock, toDelete: true }, {});
        vi.advanceTimersByTime(1);
        pending.resolve();
        await Promise.all([first, release]);
        expect(upload).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ parentId: lock.id, toDelete: undefined }),
        );
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('a new lock can start when the previous heartbeat is still pending past expiry', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const upload = vi.mocked(TestBed.inject(LogbookItemDataService).uploadParagraph);
      const pending = deferred<void>();
      upload.mockReturnValueOnce(pending.promise);
      const lock = { id: 'entry', snippetType: 'edit' };
      const first = service.submitContent(lock, {});
      const release = service.submitContent({ ...lock, toDelete: true }, {});
      vi.advanceTimersByTime(300_000);
      const next = service.submitContent(lock, { ownerGroup: 'next' });
      expect(upload).toHaveBeenNthCalledWith(2, expect.objectContaining({ ownerGroup: 'next' }));
      pending.resolve();
      await Promise.all([first, release, next]);
      expect(upload).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('starts release on pagehide before a pending heartbeat settles and skips stale renewals', async () => {
    const upload = vi.mocked(TestBed.inject(LogbookItemDataService).uploadParagraph);
    const pending = deferred<void>();
    upload.mockReturnValueOnce(pending.promise);
    const lock = { id: 'entry', snippetType: 'edit' };
    const first = service.submitContent(lock, {});
    const queued = service.submitContent(lock, {});
    service.detachPendingHeartbeat(lock.id);
    const release = service.submitContent({ ...lock, toDelete: true }, {});
    expect(upload).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ parentId: 'entry', snippetType: 'edit', toDelete: true }),
    );
    pending.resolve();
    await Promise.all([first, queued, release]);
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it('drops old lock commands without blocking a replacement session', async () => {
    const upload = vi.mocked(TestBed.inject(LogbookItemDataService).uploadParagraph);
    const pending = deferred();
    upload.mockReturnValueOnce(pending.promise);
    const lock = { id: 'entry', snippetType: 'edit' };
    const first = service.submitContent(lock, {});
    const release = service.submitContent({ ...lock, toDelete: true }, {});
    auth.token = 'B';
    auth.changes.next();
    const next = service.submitContent(lock, { ownerGroup: 'B' });
    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload).toHaveBeenLastCalledWith(expect.objectContaining({ ownerGroup: 'B' }));
    pending.resolve();
    await Promise.all([first, release, next]);
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it('does not send a queued release after storage changes before the session event', async () => {
    const upload = vi.mocked(TestBed.inject(LogbookItemDataService).uploadParagraph);
    const lock = { id: 'entry', snippetType: 'edit' };
    const first = service.submitContent(lock, {});
    const release = service.submitContent({ ...lock, toDelete: true }, {});
    auth.token = 'B';
    await Promise.all([first, release]);
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('propagates a failed upload and reports an absent owner', async () => {
    const failed = new Error('offline');
    const sub = service.handleMessages('origin', () => Promise.reject(failed));
    await expect(service.changeMessage({}, 'origin')).rejects.toBe(failed);
    sub.unsubscribe();
    expect(await service.changeMessage({}, 'origin')).toBe(false);
  });
  it('tells the owning widget about a save only once it succeeded', async () => {
    const saved = vi.fn();
    const failed = new Error('offline');
    const handler = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(failed);
    const sub = service.handleMessages('origin', handler, saved);

    await service.changeMessage({ textcontent: 'first' }, 'origin');
    await expect(service.changeMessage({ textcontent: 'second' }, 'origin')).rejects.toBe(failed);

    expect(saved).toHaveBeenCalledExactlyOnceWith({ textcontent: 'first' });
    sub.unsubscribe();
    expect(await service.changeMessage({}, 'origin')).toBe(false);
    expect(saved).toHaveBeenCalledOnce();
  });

  it('does not tell a widget that took over while the save was on its way', async () => {
    const saved = vi.fn();
    let finish: () => void;
    const sent = new Promise<void>((resolve) => (finish = resolve));
    service.handleMessages('origin', () => sent);

    const pending = service.changeMessage({ textcontent: 'late' }, 'origin');
    service.handleMessages('origin', vi.fn(), saved);
    finish();
    await pending;

    expect(saved).not.toHaveBeenCalled();
  });

  it('should deliver a message only to the matching widget', () => {
    const firstHandler = vi.fn();
    const secondHandler = vi.fn();
    const firstSubscription = service.handleMessages('widget-1', firstHandler);
    const secondSubscription = service.handleMessages('widget-2', secondHandler);
    const message = { textcontent: 'comment' };

    service.changeMessage(message, 'widget-2');

    expect(firstHandler).not.toHaveBeenCalled();
    expect(secondHandler).toHaveBeenCalledTimes(1);
    expect(secondHandler).toHaveBeenCalledWith(message);

    firstSubscription.unsubscribe();
    secondSubscription.unsubscribe();
  });

  it('should not replay a message to later subscribers', () => {
    const message = { textcontent: 'comment' };
    const lateHandler = vi.fn();

    service.changeMessage(message, 'widget-1');
    const subscription = service.handleMessages('widget-1', lateHandler);

    expect(lateHandler).not.toHaveBeenCalled();
    subscription.unsubscribe();
  });

  it('should not route a message with an empty origin ID', () => {
    const handler = vi.fn();
    const subscription = service.handleMessages('widget-1', handler);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      service.changeMessage({ textcontent: 'comment' }, '');

      expect(handler).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      subscription.unsubscribe();
      warnSpy.mockRestore();
    }
  });

  it('should not route a message with an unknown origin ID', () => {
    const handler = vi.fn();
    const subscription = service.handleMessages('widget-1', handler);

    service.changeMessage({ textcontent: 'comment' }, 'unknown-widget');

    expect(handler).not.toHaveBeenCalled();
    subscription.unsubscribe();
  });

  it('should stop routing after a widget unsubscribes', () => {
    const handler = vi.fn();
    const subscription = service.handleMessages('widget-1', handler);
    subscription.unsubscribe();

    service.changeMessage({ textcontent: 'comment' }, 'widget-1');

    expect(handler).not.toHaveBeenCalled();
  });
});

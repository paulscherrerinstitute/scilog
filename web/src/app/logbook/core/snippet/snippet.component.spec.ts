import { Clock } from 'src/app/core/format/when.pipe';
import { AvatarService } from 'src/app/core/avatar/avatar.service';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  MatDialogModule,
  MAT_DIALOG_DATA,
  MatDialogRef,
  MatDialogConfig,
} from '@angular/material/dialog';
import { MatMenuModule, MatMenuTrigger } from '@angular/material/menu';
import { SnippetComponent } from './snippet.component';
import { SnippetContentComponent } from './snippet-content/snippet-content.component';
import { Paragraphs, LinkType } from '@model/paragraphs';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { of, Subject } from 'rxjs';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { AppConfigService } from 'src/app/app-config.service';
import { By } from '@angular/platform-browser';
import { ChangeStreamService } from '../change-stream.service';
import { LogbookFeed } from '../logbook-feed';
import { LogbookScrollService } from '../logbook-scroll.service';
import { AddContentComponent } from '../add-content/add-content.component';
import { DashboardState, SearchRequest } from 'src/app/core/dashboard-state';
import { FeedTagFilter } from '../feed-tag-filter';

describe('SnippetComponent', () => {
  let component: SnippetComponent;
  let fixture: ComponentFixture<SnippetComponent>;
  const logbookItemDataServiceSpy = {
    getBasesnippet$: vi.fn().mockReturnValue(of({ parentId: 'comment-logbook' })),
  };
  const userPreferencesServiceSpy = { userInfo: { roles: ['editor'] } };

  const snippetMock: Paragraphs = {
    id: '6058c1dbd9574d6f51e4b650',
    ownerGroup: 'p17642',
    accessGroups: ['slscsaxs'],
    snippetType: 'paragraph',
    isPrivate: false,
    defaultOrder: 1616429531087000,
    createdAt: '2021-03-22T16:12:11.087Z',
    createdBy: 'wakonig_k@psi.ch',
    updatedAt: '2021-03-22T16:12:11.087Z',
    updatedBy: 'wakonig_k@psi.ch',
    parentId: '602d438ddaa91a637da2181a',
    tags: [],
    versionable: true,
    deleted: false,
    textcontent: '<p>test</p>',
  };
  const bufferedRows = vi.fn();
  const returnEmpty = () => ({});
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MatDialogModule, MatMenuModule, BrowserAnimationsModule, SnippetComponent],
      providers: [
        DashboardState,
        LogbookFeed,
        { provide: ChangeStreamService, useValue: {} },
        { provide: LogbookScrollService, useValue: { bufferedRows } },
        {
          provide: AvatarService,
          useValue: { urlFor: () => of(null) },
        },
        { provide: MAT_DIALOG_DATA, useValue: {} },
        { provide: MatDialogRef, useValue: {} },
        { provide: LogbookItemDataService, useValue: logbookItemDataServiceSpy },
        { provide: UserPreferencesService, useValue: userPreferencesServiceSpy },
        {
          provide: AppConfigService,
          useValue: { getConfig: returnEmpty, getScicatSettings: returnEmpty },
        },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(SnippetComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('entry', snippetMock);
    component.originId = 'widget-1';
    fixture.detectChanges();
  });

  it('updates both parent and comment dates across midnight', async () => {
    const clock = TestBed.inject(Clock);
    const createdAt = new Date(2026, 1, 1, 23, 59);
    clock.now.set(createdAt);
    const entry = { ...snippetMock, createdAt: createdAt.toISOString() };
    fixture.componentRef.setInput('entry', {
      ...entry,
      subsnippets: [{ ...entry, id: 'child', linkType: 'comment' }],
    });
    fixture.detectChanges();
    const labels = (): string[] =>
      Array.from(
        fixture.nativeElement.querySelectorAll('.entry__time'),
        (node: Element) => node.textContent,
      );
    expect(labels()).toEqual([expect.stringContaining('Today'), expect.stringContaining('Today')]);
    clock.now.set(new Date(2026, 1, 2));
    await fixture.whenStable();
    expect(labels()).toEqual([
      expect.stringContaining('Yesterday'),
      expect.stringContaining('Yesterday'),
    ]);
  });

  it('hides tags and actions on a pin and its replies', () => {
    const entry = { ...snippetMock, tags: ['tag'] };
    fixture.componentRef.setInput('entry', {
      ...entry,
      subsnippets: [{ ...entry, id: 'child', linkType: 'comment' }],
    });
    fixture.componentRef.setInput('showEditButtonsMenu', false);
    fixture.componentRef.setInput('config', { view: { hideMetadata: true } });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.entry')).toHaveLength(2);
    expect(fixture.nativeElement.querySelector('.entry__more')).toBeNull();
    expect(fixture.nativeElement.querySelector('.entry__tags')).toBeNull();
    fixture.componentRef.setInput('config', { view: { hideMetadata: false } });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.entry__tags')).toHaveLength(2);
  });

  it('keeps entry actions in the read-only timeline menu', () => {
    fixture.componentRef.setInput('config', { general: { readonly: true }, view: {} });
    fixture.detectChanges();
    fixture.nativeElement.querySelector('.entry__more').click();
    fixture.detectChanges();
    const actions = document.querySelectorAll('button[mat-menu-item]');
    expect(Array.from(actions, (action) => action.querySelector('span').textContent)).toEqual([
      'Info',
      'Edit',
      'Name on the dashboard',
      'Add comment',
      'Reply',
      'Delete',
    ]);
  });

  it('refreshes a comment with a stable ID and preserves its siblings', () => {
    const comment = {
      ...snippetMock,
      id: 'comment1',
      linkType: LinkType.COMMENT,
      textcontent: '<p>first-text</p>',
    };
    const sibling = { ...comment, id: 'comment2', textcontent: '<p>other-text</p>' };
    const render = (child: typeof comment): void => {
      fixture.componentRef.setInput('entry', { ...snippetMock, subsnippets: [child, sibling] });
      fixture.detectChanges();
    };
    render(comment);
    expect(fixture.nativeElement.textContent).toContain('first-text');
    render({
      ...comment,
      textcontent: '<p>second-text</p>',
      updatedAt: '2026-12-11T00:00:00.000Z',
    });
    expect(fixture.nativeElement.textContent).toContain('second-text');
    expect(fixture.nativeElement.textContent).not.toContain('first-text');
    expect(fixture.nativeElement.textContent).toContain('other-text');
  });
  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it.each([LinkType.COMMENT, LinkType.PARAGRAPH])(
    'quotes a %s in its logbook',
    async (linkType) => {
      const open = vi.spyOn(component.dialog, 'open').mockReturnValue(undefined);
      const parentId = linkType === LinkType.COMMENT ? 'comment-parent' : snippetMock.parentId;
      const source = { ...snippetMock, linkType, parentId, tags: ['source-tag'] };
      fixture.componentRef.setInput('entry', source);

      await component.addCitation();

      if (linkType === LinkType.COMMENT)
        expect(logbookItemDataServiceSpy.getBasesnippet$).toHaveBeenCalledWith(parentId);
      else expect(logbookItemDataServiceSpy.getBasesnippet$).not.toHaveBeenCalled();
      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith(AddContentComponent, {
        autoFocus: true,
        disableClose: true,
        closeOnNavigation: false,
        data: {
          snippet: {
            parentId: linkType === LinkType.COMMENT ? 'comment-logbook' : snippetMock.parentId,
            linkType: LinkType.QUOTE,
            subsnippets: [source],
          },
          defaultTags: ['source-tag'],
          config: { general: {}, filter: {}, view: {} },
          originId: 'widget-1',
          referenceEntry: { ownerGroup: 'p17642', accessGroups: ['slscsaxs'], isPrivate: false },
        },
      });
    },
  );

  it.each(['replacement', 'deletion', 'new visit'])(
    'checks the pending reply target after a row remount (%s)',
    async (change) => {
      const open = vi.spyOn(component.dialog, 'open').mockReturnValue(undefined);
      const comment = { ...snippetMock, linkType: LinkType.COMMENT };
      const updated = { ...comment, tags: ['updated'] };
      bufferedRows.mockResolvedValue([
        { id: comment.parentId, subsnippets: change === 'deletion' ? [] : [updated] },
      ]);
      fixture.componentRef.setInput('entry', comment);
      const lookup = component.addCitation();
      fixture.destroy();
      if (change === 'new visit') await TestBed.inject(LogbookFeed).initialize(undefined);
      await lookup;
      if (change === 'replacement') {
        expect(open).toHaveBeenCalledTimes(1);
        expect(open.mock.lastCall![1].data).toMatchObject({
          snippet: { parentId: 'comment-logbook', subsnippets: [updated] },
          defaultTags: ['updated'],
        });
      } else {
        expect(open).not.toHaveBeenCalled();
      }
    },
  );

  describe('one reply at a time', () => {
    const comment = { ...snippetMock, id: 'guarded-comment', linkType: LinkType.COMMENT };
    let parent: Subject<{ parentId: string }>;
    let closed: Subject<void>;
    let open: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      parent = new Subject();
      closed = new Subject();
      logbookItemDataServiceSpy.getBasesnippet$.mockImplementation(() => parent);
      open = vi
        .spyOn(component.dialog, 'open')
        .mockImplementation(() => ({ afterClosed: () => closed }) as any);
      fixture.componentRef.setInput('entry', comment);
      fixture.detectChanges();
    });

    afterEach(() => {
      closed.next();
      logbookItemDataServiceSpy.getBasesnippet$.mockReturnValue(
        of({ parentId: 'comment-logbook' }),
      );
    });

    const answer = (): void => {
      parent.next({ parentId: 'comment-logbook' });
      parent.complete();
      parent = new Subject();
    };

    it('opens one editor for two clicks while the parent is read', async () => {
      const first = component.addCitation();
      const second = component.addCitation();
      answer();
      await Promise.all([first, second]);
      expect(open).toHaveBeenCalledTimes(1);
      expect(logbookItemDataServiceSpy.getBasesnippet$).toHaveBeenCalledTimes(1);
    });

    it('also across a remount of the row', async () => {
      bufferedRows.mockResolvedValue([{ id: comment.parentId, subsnippets: [comment] }]);
      const first = component.addCitation();
      fixture.destroy();
      fixture = TestBed.createComponent(SnippetComponent);
      component = fixture.componentInstance;
      fixture.componentRef.setInput('entry', comment);
      fixture.detectChanges();
      const second = component.addCitation();
      answer();
      await Promise.all([first, second]);
      expect(open).toHaveBeenCalledTimes(1);
    });

    it('allows the next reply once the editor is closed', async () => {
      const first = component.addCitation();
      answer();
      await first;
      await component.addCitation();
      expect(open).toHaveBeenCalledTimes(1);
      closed.next();
      const again = component.addCitation();
      answer();
      await again;
      expect(open).toHaveBeenCalledTimes(2);
    });

    it('allows a retry after the parent could not be read', async () => {
      const failed = component.addCitation();
      parent.error(new Error('offline'));
      parent = new Subject();
      await expect(failed).rejects.toThrow('offline');
      const retry = component.addCitation();
      answer();
      await retry;
      expect(open).toHaveBeenCalledTimes(1);
    });
  });

  it('ignores a comment parent lookup after the row changes', async () => {
    const open = vi.spyOn(component.dialog, 'open').mockReturnValue(undefined);
    fixture.componentRef.setInput('entry', {
      ...snippetMock,
      id: 'comment',
      linkType: LinkType.COMMENT,
    });
    const lookup = component.addCitation();
    fixture.componentRef.setInput('entry', snippetMock);
    await lookup;
    expect(open).not.toHaveBeenCalled();
  });

  it('keeps the edit, reply and quote dialogs open on Escape or a click beside them', async () => {
    fixture.componentRef.setInput('entry', { ...snippetMock, linkType: LinkType.PARAGRAPH });
    fixture.detectChanges();
    const open = vi.spyOn(component.dialog, 'open').mockReturnValue(undefined);
    component.editSnippet();
    component.addComment();
    await component.addCitation();
    expect(open).toHaveBeenCalledTimes(3);
    for (const call of open.mock.calls) expect(call[1].disableClose).toBe(true);
  });

  it('passes the originating widget and rendered content to the editor', () => {
    const entry = {
      ...snippetMock,
      textcontent: '<p><a class="fileLink" href="file:hash">notes.txt</a></p>',
      files: [{ fileHash: 'hash', fileId: 'attachment-id' }],
    };
    fixture.componentRef.setInput('entry', entry);
    fixture.detectChanges();
    const open = vi.spyOn(component.dialog, 'open').mockReturnValue(undefined);
    component.editSnippet();
    expect(open).toHaveBeenCalledWith(
      AddContentComponent,
      expect.objectContaining({
        data: expect.objectContaining({
          originId: 'widget-1',
          content: expect.stringContaining(`href="${document.baseURI}download/attachment-id"`),
          snippet: entry,
        }),
      }),
    );
  });

  it('opens a comment for the originating widget and parent', () => {
    fixture.componentRef.setInput('entry', { id: 'parent-id', tags: [] });
    const open = vi.spyOn(component.dialog, 'open').mockReturnValue(undefined);
    component.addComment();
    expect(open).toHaveBeenCalledWith(
      AddContentComponent,
      expect.objectContaining({
        data: expect.objectContaining({
          originId: 'widget-1',
          snippet: { parentId: 'parent-id', linkType: LinkType.COMMENT },
        }),
      }),
    );
  });

  it('should propagate the originating widget to nested snippet editors', () => {
    fixture.componentRef.setInput('entry', {
      ...snippetMock,
      subsnippets: [
        {
          id: 'nested-id',
          snippetType: 'paragraph',
          linkType: LinkType.COMMENT,
        },
      ],
    });
    fixture.detectChanges();

    const nestedSnippet = fixture.debugElement.query(By.directive(SnippetComponent))
      .componentInstance as SnippetComponent;

    const dialogOpenSpy = vi
      .spyOn(component.dialog, 'open')
      .mockReturnValue({ afterClosed: () => of(undefined) } as any);

    nestedSnippet.editSnippet();

    expect(nestedSnippet.originId).toBe('widget-1');

    const dialogConfig = dialogOpenSpy.mock.lastCall![1] as MatDialogConfig<any>;
    expect(dialogConfig.data.originId).toBe('widget-1');
  });

  it('should open editors with source permissions without a widget origin', async () => {
    component.originId = undefined;
    fixture.componentRef.setInput('entry', {
      id: 'source-entry',
      parentId: 'source-logbook',
      linkType: LinkType.PARAGRAPH,
      tags: [],
      ownerGroup: 'source-group',
      accessGroups: ['source-access'],
      isPrivate: false,
    });

    const dialogOpenSpy = vi.spyOn(component.dialog, 'open').mockReturnValue({
      afterClosed: () => of(undefined),
    } as any);

    component.editSnippet();
    component.addComment();
    await component.addCitation();

    expect(dialogOpenSpy).toHaveBeenCalledTimes(3);

    for (const call of dialogOpenSpy.mock.calls) {
      const config = call[1] as MatDialogConfig<any>;

      expect(config.data.originId).toBeUndefined();
      expect(config.data.referenceEntry).toEqual({
        ownerGroup: 'source-group',
        accessGroups: ['source-access'],
        isPrivate: false,
      });
    }
  });

  const editableSnippet = {
    ...snippetMock,
    expiresAt: '2099-01-01',
    updateACL: ['editor'],
    deleteACL: ['editor'],
  };
  const openMenu = (): void => {
    fixture.nativeElement.querySelector('.entry__more').click();
    fixture.detectChanges();
  };
  const disabled = (label: string): boolean => {
    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button[mat-menu-item]'),
    );
    return buttons.find((button) => button.textContent.includes(label))!.disabled;
  };

  it.each([true, false])(
    'keeps the lock until the latest heartbeat expires (remount %s)',
    (remount) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      try {
        const heartbeat = (age: number): void => {
          const createdAt = new Date(Date.now() - age).toISOString();
          fixture.componentRef.setInput('entry', {
            ...editableSnippet,
            subsnippets: [{ snippetType: 'edit', createdAt, updatedBy: 'alice' }],
          });
          fixture.detectChanges();
        };
        heartbeat(299_000);
        vi.advanceTimersByTime(500);
        if (remount) {
          fixture.destroy();
          fixture = TestBed.createComponent(SnippetComponent);
        }
        heartbeat(298_000);
        openMenu();
        vi.advanceTimersByTime(1999);
        fixture.detectChanges();
        expect(fixture.nativeElement.textContent).toContain('alice is editing');
        expect(disabled('Edit')).toBe(true);
        expect(disabled('Delete')).toBe(true);
        vi.advanceTimersByTime(1);
        fixture.detectChanges();
        expect(fixture.nativeElement.textContent).not.toContain('is editing');
        expect(disabled('Edit')).toBe(false);
        expect(disabled('Delete')).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  describe('header', () => {
    const editedSnippet = {
      ...snippetMock,
      updatedAt: '2021-03-23T10:00:00.000Z',
      id_session: 'aSession',
    };
    const subtitle = () =>
      fixture.nativeElement.querySelector('.entry__meta').textContent as string;

    it('should show "edited" when nobody is editing', () => {
      fixture.componentRef.setInput('entry', editedSnippet);
      fixture.detectChanges();
      expect(subtitle()).toContain('· edited');
      expect(subtitle()).not.toContain('is editing');
    });

    it('should show who is editing instead of "edited"', () => {
      fixture.componentRef.setInput('entry', {
        ...editedSnippet,
        subsnippets: [
          { snippetType: 'edit', updatedBy: 'alice@psi.ch', createdAt: new Date().toISOString() },
        ],
      });
      fixture.detectChanges();
      expect(subtitle()).toContain('alice@psi.ch is editing');
      expect(subtitle()).not.toContain('edited');
    });
  });

  it('keeps a retained release unlocked across content updates', () => {
    const marker = {
      id: 'finished',
      snippetType: 'edit',
      toDelete: true,
      createdAt: new Date().toISOString(),
      updatedBy: 'alice',
    };
    fixture.componentRef.setInput('entry', {
      ...editableSnippet,
      subsnippets: [{ ...marker, toDelete: false }],
    });
    fixture.detectChanges();
    openMenu();
    expect(disabled('Edit')).toBe(true);
    expect(disabled('Delete')).toBe(true);
    for (const textcontent of ['one', 'two']) {
      fixture.componentRef.setInput('entry', {
        ...editableSnippet,
        textcontent,
        subsnippets: [marker],
      });
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).not.toContain('is editing');
      expect(disabled('Edit')).toBe(false);
      expect(disabled('Delete')).toBe(false);
    }
  });

  it('keeps actions enabled for an already expired heartbeat', () => {
    fixture.componentRef.setInput('entry', {
      ...editableSnippet,
      subsnippets: [{ snippetType: 'edit', createdAt: '2023-01-01', updatedBy: 'aUser' }],
    });
    fixture.detectChanges();
    openMenu();
    expect(fixture.nativeElement.textContent).not.toContain('is editing');
    expect(disabled('Edit')).toBe(false);
    expect(disabled('Delete')).toBe(false);
  });

  it.each([true, false])(
    'uses the newest edit even when a stale release remains (reverse %s)',
    (reverse) => {
      const edit = (age: number, updatedBy: string, toDelete = false) => ({
        snippetType: 'edit',
        createdAt: new Date(Date.now() - age).toISOString(),
        updatedBy,
        toDelete,
      });
      const subsnippets = [edit(3000, 'alice'), edit(2000, 'alice', true), edit(1000, 'bob')];
      fixture.componentRef.setInput('entry', {
        ...snippetMock,
        subsnippets: reverse ? subsnippets.reverse() : subsnippets,
      });
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('bob is editing');
      fixture.componentRef.setInput('entry', {
        ...snippetMock,
        subsnippets: [edit(0, 'bob', true), ...subsnippets],
      });
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).not.toContain('is editing');
    },
  );

  it('clears a nested lock and its timer when the comment is replaced without it', async () => {
    fixture.autoDetectChanges();
    const lock = {
      snippetType: 'edit',
      updatedBy: 'alice@psi.ch',
      createdAt: new Date().toISOString(),
    };
    const comment = { ...snippetMock, id: 'comment', linkType: LinkType.COMMENT };
    const editing = (): HTMLElement | null =>
      fixture.nativeElement.querySelector('.entry__comments .entry__state--editing');
    fixture.componentRef.setInput('entry', {
      ...snippetMock,
      subsnippets: [{ ...comment, subsnippets: [lock] }],
    });
    fixture.detectChanges();
    expect(editing()?.textContent).toContain('alice@psi.ch is editing');
    const nested: SnippetComponent = fixture.debugElement.query(
      By.directive(SnippetComponent),
    ).componentInstance;
    const timer = nested['editTimer'];
    expect(timer).toBeDefined();
    const cancel = vi.spyOn(window, 'clearTimeout');
    fixture.componentRef.setInput('entry', { ...snippetMock, subsnippets: [comment] });
    await fixture.whenStable();
    expect(editing()).toBeNull();
    expect(cancel).toHaveBeenCalledWith(timer);
  });

  it('checks roles again when opening actions after the profile loads', () => {
    fixture.componentRef.setInput('entry', {
      ...snippetMock,
      expiresAt: '2099-01-01',
      updateACL: ['staff'],
    });
    fixture.detectChanges();
    const previous = userPreferencesServiceSpy.userInfo;
    try {
      userPreferencesServiceSpy.userInfo = { roles: ['staff'] };
      fixture.nativeElement.querySelector('.entry__more').click();
      fixture.detectChanges();
      const edit = Array.from(
        document.querySelectorAll<HTMLButtonElement>('button[mat-menu-item]'),
      ).find((button) => button.textContent.includes('Edit'));
      expect(edit?.disabled).toBe(false);
    } finally {
      userPreferencesServiceSpy.userInfo = previous;
    }
  });

  it('checks expiry when opening the menu on an unchanged row', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      fixture.componentRef.setInput('entry', {
        ...snippetMock,
        expiresAt: new Date(Date.now() + 1000).toISOString(),
        updateACL: ['editor'],
      });
      fixture.detectChanges();
      vi.setSystemTime(Date.now() + 2000);
      fixture.nativeElement.querySelector('.entry__more').click();
      fixture.detectChanges();
      const edit = Array.from(
        document.querySelectorAll<HTMLButtonElement>('button[mat-menu-item]'),
      ).find((button) => button.textContent.includes('Edit'));
      expect(edit?.disabled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('gates menu actions by the current permissions and edit lock', () => {
    const lock = { snippetType: 'edit', updatedBy: 'Alice', createdAt: new Date().toISOString() };
    const render = (locked: boolean, update: boolean, remove: boolean): void => {
      fixture.componentRef.setInput('entry', {
        ...snippetMock,
        expiresAt: '2099-01-01',
        updateACL: update ? ['editor'] : [],
        deleteACL: remove ? ['editor'] : [],
        subsnippets: locked ? [lock] : [],
      });
      fixture.detectChanges();
    };
    render(false, true, false);
    openMenu();
    expect(disabled('Edit')).toBe(false);
    expect(disabled('Delete')).toBe(true);
    render(true, true, true);
    expect(disabled('Edit')).toBe(true);
    expect(disabled('Delete')).toBe(true);
    render(false, false, true);
    expect(disabled('Edit')).toBe(true);
    expect(disabled('Delete')).toBe(false);
  });

  describe('quick actions', () => {
    const quick = (): string[] =>
      Array.from(
        fixture.nativeElement.querySelectorAll('.entry__tools > .entry__quick'),
        (button: HTMLElement) => button.getAttribute('aria-label'),
      );
    const press = (label: string): void =>
      fixture.nativeElement
        .querySelector(`.entry__tools > .entry__quick[aria-label="${label}"]`)
        .click();
    const editable = { ...snippetMock, expiresAt: '2099-01-01', updateACL: ['editor'] };

    it('puts Edit, Add comment and Reply beside the menu button', () => {
      fixture.componentRef.setInput('entry', editable);
      fixture.detectChanges();
      expect(quick()).toEqual(['Edit', 'Add comment', 'Reply']);
      const tools = fixture.nativeElement.querySelector('.entry__tools');
      expect(tools.getAttribute('role')).toBe('group');
      expect(tools.lastElementChild.classList).toContain('entry__more');
    });

    it('runs the same actions as the menu', () => {
      fixture.componentRef.setInput('entry', editable);
      fixture.detectChanges();
      const reply = vi.spyOn(component, 'addCitation').mockResolvedValue();
      const comment = vi.spyOn(component, 'addComment').mockReturnValue();
      const edit = vi.spyOn(component, 'editSnippet').mockReturnValue();
      press('Edit');
      expect(edit).toHaveBeenCalledOnce();
      press('Add comment');
      expect(comment).toHaveBeenCalledOnce();
      press('Reply');
      expect(reply).toHaveBeenCalledOnce();
    });

    it('leaves out Edit while it is not allowed or someone else edits', () => {
      fixture.componentRef.setInput('entry', snippetMock);
      fixture.detectChanges();
      expect(quick()).toEqual(['Add comment', 'Reply']);
      const lock = { snippetType: 'edit', updatedBy: 'Alice', createdAt: new Date().toISOString() };
      fixture.componentRef.setInput('entry', { ...editable, subsnippets: [lock] });
      fixture.detectChanges();
      expect(quick()).toEqual(['Add comment', 'Reply']);
    });

    it('checks the permission again when the pointer comes over the entry', () => {
      fixture.componentRef.setInput('entry', { ...editable, updateACL: ['staff'] });
      fixture.detectChanges();
      expect(quick()).not.toContain('Edit');
      const previous = userPreferencesServiceSpy.userInfo;
      try {
        userPreferencesServiceSpy.userInfo = { roles: ['staff'] };
        fixture.nativeElement.querySelector('.entry').dispatchEvent(new MouseEvent('mouseenter'));
        fixture.detectChanges();
        expect(quick()).toContain('Edit');
      } finally {
        userPreferencesServiceSpy.userInfo = previous;
      }
    });

    it('gives a comment Edit and Reply, but no comment of its own', () => {
      fixture.componentRef.setInput('entry', { ...editable, linkType: LinkType.COMMENT });
      fixture.detectChanges();
      expect(quick()).toEqual(['Edit', 'Reply']);
    });

    const menuItems = (): string[] =>
      Array.from(
        document.querySelectorAll('button[mat-menu-item]'),
        (item) => item.querySelector('span').textContent,
      );
    const showQuick = (shown: boolean): void => {
      vi.spyOn(
        component as unknown as { quickActionsShown(): boolean },
        'quickActionsShown',
      ).mockReturnValue(shown);
    };

    it('leaves the actions beside the menu button out of the menu', () => {
      showQuick(true);
      fixture.componentRef.setInput('entry', editable);
      fixture.detectChanges();
      fixture.nativeElement.querySelector('.entry__more').click();
      fixture.detectChanges();
      expect(menuItems()).toEqual(['Info', 'Name on the dashboard', 'Delete']);
    });

    const menuEdit = (): HTMLButtonElement =>
      Array.from(document.querySelectorAll<HTMLButtonElement>('button[mat-menu-item]')).find(
        (item) => item.textContent.includes('Edit'),
      );
    // The tooltip's text is what a screen reader announces with the item.
    const reason = (item: HTMLElement): string =>
      document.getElementById(item.getAttribute('aria-describedby'))?.textContent ?? '';

    it.each([
      {
        why: 'the editing time has passed',
        entry: { expiresAt: '2001-01-01', updateACL: ['editor'] },
        says: 'Editing time',
      },
      {
        why: 'the reader may not edit',
        entry: { expiresAt: '2099-01-01', updateACL: ['staff'] },
        says: "Enabled for members of 'staff,admin'",
      },
    ])('keeps Edit in the menu, disabled with its reason, when $why', ({ entry, says }) => {
      showQuick(true);
      fixture.componentRef.setInput('entry', { ...snippetMock, ...entry });
      fixture.detectChanges();
      fixture.nativeElement.querySelector('.entry__more').click();
      fixture.detectChanges();
      expect(menuItems()).toEqual(['Info', 'Edit', 'Name on the dashboard', 'Delete']);
      expect(menuEdit().disabled).toBe(true);
      expect(reason(menuEdit())).toContain(says);
    });

    it('updates the open menu when the widget crosses the size where the buttons go', () => {
      // Only a head that an observer still watches reports a new size.
      const watched = new Map<Element, ResizeObserverCallback>();
      vi.stubGlobal(
        'ResizeObserver',
        class {
          private readonly targets = new Set<Element>();
          constructor(private readonly callback: ResizeObserverCallback) {}
          observe(target: Element): void {
            this.targets.add(target);
            watched.set(target, this.callback);
          }
          disconnect(): void {
            for (const target of this.targets) watched.delete(target);
            this.targets.clear();
          }
        },
      );
      try {
        const shown = vi
          .spyOn(component as unknown as { quickActionsShown(): boolean }, 'quickActionsShown')
          .mockReturnValue(true);
        fixture.componentRef.setInput('entry', editable);
        fixture.detectChanges();
        const head = fixture.nativeElement.querySelector(':scope > .entry > .entry__head');
        const resize = (): void => {
          watched.get(head)?.([], undefined);
          fixture.detectChanges();
        };
        const short = ['Info', 'Name on the dashboard', 'Delete'];
        const full = ['Info', 'Edit', 'Name on the dashboard', 'Add comment', 'Reply', 'Delete'];

        expect(watched.has(head)).toBe(false);
        fixture.nativeElement.querySelector('.entry__more').click();
        fixture.detectChanges();
        expect([...watched.keys()]).toEqual([head]);
        expect(menuItems()).toEqual(short);

        shown.mockReturnValue(false);
        resize();
        expect(menuItems()).toEqual(full);

        shown.mockReturnValue(true);
        resize();
        expect(menuItems()).toEqual(short);

        fixture.debugElement
          .query(By.directive(MatMenuTrigger))
          .injector.get(MatMenuTrigger)
          .closeMenu();
        fixture.detectChanges();
        expect(watched.size).toBe(0);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('does not open the editor once the editing time has run out while Edit had focus', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        const open = vi.spyOn(component.dialog, 'open').mockReturnValue(undefined);
        fixture.componentRef.setInput('entry', {
          ...editable,
          expiresAt: new Date(Date.now() + 1000).toISOString(),
        });
        fixture.detectChanges();
        expect(quick()).toContain('Edit');
        vi.setSystemTime(Date.now() + 2000);
        press('Edit');
        fixture.detectChanges();
        expect(open).not.toHaveBeenCalled();
        expect(quick()).not.toContain('Edit');
      } finally {
        vi.useRealTimers();
      }
    });

    it('lists every action in the menu where only the menu button is shown', () => {
      showQuick(false);
      fixture.componentRef.setInput('entry', editable);
      fixture.detectChanges();
      fixture.nativeElement.querySelector('.entry__more').click();
      fixture.detectChanges();
      expect(menuItems()).toEqual([
        'Info',
        'Edit',
        'Name on the dashboard',
        'Add comment',
        'Reply',
        'Delete',
      ]);
    });

    it('sets the menu button apart with a divider that is always there', () => {
      const divider = fixture.nativeElement.querySelector('.entry__tools > .entry__divider');
      expect(divider.getAttribute('aria-hidden')).toBe('true');
      expect(divider.nextElementSibling.classList).toContain('entry__more');
    });

    it('has no tools where the menu is hidden', () => {
      fixture.componentRef.setInput('showEditButtonsMenu', false);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.entry__tools')).toBeNull();
    });
  });

  [
    { updatedAt: '2021-03-29T11:55:20.128Z', id_session: '438', edited: false },
    { updatedAt: '2021-03-29T12:43:20.630Z', id_session: '438', edited: true },
    { updatedAt: '2021-03-29T12:43:20.630Z', id_session: '', edited: false },
  ].forEach(({ edited, ...fields }, i) => {
    it(`should tell whether the entry was edited ${i}`, () => {
      fixture.componentRef.setInput('entry', {
        createdAt: '2021-03-29T11:55:20.128Z',
        ...fields,
      });
      expect(component.isEdited).toEqual(edited);
    });
  });

  function show(snippet: Paragraphs, inputs: Partial<SnippetComponent> = {}) {
    fixture = TestBed.createComponent(SnippetComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('entry', snippet);
    Object.assign(component, inputs);
    fixture.detectChanges();
  }

  describe('tags', () => {
    const tagged: Paragraphs = { ...snippetMock, tags: ['handover', 'beam down'] };
    let asked: SearchRequest[];

    const tags = (): HTMLElement[] =>
      Array.from(fixture.nativeElement.querySelectorAll('.entry__tags .sl-tag'));

    beforeEach(() => {
      asked = [];
      TestBed.inject(DashboardState).searchRequests.subscribe((request) => asked.push(request));
    });

    it('opens the search for a tag in its feed, without selecting the entry around it', () => {
      show(tagged);
      const selected = vi.fn();
      component.selected.subscribe(selected);
      const [handover] = tags();

      expect(handover.tagName).toBe('BUTTON');
      expect(handover.getAttribute('aria-label')).toBe('Search for the tag handover');
      handover.click();

      expect(asked).toEqual([{ query: '#handover', feed: component.config }]);
      expect(asked[0].feed).toBe(component.config);
      expect(selected).not.toHaveBeenCalled();
    });

    it('leaves a tag the search cannot look for a plain label', () => {
      show(tagged);
      const [, twoWords] = tags();

      expect(twoWords.tagName).toBe('SPAN');
      expect(twoWords.textContent.trim()).toBe('beam down');
    });

    it('shows plain labels where the entry is there to be picked', () => {
      show(tagged, { pickOnly: true });
      const selected = vi.fn();
      component.selected.subscribe(selected);

      expect(tags().map((tag) => tag.tagName)).toEqual(['SPAN', 'SPAN']);
      tags()[0].click();

      expect(asked).toEqual([]);
      expect(selected).toHaveBeenCalledExactlyOnceWith(tagged);
    });
  });

  describe('tags in a feed', () => {
    const tagged: Paragraphs = { ...snippetMock, tags: ['handover', 'beam down'] };
    let feedTags: FeedTagFilter;

    const tags = (): HTMLElement[] =>
      Array.from(fixture.nativeElement.querySelectorAll('.entry__tags .sl-tag'));
    const filter = () => feedTags;
    const inFeed = (inputs = {}) =>
      ({ tagFilter: feedTags, ...inputs }) as unknown as Partial<SnippetComponent>;

    beforeEach(() => {
      feedTags = new FeedTagFilter();
    });

    it('narrows the feed to a tag, without the search or selecting the entry', () => {
      const asked: SearchRequest[] = [];
      TestBed.inject(DashboardState).searchRequests.subscribe((request) => asked.push(request));
      show(tagged, inFeed());
      const selected = vi.fn();
      component.selected.subscribe(selected);
      const pickedOn: string[] = [];
      feedTags.changed.subscribe((entry) => pickedOn.push(entry));
      const [handover, twoWords] = tags();

      expect(handover.tagName).toBe('BUTTON');
      expect(handover.getAttribute('aria-label')).toBe('Show only entries with the tag handover');
      handover.click();
      twoWords.click();

      expect(filter().tags()).toEqual(['handover', 'beam down']);
      expect(pickedOn).toEqual([tagged.id, tagged.id]);
      expect(asked).toEqual([]);
      expect(selected).not.toHaveBeenCalled();
    });

    it('lets a tag on a comment open the search, since the feed holds whole threads', () => {
      const asked: SearchRequest[] = [];
      TestBed.inject(DashboardState).searchRequests.subscribe((request) => asked.push(request));
      show(tagged, inFeed({ thread: {} }));
      const [handover] = tags();

      expect(handover.getAttribute('aria-label')).toBe('Search for the tag handover');
      handover.click();

      expect(feedTags.active()).toBe(false);
      expect(asked).toEqual([{ query: '#handover', feed: component.config }]);
    });

    it('keeps plain labels where the entry is there to be picked', () => {
      show(tagged, inFeed({ pickOnly: true }));
      tags()[0].click();

      expect(tags().map((tag) => tag.tagName)).toEqual(['SPAN', 'SPAN']);
      expect(filter().active()).toBe(false);
    });
  });

  it('shows pictures large in the logbook, but not where the entry is there to be picked', () => {
    const content = () =>
      fixture.debugElement.query(By.directive(SnippetContentComponent))
        .componentInstance as SnippetContentComponent;

    expect(content().viewPictures).toBe(true);

    show(snippetMock, { pickOnly: true });

    expect(content().viewPictures).toBe(false);
  });
});

import type { MockInstance } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  MatDialogModule,
  MAT_DIALOG_DATA,
  MatDialogRef,
  MatDialogConfig,
} from '@angular/material/dialog';
import { MatMenuModule } from '@angular/material/menu';
import { SnippetComponent } from './snippet.component';
import { Paragraphs, LinkType } from '@model/paragraphs';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { of } from 'rxjs';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { WidgetItemConfig } from '@model/config';
import { AppConfigService } from 'src/app/app-config.service';
import { By } from '@angular/platform-browser';
import { SnippetContentComponent } from './snippet-content/snippet-content.component';

describe('SnippetComponent', () => {
  let component: SnippetComponent;
  let fixture: ComponentFixture<SnippetComponent>;
  let logbookItemDataServiceSpy: any;
  let userPreferencesServiceSpy: any;

  logbookItemDataServiceSpy = {
    deleteLogbookItem: vi.fn().mockName('LogbookItemDataService.deleteLogbookItem'),
    getBasesnippet: vi.fn().mockName('LogbookItemDataService.getBasesnippet'),
    deleteAllInProgressEditing: vi
      .fn()
      .mockName('LogbookItemDataService.deleteAllInProgressEditing'),
  };
  logbookItemDataServiceSpy.deleteLogbookItem.mockReturnValue(of({}));
  logbookItemDataServiceSpy.getBasesnippet.mockReturnValue({
    parentId: '602d438ddaa91a637da2181a',
  });

  userPreferencesServiceSpy = {
    userInfo: vi.fn().mockName('UserPreferencesService.userInfo'),
  };
  userPreferencesServiceSpy.userInfo.mockReturnValue({
    username: 'test_username',
    roles: ['roles'],
  });

  let snippetMock: Paragraphs = {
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
  const returnEmpty = () => ({});
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MatDialogModule, MatMenuModule, BrowserAnimationsModule, SnippetComponent],
      providers: [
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
    component['snippet'] = snippetMock;
    component.originId = 'widget-1';
    component['snippetContainerRef'] = {
      nativeElement: {
        parentElement: {
          parentElement: {
            parentElement: {
              parentElement: {
                scrollHeight: 400,
              },
            },
          },
        },
      },
    };
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should add citation from comment', async () => {
    fixture.detectChanges();
    let snippet_input = {
      snippetType: 'paragraph',
      isPrivate: false,
      expiresAt: '2023-02-11T18:22:07.609Z',
      createACL: ['p20216'],
      readACL: ['p20216'],
      updateACL: ['p20216'],
      deleteACL: ['slspollux-nanoxas'],
      shareACL: ['slspollux-nanoxas', 'p20216'],
      adminACL: ['slspollux-nanoxas'],
      tags: [],
      versionable: true,
      deleted: false,
      linkType: 'comment',
      textcontent: '<p>test</p><p>&nbsp;</p>',
      files: [],
      ownerGroup: 'p20216',
      accessGroups: ['p20216'],
      parentId: '6058c1dbd9574d6f51e4b650',
      id: '7058c1dbd9574d6f51e4b65c',
    };
    component['snippet'] = snippet_input;

    await fixture.whenStable().then(async () => {
      vi.spyOn(component, 'openAddContentComponent').mockReturnValue(undefined);
      await component.addCitation();
      const dialogConfig = new MatDialogConfig();
      dialogConfig.autoFocus = true;
      let snippet: Paragraphs = {
        parentId: '602d438ddaa91a637da2181a',
        linkType: LinkType.QUOTE,
        subsnippets: [snippet_input],
      };
      let config: WidgetItemConfig = {
        general: {},
        filter: {},
        view: {},
      };
      dialogConfig.data = {
        snippet: snippet,
        defaultTags: snippet_input.tags,
        config: config,
        originId: 'widget-1',
        referenceEntry: {
          ownerGroup: snippet_input.ownerGroup,
          accessGroups: snippet_input.accessGroups,
          isPrivate: snippet_input.isPrivate,
        },
      };

      expect(component.openAddContentComponent).toHaveBeenCalledTimes(1);

      expect(component.openAddContentComponent).toHaveBeenCalledWith(dialogConfig);
    });
  });

  it('should add citation from paragraph', async () => {
    fixture.detectChanges();
    let snippet_input = {
      snippetType: 'paragraph',
      isPrivate: false,
      expiresAt: '2023-02-11T18:22:07.609Z',
      createACL: ['p20216'],
      readACL: ['p20216'],
      updateACL: ['p20216'],
      deleteACL: ['slspollux-nanoxas'],
      shareACL: ['slspollux-nanoxas', 'p20216'],
      adminACL: ['slspollux-nanoxas'],
      tags: [],
      versionable: true,
      deleted: false,
      linkType: 'paragraph',
      textcontent: '<p>test</p><p>&nbsp;</p>',
      files: [],
      ownerGroup: 'p20216',
      accessGroups: ['p20216'],
      parentId: '6058c1dbd9574d6f51e4b650',
      id: '7058c1dbd9574d6f51e4b65c',
    };
    component['snippet'] = snippet_input;

    await fixture.whenStable().then(async () => {
      vi.spyOn(component, 'openAddContentComponent').mockReturnValue(undefined);
      await component.addCitation();
      const dialogConfig = new MatDialogConfig();
      dialogConfig.autoFocus = true;
      let snippet: Paragraphs = {
        parentId: snippet_input.parentId,
        linkType: LinkType.QUOTE,
        subsnippets: [snippet_input],
      };
      let config: WidgetItemConfig = {
        general: {},
        filter: {},
        view: {},
      };
      dialogConfig.data = {
        snippet: snippet,
        defaultTags: snippet_input.tags,
        config: config,
        originId: 'widget-1',
        referenceEntry: {
          ownerGroup: snippet_input.ownerGroup,
          accessGroups: snippet_input.accessGroups,
          isPrivate: snippet_input.isPrivate,
        },
      };

      expect(component.openAddContentComponent).toHaveBeenCalledTimes(1);

      expect(component.openAddContentComponent).toHaveBeenCalledWith(dialogConfig);
    });
  });

  it('keeps the edit, reply and quote dialogs open on Escape or a click beside them', async () => {
    component.snippet = {
      id: 'source-entry',
      parentId: 'source-logbook',
      linkType: LinkType.PARAGRAPH,
      tags: [],
      ownerGroup: 'source-group',
      accessGroups: ['source-access'],
      isPrivate: false,
    };
    const open = vi.spyOn(component.dialog, 'open').mockReturnValue({
      afterClosed: () => of(undefined),
    } as any);

    component.editSnippet();
    component.addComment();
    await component.addCitation();

    expect(open).toHaveBeenCalledTimes(3);
    for (const call of open.mock.calls) expect(call[1].disableClose).toBe(true);
  });

  it('should include the originating widget when editing a snippet', () => {
    const dialogOpenSpy = vi
      .spyOn(component.dialog, 'open')
      .mockReturnValue({ afterClosed: () => of(undefined) } as any);

    component.editSnippet();

    const dialogConfig = dialogOpenSpy.mock.lastCall![1] as MatDialogConfig<any>;
    expect(dialogConfig.data.originId).toBe('widget-1');
  });

  it('should include the originating widget when adding a comment', () => {
    component.snippet = { id: 'parent-id', tags: [] };
    const openEditorSpy = vi.spyOn(component, 'openAddContentComponent');

    component.addComment();

    expect(openEditorSpy.mock.lastCall![0].data.originId).toBe('widget-1');
  });

  it('should propagate the originating widget to nested snippet editors', () => {
    component.snippet = {
      ...snippetMock,
      subsnippets: [
        {
          id: 'nested-id',
          snippetType: 'paragraph',
          linkType: LinkType.COMMENT,
        },
      ],
    };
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
    component.snippet = {
      id: 'source-entry',
      parentId: 'source-logbook',
      linkType: LinkType.PARAGRAPH,
      tags: [],
      ownerGroup: 'source-group',
      accessGroups: ['source-access'],
      isPrivate: false,
    };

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
      expect(config.closeOnNavigation).toBe(true);
      expect(config.data.referenceEntry).toEqual({
        ownerGroup: 'source-group',
        accessGroups: ['source-access'],
        isPrivate: false,
      });
    }
  });

  it('leaves it to its feed to close its editors when the page goes', async () => {
    component.originId = 'widget-1';
    component.snippet = { id: 'entry', parentId: 'book', linkType: LinkType.PARAGRAPH, tags: [] };
    const open = vi.spyOn(component.dialog, 'open').mockReturnValue({} as any);
    component.editSnippet();
    component.addComment();
    await component.addCitation();
    expect(open.mock.calls.map(([, config]) => config.closeOnNavigation)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('should release the lock', async () => {
    component._enableEdit = { update: false, delete: false };
    component.snippetIsAccessedByAnotherUser = true;
    vi.spyOn(component['isActionAllowed'], 'canUpdate').mockReturnValue(true);
    vi.spyOn(component['isActionAllowed'], 'canDelete').mockReturnValue(true);
    vi.spyOn(component['isActionAllowed'], 'isNotExpired').mockReturnValue(true);
    await component.releaseLock();
    expect(component.enableEdit).toEqual({ update: true, delete: true });
    expect(component.snippetIsAccessedByAnotherUser).toEqual(false);
    expect(component['logbookItemDataService'].deleteAllInProgressEditing).toHaveBeenCalledTimes(1);
    expect(component['logbookItemDataService'].deleteAllInProgressEditing).toHaveBeenCalledWith(
      snippetMock.id,
    );
  });

  it('should add the lock', () => {
    vi.spyOn(component, 'releaseLock').mockReturnValue(undefined);
    vi.spyOn(window, 'clearTimeout').mockReturnValue(undefined);
    component.snippetIsAccessedByAnotherUser = false;
    component.timerId = 123;
    component._enableEdit = { update: true, delete: true };
    component.lockEdit();
    expect(component.enableEdit).toEqual({ update: false, delete: false });
    expect(component.snippetIsAccessedByAnotherUser).toEqual(true);
    expect(window.clearTimeout).toHaveBeenCalledTimes(1);
    expect(window.clearTimeout).toHaveBeenCalledWith(123);
  });

  it('should set the editing timeout', () => {
    vi.spyOn(window, 'setTimeout').mockReturnValue(undefined);
    component.timerId = null;
    component.setEditTimeout(123);
    expect(component.timerId).not.toEqual(null);
    expect(window.setTimeout).toHaveBeenCalledTimes(1);
    expect(window.setTimeout).toHaveBeenCalledWith(expect.any(Function), 123);
  });

  it('should lock the edit timeout and set by', () => {
    const editingBy = 'aTestUserForlockEditUntilTimeout';
    vi.spyOn(component, 'lockEdit').mockReturnValue(undefined);
    vi.spyOn(component, 'setEditTimeout').mockReturnValue(undefined);
    component.lockEditUntilTimeout(editingBy);
    expect(component.editingBy).toEqual(editingBy);
    expect(component.lockEdit).toHaveBeenCalledTimes(1);
    expect(component.setEditTimeout).toHaveBeenCalledTimes(1);
  });

  describe('header', () => {
    const editedSnippet = {
      ...snippetMock,
      updatedAt: '2021-03-23T10:00:00.000Z',
      id_session: 'aSession',
    };
    const subtitle = () =>
      fixture.nativeElement.querySelector('.entry__meta').textContent as string;

    it('should show "edited" when nobody is editing', () => {
      component.snippet = editedSnippet;
      fixture.detectChanges();
      expect(subtitle()).toContain('· edited');
      expect(subtitle()).not.toContain('is editing');
    });

    it('should show who is editing instead of "edited"', () => {
      component.snippet = editedSnippet;
      component.editingBy = 'alice@psi.ch';
      component.snippetIsAccessedByAnotherUser = true;
      fixture.detectChanges();
      expect(subtitle()).toContain('alice@psi.ch is editing');
      expect(subtitle()).not.toContain('edited');
    });
  });

  it('should set locked', () => {
    vi.spyOn(component, 'getLastEditedSnippet').mockReturnValue({
      createdAt: '2023-01-01',
      updatedBy: 'aUser',
    });
    vi.spyOn(Date.prototype, 'getTime').mockReturnValue(1672531200001);
    vi.spyOn(component, 'lockEditUntilTimeout').mockReturnValue(undefined);
    component.setLocked();
    expect(component.lockEditUntilTimeout).toHaveBeenCalledTimes(1);
    expect(component.lockEditUntilTimeout).toHaveBeenCalledWith(
      'aUser',
      component._timeoutMilliseconds - 1,
    );
  });

  it('should release old lock', () => {
    vi.spyOn(component, 'getLastEditedSnippet').mockReturnValue({
      createdAt: '2023-01-01',
      updatedBy: 'aUser',
    });
    vi.spyOn(Date.prototype, 'getTime').mockReturnValue(16725312000000);
    vi.spyOn(component, 'releaseLock').mockReturnValue(undefined);
    component.setLocked();
    expect(component.releaseLock).toHaveBeenCalledTimes(1);
  });

  it('should get undefined from last edited snippet', () => {
    const subs = [{ snippetType: 'paragraph' }, { snippetType: 'paragraph' }];
    expect(component.getLastEditedSnippet(subs)).toEqual(undefined);
  });

  it('should get first toDelete from last edited snippet', () => {
    const subs = [
      { snippetType: 'edit', toDelete: true, id: '1' },
      { snippetType: 'edit', toDelete: true, id: '2' },
    ];
    expect(component.getLastEditedSnippet(subs)).toEqual(subs[0]);
  });

  it('should get last snippet from last edited snippet', () => {
    const subs = [
      { snippetType: 'edit', createdAt: '2023-01-02' },
      { snippetType: 'edit', createdAt: '2023-01-01' },
    ];
    expect(component.getLastEditedSnippet(subs)).toEqual(subs[0]);
  });

  it('should call setLocked after subsnippets change', () => {
    vi.spyOn(component, 'setLocked').mockReturnValue(undefined);
    component.subsnippets = [{ parentId: '123' }];
    expect(component.setLocked).toHaveBeenCalledTimes(1);
  });

  [
    { input: { v: true, canUpdate: true }, output: true },
    { input: { v: true, canUpdate: false }, output: false },
    { input: { v: false, canUpdate: false }, output: false },
    { input: { v: false, canUpdate: true }, output: false },
  ].forEach((t, i) => {
    it(`should test enableEdit ${i}`, () => {
      vi.spyOn(component['isActionAllowed'], 'canUpdate').mockReturnValue(t.input.canUpdate);
      vi.spyOn(component['isActionAllowed'], 'canDelete').mockReturnValue(true);
      component.enableEdit = t.input.v;
      expect(component._enableEdit.update).toEqual(t.output);
    });
  });
  [
    { updatedAt: '2021-03-29T11:55:20.128Z', id_session: '438', edited: false },
    { updatedAt: '2021-03-29T12:43:20.630Z', id_session: '438', edited: true },
    { updatedAt: '2021-03-29T12:43:20.630Z', id_session: '', edited: false },
  ].forEach(({ edited, ...fields }, i) => {
    it(`should tell whether the entry was edited ${i}`, () => {
      component.snippet = { createdAt: '2021-03-29T11:55:20.128Z', ...fields };
      expect(component.isEdited).toEqual(edited);
    });
  });
});

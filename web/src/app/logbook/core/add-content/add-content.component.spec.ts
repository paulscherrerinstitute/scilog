import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By, EventManager } from '@angular/platform-browser';
import { MatDialogModule, MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { AddContentComponent } from './add-content.component';
import { AddContentService } from '@shared/add-content.service';
import { ChangeStreamNotification } from '@shared/changestreamnotification.model';
import { LinkType, Paragraphs } from '@model/paragraphs';
import { AppConfigService } from 'src/app/app-config.service';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { Component, input, output, ChangeDetectionStrategy, forwardRef } from '@angular/core';
import { TagEditorComponent } from '@shared/tag-editor/tag-editor.component';
import { CKEditorModule, ChangeEvent } from '@ckeditor/ckeditor5-angular';

const getConfig = () => ({});

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-tag-editor',
  template: '',
  providers: [
    { provide: TagEditorComponent, useExisting: forwardRef(() => TagEditorStubComponent) },
  ],
})
class TagEditorStubComponent {
  tagIn = input<unknown>();
  config = input<unknown>();
  syncAtStart = input<boolean>();
  tagsUpdate = output<string[]>();
  typed = '';
  addTyped() {
    if (this.typed) this.tagsUpdate.emit(['shift', this.typed]);
    this.typed = '';
  }
}

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  // eslint-disable-next-line @angular-eslint/component-selector
  selector: 'ckeditor',
  template: '',
})
class CKEditorStubComponent {
  config = input<unknown>();
  editor = input<unknown>();
  data = input<string>();
}
class AddContentServiceMock {
  changeMessage = vi.fn();
  submitContent = vi.fn().mockResolvedValue(undefined);
}
function configureTestingModule(dialogData: object) {
  return TestBed.configureTestingModule({
    imports: [MatDialogModule, TagEditorStubComponent, AddContentComponent],
    providers: [
      { provide: MAT_DIALOG_DATA, useValue: dialogData },
      { provide: MatDialogRef, useValue: {} },
      { provide: AddContentService, useClass: AddContentServiceMock },
      { provide: AppConfigService, useValue: { getConfig } },
      provideHttpClient(withInterceptorsFromDi()),
      provideHttpClientTesting(),
    ],
  })
    .overrideComponent(AddContentComponent, {
      add: { imports: [TagEditorStubComponent, CKEditorStubComponent] },
      remove: { imports: [TagEditorComponent, CKEditorModule] },
    })
    .compileComponents();
}

function getEditorStub(fixture: ComponentFixture<AddContentComponent>) {
  return fixture.debugElement.query(By.directive(CKEditorStubComponent))
    .componentInstance as CKEditorStubComponent;
}

describe('AddContentComponent', () => {
  let component: AddContentComponent;
  let fixture: ComponentFixture<AddContentComponent>;
  let notificationMock = {
    ownerGroup: 'p16298',
    accessGroups: ['slscsaxs'],
    snippetType: 'paragraph',
    isPrivate: false,
    defaultOrder: 1617025441290000,
    createdAt: '2021-03-29T13:44:01.290Z',
    createdBy: 'wakonig_k@psi.ch',
    updatedAt: '2021-03-29T13:44:01.290Z',
    updatedBy: 'wakonig_k@psi.ch',
    parentId: '602d4338daa91a637da213c4',
    tags: [],
    versionable: true,
    deleted: false,
    linkType: 'paragraph',
    textcontent: '<p>reply 2</p>',
    id: '6061d9a13587f37b851694d5',
    subsnippets: [
      {
        ownerGroup: 'p16298',
        accessGroups: ['slscsaxs'],
        snippetType: 'paragraph',
        isPrivate: false,
        defaultOrder: 1617025441332000,
        createdAt: '2021-03-29T13:44:01.332Z',
        createdBy: 'wakonig_k@psi.ch',
        updatedAt: '2021-03-29T13:44:01.332Z',
        updatedBy: 'wakonig_k@psi.ch',
        parentId: '6061d9a13587f37b851694d5',
        tags: [],
        versionable: true,
        deleted: false,
        linkType: 'quote',
        textcontent: '<p>msg 2</p>',
        files: [],
        id: '6061d9a13587f37b851694d6',
      },
    ],
  };

  beforeEach(async () => configureTestingModule({ originId: 'widget-1' }));
  beforeEach(() => {
    fixture = TestBed.createComponent(AddContentComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('saves and closes once when the shortcut is pressed twice in the editor', () => {
    const send = vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);
    component.message = { id: '123' };
    component.data = '<p>note</p>';
    const dialog = TestBed.inject(MatDialogRef) as any;
    dialog._closeInteractionType = undefined;
    dialog._containerInstance = {};
    dialog.close = vi.fn();
    const editor = fixture.nativeElement.querySelector('ckeditor');
    const press = () =>
      editor.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }),
      );
    press();
    press();
    expect(send).toHaveBeenCalledTimes(1);
    expect(component.notification.textcontent).toContain('note');
    expect(dialog.close).toHaveBeenCalledWith(true);
  });

  it('sends the tag still being typed with the shortcut from the tag field', () => {
    vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);
    component.message = { id: '123' };
    component.data = '<p>note</p>';
    const dialog = TestBed.inject(MatDialogRef) as any;
    dialog._closeInteractionType = undefined;
    dialog._containerInstance = {};
    dialog.close = vi.fn();
    const tagEditor = fixture.debugElement.query(By.directive(TagEditorStubComponent))
      .componentInstance as TagEditorStubComponent;
    tagEditor.typed = 'beamtime';
    fixture.nativeElement
      .querySelector('app-tag-editor')
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    expect(component.notification.tags).toEqual(['shift', 'beamtime']);
  });

  it('should prepare subsnippet paragraph', () => {
    component.message = {
      ownerGroup: 'p16298',
      accessGroups: ['slscsaxs'],
      snippetType: 'paragraph',
      isPrivate: false,
      defaultOrder: 1617025441332000,
      createdAt: '2021-03-29T13:44:01.332Z',
      createdBy: 'wakonig_k@psi.ch',
      updatedAt: '2021-03-29T13:44:01.332Z',
      updatedBy: 'wakonig_k@psi.ch',
      parentId: '6061d9a13587f37b851694d5',
      tags: [],
      versionable: true,
      deleted: false,
      linkType: 'paragraph',
      textcontent: '<p>msg 2</p>',
      files: [],
      id: '6061d9a13587f37b851694d6',
    };
    vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);
    const setFromLocalStorageSpy = vi
      .spyOn<any, any>(component, 'setFromLocalStorage')
      .mockReturnValue(undefined);
    component.setupComponent();
    expect(component.notification.linkType).toEqual(LinkType.PARAGRAPH);
    expect(component.notification.snippetType).toEqual('edit');
    expect(component.notification.toDelete).toEqual(false);
    expect(component.liveFeedback).toBe(false);
    expect(component.addButtonLabel).toBe('Done');
    expect(component.sendMessage).toHaveBeenCalledTimes(1);
    expect(setFromLocalStorageSpy).toHaveBeenCalledTimes(1);
  });

  it('should route the initial edit lock and autosave using the originating widget ID', () => {
    component.originId = 'editor-origin-73';
    component.message = { id: 'snippet-1' };

    const changeMessageSpy = vi.spyOn(component['dataService'], 'changeMessage');
    changeMessageSpy.mockClear();

    component.setupComponent();

    expect(changeMessageSpy).toHaveBeenCalledTimes(1);
    expect(changeMessageSpy).toHaveBeenCalledWith(component.notification, 'editor-origin-73');

    changeMessageSpy.mockClear();
    component.changeChain('<p>autosaved</p>');

    expect(changeMessageSpy).toHaveBeenCalledTimes(1);
    expect(changeMessageSpy).toHaveBeenCalledWith(component.notification, 'editor-origin-73');
  });

  it('should get data from editor before sending', () => {
    component.setupComponent();
    component.editor = {
      getData: vi.fn().mockName('component.editor.getData'),
    };
    const localStorageSpy = vi.spyOn(Storage.prototype, 'removeItem').mockReturnValue(undefined);
    component.addContent('');
    expect(component.editor.getData).toHaveBeenCalled();
    expect(localStorageSpy).toHaveBeenCalledTimes(2);
    for (const storage of localStorageSpy.mock.contexts) expect(storage).toBe(localStorage);
  });

  it('should get edit data from editor before sending', () => {
    component.setupComponent();
    component.editor = {
      getData: vi.fn().mockName('component.editor.getData'),
    };
    component.notification.snippetType = 'edit';
    component.contentChanged = true;
    const sendEditMessageSpy = vi
      .spyOn<any, any>(component, 'sendEditMessage')
      .mockReturnValue(undefined);
    const setFromLocalStorageSpy = vi
      .spyOn<any, any>(component, 'setFromLocalStorage')
      .mockReturnValue(undefined);
    component.addContent('');
    expect(component.editor.getData).toHaveBeenCalled();
    expect(component.notification.snippetType).toEqual('paragraph');
    expect(setFromLocalStorageSpy).toHaveBeenCalledTimes(0);
    expect(sendEditMessageSpy).toHaveBeenCalledTimes(0);
  });

  it('should prepare quote', () => {
    let quoted_snippet = {
      ownerGroup: 'p16298',
      accessGroups: ['slscsaxs'],
      snippetType: 'paragraph',
      isPrivate: false,
      tags: [],
      versionable: true,
      deleted: false,
      linkType: 'quote',
      textcontent: '<p>msg 2</p>',
      files: [],
    };
    let snippet: Paragraphs = {
      parentId: '6061d9a13587f37b851694d5',
      linkType: LinkType.QUOTE,
      subsnippets: [quoted_snippet],
    };
    component.message = snippet;
    component.setupComponent();
    expect(component.notification.linkType).toEqual(LinkType.QUOTE);
    expect(component.liveFeedback).toBe(false);
    expect(component.addButtonLabel).toBe('Add');
    expect(component.dialogTitle).toBe('Reply');
    expect(component.notification.subsnippets).not.toBe(snippet.subsnippets);
    expect(component.notification.subsnippets).toEqual(snippet.subsnippets);
  });

  it('names what a reply answers, with the blocks of the quoted entry kept apart', () => {
    const quoted_snippet = {
      snippetType: 'paragraph',
      linkType: 'quote',
      createdBy: 'lena.fischer@psi.ch',
      textcontent:
        '<p>Before you leave, please:</p><ul><li>bring the dosimeters back to the reception</li>' +
        '<li>empty the electrolyte waste</li></ul><p>Thanks,<br>Lena</p>',
    };
    const snippet: Paragraphs = {
      parentId: '6061d9a13587f37b851694d5',
      linkType: LinkType.QUOTE,
      subsnippets: [quoted_snippet],
    };
    component.message = snippet;
    component.setupComponent();
    expect(component.quoted).toEqual({
      author: 'lena.fischer',
      text:
        'Before you leave, please: bring the dosimeters back to the reception · ' +
        'empty the electrolyte waste · Thanks, Lena',
    });
  });

  it('should prepare comment', () => {
    let snippet: Paragraphs = {
      parentId: '6061d9a13587f37b851694d5',
      linkType: LinkType.COMMENT,
    };
    component.message = snippet;
    component.setupComponent();
    expect(component.notification.linkType).toEqual(LinkType.COMMENT);
    expect(component.liveFeedback).toBe(false);
    expect(component.addButtonLabel).toBe('Add');
    expect(component.dialogTitle).toBe('Add comment');
  });

  it('should toggle metadata panel', () => {
    component.metadataPanelExpanded = true;
    component.toggleMetadataPanel();
    expect(component.metadataPanelExpanded).toBe(false);
    component.toggleMetadataPanel();
    expect(component.metadataPanelExpanded).toBe(true);
  });

  it('should update tags', () => {
    component.message = { id: 123 };
    vi.spyOn(component, 'changeChain').mockReturnValue(undefined);
    let defaultTags = ['tag1', 'tag2'];
    const setStorageSpy = vi.spyOn(Storage.prototype, 'setItem').mockReturnValue(undefined);
    component.updateTags(defaultTags);
    expect(component.contentChanged).toBe(true);
    expect(component.tag).toEqual(defaultTags);
    expect(component.changeChain).toHaveBeenCalledTimes(1);
    expect(setStorageSpy).toHaveBeenCalledTimes(1);
    for (const storage of setStorageSpy.mock.contexts) expect(storage).toBe(localStorage);
    expect(setStorageSpy).toHaveBeenCalledWith('123_tags', JSON.stringify(defaultTags));
  });

  it('should send message', () => {
    const changeMessageSpy = vi
      .spyOn(component['dataService'], 'changeMessage')
      .mockReturnValue(undefined);

    changeMessageSpy.mockClear();
    component.originId = 'editor-origin-42';

    component.sendMessage();

    expect(changeMessageSpy).toHaveBeenCalledTimes(1);
    expect(changeMessageSpy).toHaveBeenCalledWith(component.notification, 'editor-origin-42');
  });

  it('should include every attached file, not just the most recent, when preparing a message', () => {
    let linkMock =
      '<p><a class="fileLink" href="file:hashA">fileA.pdf</a> <a class="fileLink" href="file:hashB">fileB.pdf</a></p>';
    component.editor = {
      fileAttachments: [{ fileHash: 'hashA' } as any, { fileHash: 'hashB' } as any],
    };
    component.prepareMessage(linkMock);
    let fileHashes = component.notification.files.map((file) => file.fileHash);
    expect(fileHashes).toEqual(['hashA', 'hashB']);
  });

  it('should send a file attached after the last change event', () => {
    const html = '<p><a href="file:hashA">fileA.pdf</a></p>';
    const editor: any = { getData: () => html };
    component.message = { parentId: 'parent', linkType: LinkType.COMMENT };
    component.setupComponent();
    component.editor = editor;
    // The insert-file plugin inserts the link, which fires a change event,
    // and only then attaches the file.
    component.onChange({ editor, event: {} as ChangeEvent['event'] });
    editor.fileAttachments = [{ fileHash: 'hashA', file: new File([], 'fileA.pdf') }];
    const changeMessageSpy = vi
      .spyOn(TestBed.inject(AddContentService), 'changeMessage')
      .mockReturnValue(undefined);
    changeMessageSpy.mockClear();
    component.addContent('');
    expect(changeMessageSpy).toHaveBeenCalledTimes(1);
    const sent = vi.mocked(changeMessageSpy).mock.lastCall[0];
    expect(sent.files.map((file) => file.fileHash)).toEqual(['hashA']);
  });

  it('should send files attached while editing', () => {
    component.notification = notificationMock;
    component.message = { id: '123', files: [{ fileHash: 'hashA' }] };
    component.editor = { fileAttachments: [{ fileHash: 'hashB' }] };
    component.data = '<p><a href="file:hashA">fileA.pdf</a> <a href="file:hashB">fileB.pdf</a></p>';
    const sendMessageSpy = vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);
    component['sendEditMessage']();
    const files = vi.mocked(sendMessageSpy).mock.lastCall[0].files;
    expect(files.map((file) => file.fileHash)).toEqual(['hashA', 'hashB']);
  });

  it('keeps rendered attachment references when an edited entry is saved', () => {
    component.notification = notificationMock;
    const savedFile = { fileHash: 'savedHash', fileId: 'savedId' };
    component.message = { id: '123', files: [savedFile] };
    component.editor = { fileAttachments: [{ fileHash: 'newHash' }] };
    component.data = `<p><a class="fileLink" href="${new URL('download/savedId', document.baseURI).href}">saved.txt</a> <a href="file:newHash">new.txt</a></p>`;
    const sendMessage = vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);

    component['sendEditMessage']();

    const sent = vi.mocked(sendMessage).mock.lastCall[0];
    expect(sent.files.map((file) => file.fileHash)).toEqual(['savedHash', 'newHash']);
    expect(sent.textcontent).toContain('href="file:savedHash"');
    expect(sent.textcontent).toContain('href="file:newHash"');
  });

  it('should prepare subsnippets container for quotes', () => {
    component.notification = notificationMock;
    component.prepareSubsnippetsQuoteContainer();
    expect(component.notification.subsnippets[0].id).toBeFalsy();
    expect(component.notification.subsnippets[0].parentId).toBeFalsy();
    expect(component.notification.subsnippets[0].updatedAt).toBeFalsy();
    expect(component.notification.subsnippets[0].updatedBy).toBeFalsy();
    expect(component.notification.subsnippets[0].createdAt).toBeFalsy();
    expect(component.notification.subsnippets[0].createdBy).toBeFalsy();
    expect(component.notification.subsnippets[0].defaultOrder).toBeFalsy();
    expect(component.notification.subsnippets[0].subsnippets).toBeFalsy();
    expect(component.notification.subsnippets[0].linkType).toBe(LinkType.QUOTE);
  });

  it('should send a message if notification is edit', () => {
    vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);
    component.notification.snippetType = 'edit';
    component.changeChain(notificationMock);
    expect(component.sendMessage).toHaveBeenCalledTimes(1);
  });

  it('should not send messages if notification is not edit', () => {
    vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);
    component.changeChain(notificationMock);
    expect(component.sendMessage).toHaveBeenCalledTimes(0);
  });

  it('should not reload the editor when autosaving', () => {
    const editor = getEditorStub(fixture);
    const contentAtOpen = editor.data();

    component.editorConfig.autosave.save({ getData: () => '<p>edited</p>' });
    fixture.detectChanges();

    expect(component.data).toBe('<p>edited</p>');
    expect(editor.data()).toBe(contentAtOpen);
  });

  it('should mark for deletion and send message', () => {
    vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);
    component.dialogTitle = 'Modify data snippet';
    component['sendEditDelitionMessage']();
    expect(component.sendMessage).toHaveBeenCalledTimes(1);
    expect(component.notification.toDelete).toEqual(true);
  });

  it('should publish edit cleanup only once', () => {
    component.dialogTitle = 'Modify data snippet';
    component.originId = 'editor-origin-91';

    const changeMessageSpy = vi.spyOn(component['dataService'], 'changeMessage');
    changeMessageSpy.mockClear();

    component.sendEditDelitionMessage();
    component.sendEditDelitionMessage();

    expect(changeMessageSpy).toHaveBeenCalledTimes(1);
    expect(changeMessageSpy).toHaveBeenCalledWith(component.notification, 'editor-origin-91');
    expect(component.notification.toDelete).toBe(true);
  });

  it('should not mark for deletion and send message', () => {
    vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);
    component.sendEditDelitionMessage();
    expect(component.sendMessage).toHaveBeenCalledTimes(0);
  });

  it('should unset the logbook on destroy', () => {
    vi.spyOn(component, 'sendEditDelitionMessage').mockReturnValue(undefined);
    component.ngOnDestroy();
    expect(component.sendEditDelitionMessage).toHaveBeenCalledTimes(1);
  });

  [
    {
      input: { message: 'sameData', tags: '["sameData"]' },
      output: 'No unsaved edit in current session',
    },
    { input: { message: 'edit', tags: '["sameData"]' }, output: undefined },
    { input: { message: 'sameData', tags: '["edit"]' }, output: undefined },
  ].forEach((t, i) => {
    it(`should test noUnsavedEditTooltip ${i}`, () => {
      component.data = 'sameData';
      component.tag = ['sameData'];
      component.lastEdit = t.input;
      expect(component.noUnsavedEditTooltip()).toEqual(t.output);
    });
  });

  it('should test setFromLocalStorage', () => {
    component.message = { id: 123 };
    const localStorageSpy = vi.spyOn(Storage.prototype, 'getItem').mockReturnValue(undefined);
    component['setFromLocalStorage']();
    expect(localStorageSpy).toHaveBeenCalledTimes(2);
    for (const storage of localStorageSpy.mock.contexts) expect(storage).toBe(localStorage);
  });

  [
    { input: { message: 'edit', tags: undefined }, output: { message: 'edit', tags: [] } },
    { input: { message: undefined, tags: '["edit"]' }, output: { message: 'old', tags: ['edit'] } },
    { input: { message: 'edit', tags: '["edit"]' }, output: { message: 'edit', tags: ['edit'] } },
    { input: { message: undefined, tags: undefined }, output: { message: 'old', tags: [] } },
  ].forEach((t, i) => {
    it(`should test loadLastUnsavedEdit ${i}`, () => {
      component.lastEdit = t.input;
      component.data = 'old';
      component.editor = {
        setData: vi.fn().mockName('component.editor.setData'),
      };
      component.loadLastUnsavedEdit();
      expect(component.data).toEqual(t.output.message);
      expect(component.tag).toEqual(t.output.tags);
    });
  });

  it('should test onChange', () => {
    component.message = { id: 123 };
    const editor = { getData: () => 'edit' } as ChangeEvent['editor'];
    const event = {} as ChangeEvent['event'];
    const localStorageSpy = vi.spyOn(Storage.prototype, 'setItem').mockReturnValue(undefined);
    component.onChange({ editor, event });
    expect(localStorageSpy).toHaveBeenCalledTimes(1);
    for (const storage of localStorageSpy.mock.contexts) expect(storage).toBe(localStorage);
    expect(localStorageSpy).toHaveBeenCalledWith('123_message', 'edit');
  });

  it('counts typing in a new entry as unsent', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const editor = { getData: () => '<p>Beam is back</p>' } as ChangeEvent['editor'];
    expect(component.hasUnsent()).toBe(false);
    component.onChange({ editor, event: {} as ChangeEvent['event'] });
    expect(component.hasUnsent()).toBe(true);
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });

  it('counts tags alone in a new entry as unsent', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    expect(component.hasUnsent()).toBe(false);
    component.updateTags(['shift']);
    expect(component.hasUnsent()).toBe(true);
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });

  it('should include edited tags when saving an entry', () => {
    component.notification = notificationMock;
    component.data = 'abc';
    component.tag = ['renamed-tag', 'new-tag'];

    const sendMessageSpy = vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);

    component['sendEditMessage']();

    expect(sendMessageSpy).toHaveBeenCalledTimes(1);
    expect(sendMessageSpy).toHaveBeenCalledWith({
      textcontent: 'abc',
      id: '6061d9a13587f37b851694d5',
      linkType: 'paragraph',
      files: [],
      tags: ['renamed-tag', 'new-tag'],
    });
  });
});

describe('AddContentComponent opened for editing', () => {
  beforeEach(async () =>
    configureTestingModule({
      snippet: { id: '123' },
      content: '<p>message</p>',
      originId: 'widget-1',
    }),
  );

  it('should give the editor the message content', () => {
    const fixture = TestBed.createComponent(AddContentComponent);
    fixture.detectChanges();

    expect(getEditorStub(fixture).data()).toBe('<p>message</p>');
  });
});

describe('AddContentComponent window lifecycle events', () => {
  beforeEach(async () => configureTestingModule({}));

  for (const eventName of ['beforeunload', 'unload']) {
    it(`should release the edit lock through the registered window ${eventName} listener`, () => {
      const eventManager = TestBed.inject(EventManager);
      const addEventListener = eventManager.addEventListener.bind(eventManager);
      const handlers = new Map<string, (event: Event) => unknown>();
      vi.spyOn(eventManager, 'addEventListener').mockImplementation(
        (target, name, handler, options) => {
          if (Object.is(target, window) && ['beforeunload', 'unload'].includes(name)) {
            // Capture Angular's bindings so each handler can be exercised directly.
            handlers.set(name, handler as (event: Event) => unknown);
            return () => {};
          }
          return addEventListener(target, name, handler, options);
        },
      );

      const fixture = TestBed.createComponent(AddContentComponent);
      try {
        fixture.detectChanges();
        const component = fixture.componentInstance;
        component.dialogTitle = 'Modify data snippet';
        const sendMessage = vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);

        expect(handlers.has(eventName)).toBe(true);
        handlers.get(eventName)?.(new Event(eventName));

        expect(component.notification.snippetType).toBe('edit');
        expect(component.notification.toDelete).toBe(true);
        expect(sendMessage).toHaveBeenCalledTimes(1);
      } finally {
        fixture.destroy();
      }
    });
  }
});

describe('AddContentComponent without a widget origin', () => {
  const referenceEntry = {
    ownerGroup: 'source-group',
    accessGroups: ['source-access'],
    isPrivate: false,
  };

  beforeEach(async () =>
    configureTestingModule({
      snippet: { id: 'standalone-entry' },
      content: '<p>Original content</p>',
      defaultTags: [],
      config: {},
      referenceEntry,
    }),
  );

  it('should save directly without broadcasting to widgets', () => {
    const fixture = TestBed.createComponent(AddContentComponent);
    fixture.detectChanges();

    const component = fixture.componentInstance;
    const service = TestBed.inject(AddContentService);
    const submitSpy = vi.mocked(service.submitContent);
    const changeMessageSpy = vi.mocked(service.changeMessage);
    submitSpy.mockClear();
    changeMessageSpy.mockClear();

    const message = {
      id: 'standalone-entry',
      textcontent: 'Updated content',
      linkType: LinkType.PARAGRAPH,
    };

    component.sendMessage(message);

    expect(submitSpy).toHaveBeenCalledTimes(1);
    expect(submitSpy).toHaveBeenCalledWith(message, referenceEntry);
    expect(changeMessageSpy).not.toHaveBeenCalled();
  });

  it('should send the edit lock and release it only once', () => {
    const fixture = TestBed.createComponent(AddContentComponent);
    fixture.detectChanges();

    const component = fixture.componentInstance;
    const service = TestBed.inject(AddContentService);
    const submitSpy = vi.mocked(service.submitContent);

    expect(submitSpy).toHaveBeenCalledTimes(1);
    expect(submitSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'standalone-entry',
        snippetType: 'edit',
        toDelete: false,
      }),
      referenceEntry,
    );

    submitSpy.mockClear();

    component.sendEditDelitionMessage();
    component.sendEditDelitionMessage();

    expect(submitSpy).toHaveBeenCalledTimes(1);
    expect(submitSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'standalone-entry',
        snippetType: 'edit',
        toDelete: true,
      }),
      referenceEntry,
    );
    expect(service.changeMessage).not.toHaveBeenCalled();
  });
});

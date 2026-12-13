import {
  Component,
  OnInit,
  Inject,
  inject,
  ElementRef,
  HostListener,
  OnDestroy,
  ViewChild,
  ChangeDetectionStrategy,
} from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialogRef,
  MatDialogTitle,
  MatDialogContent,
  MatDialogActions,
  MatDialogClose,
} from '@angular/material/dialog';
import { ClassicEditor } from '../ckeditor/editor';
import { AddContentService } from '../add-content.service';
import { ChangeStreamNotification } from '../changestreamnotification.model';
import { LinkType } from '@model/paragraphs';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { HttpClient } from '@angular/common/http';
import { CK5ImageUploadAdapter } from '../ckeditor/ck5-image-upload-adapter';
import { Basesnippets, Filecontainer } from '@model/basesnippets';
import { CKeditorConfig } from '../ckeditor/ckeditor-config';
import { entryContentFromEditorHtml } from '../../../entries/entry-content';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { CKEditorModule, ChangeEvent } from '@ckeditor/ckeditor5-angular';
import { TagEditorComponent } from '../tag-editor/tag-editor.component';
import { MatIcon } from '@angular/material/icon';
import { MatButton } from '@angular/material/button';
import { SendShortcutDirective } from 'src/app/core/directives/send-shortcut.directive';
import { localPart } from '@shared/format/people';

const QUOTED_BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, figcaption, td, th, div, br';
const BLOCK_END = '\u001f';

interface editorDataInput {
  snippet: ChangeStreamNotification;
  content: string;
  defaultTags: string[];
  config: any;
  originId?: string;
  referenceEntry?: ChangeStreamNotification;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-add-content',
  templateUrl: './add-content.component.html',
  styleUrls: ['./add-content.component.scss'],
  host: { class: 'sl-sheet' },
  imports: [
    MatDialogTitle,
    CdkScrollable,
    MatDialogContent,
    CKEditorModule,
    TagEditorComponent,
    SendShortcutDirective,
    MatDialogActions,
    MatButton,
    MatIcon,
    MatDialogClose,
  ],
})
export class AddContentComponent implements OnInit, OnDestroy {
  public Editor = ClassicEditor;
  public editorConfig: any = { ...CKeditorConfig };

  @ViewChild('sendButton', { read: ElementRef }) sendButton: ElementRef<HTMLButtonElement>;
  @ViewChild(TagEditorComponent) tagEditor: TagEditorComponent;

  data: any = '';
  initialData = '';
  message: any;
  notification: ChangeStreamNotification = {};
  liveFeedback: boolean;
  private sent = false;
  addButtonLabel: string;
  dialogTitle: string;

  modifiedMetadata = false;
  metadataPanelExpanded = false;
  tag: string[] = [];
  defaultTags: string[] = [];
  subsnippets: Basesnippets[] = [];
  contentChanged: boolean = false;
  initialized: boolean = false;
  config: any = [];
  originId: string;
  private referenceEntry: ChangeStreamNotification;
  editor: any;
  lastEdit: { message?: string; tags?: string } = {};
  private readonly dialog = inject(MatDialogRef<AddContentComponent>);
  private expiry?: ReturnType<typeof setTimeout>;
  private editCleanupPublished = false;
  private hasStoredEdit = false;
  quoted: { author: string; text: string } | null = null;

  constructor(
    private dataService: AddContentService,
    @Inject(MAT_DIALOG_DATA) data: editorDataInput,
    private logbookInfo: LogbookInfoService,
    private httpClient: HttpClient,
  ) {
    this.editorConfig['autosave'] = {
      save: (editor) => {
        return this.editorChange(editor);
      },
      waitingTime: 5000,
    };
    if (data != null) {
      this.message = data.snippet;
      this.config = data.config;
      this.originId = data.originId;
      this.referenceEntry = data.referenceEntry;
      this.data = typeof data.content == 'undefined' ? '' : data.content;
      if (typeof data.defaultTags != 'undefined') {
        this.tag = data.defaultTags;
      }
      this.defaultTags = data.defaultTags;
      this.initialized = true;
    }
  }

  ngOnInit(): void {
    this.setupComponent();
    // The editor only takes its content once: feeding later changes back into
    // it would reload the whole document, resetting the cursor and any drag.
    this.initialData = this.data;
    this.editorConfig.placeholder = this.placeholder;
  }

  get heading(): string {
    switch (this.dialogTitle) {
      case 'Add data snippet':
        return 'New entry';
      case 'Modify data snippet':
        return 'Edit entry';
      default:
        return this.dialogTitle;
    }
  }

  get actionLabel(): string {
    switch (this.dialogTitle) {
      case 'Add data snippet':
        return 'Add entry';
      case 'Modify data snippet':
        return 'Save changes';
      case 'Reply':
        return 'Send reply';
      case 'Add comment':
        return 'Add comment';
      default:
        return this.addButtonLabel;
    }
  }

  private get placeholder(): string {
    switch (this.dialogTitle) {
      case 'Reply':
        return 'Write a reply…';
      case 'Add comment':
        return 'Write a comment…';
      default:
        return 'Write a new entry…';
    }
  }

  get canRestore(): boolean {
    return this.hasStoredEdit && !this.noUnsavedEditTooltip();
  }

  setupComponent() {
    if (!this.message) {
      this.data = '';
      this.liveFeedback = false;
      this.addButtonLabel = 'Add';
      this.dialogTitle = 'Add data snippet';
      if (this.logbookInfo.logbookInfo == null) {
        console.error('Cannot initialize entry content without a logbook');
      } else {
        this.notification.parentId = this.logbookInfo.logbookInfo.id;
      }
      this.notification.linkType = LinkType.PARAGRAPH;
      return;
    }

    if (this.message.id) {
      this.notification = { ...this.message };
      this.setFromLocalStorage();
      this.notification.snippetType = 'edit';
      this.notification.toDelete = false;
      this.liveFeedback = false;
      this.addButtonLabel = 'Done';
      this.dialogTitle = 'Modify data snippet';
      return this.sendMessage();
    }
    if (this.message.parentId) {
      this.data = '';
      this.liveFeedback = false;
      this.addButtonLabel = 'Add';
      this.notification.parentId = this.message.parentId;

      if (this.message.linkType == LinkType.QUOTE) {
        this.dialogTitle = 'Reply';
        this.notification.linkType = LinkType.QUOTE;
        this.quoted = this.describeQuoted(this.message.subsnippets?.[0]);
        this.notification.subsnippets = JSON.parse(JSON.stringify(this.message.subsnippets));
        this.prepareSubsnippetsQuoteContainer();
      } else {
        this.dialogTitle = 'Add comment';
        this.notification.linkType = LinkType.COMMENT;
      }
    }
    return;
  }

  private describeQuoted(source?: Basesnippets & { textcontent?: string }) {
    if (!source) return null;
    const body = new DOMParser().parseFromString(source.textcontent ?? '', 'text/html').body;
    for (const block of Array.from(body.querySelectorAll(QUOTED_BLOCKS))) block.after(BLOCK_END);
    let text = '';
    for (const raw of (body.textContent ?? '').split(BLOCK_END)) {
      const part = raw.replace(/\s+/g, ' ').trim();
      if (!part) continue;
      text += text ? (/[.,:;!?…]$/.test(text) ? ' ' : ' · ') + part : part;
    }
    return { author: localPart(source.createdBy), text };
  }

  private setFromLocalStorage() {
    const messageId = this.message.id;
    const message = localStorage.getItem(`${messageId}_message`);
    const tags = localStorage.getItem(`${messageId}_tags`);
    this.hasStoredEdit = message != null || tags != null;
    this.lastEdit = {
      message: message ?? this.data,
      tags: tags ?? JSON.stringify(this.tag),
    };
  }

  onEditorReady(editor: any) {
    editor.ui
      .getEditableElement()
      .parentElement.insertBefore(editor.ui.view.toolbar.element, editor.ui.getEditableElement());
    editor.plugins.get('FileRepository').createUploadAdapter = (loader) => {
      return new CK5ImageUploadAdapter(loader, this.httpClient);
    };
    editor.editing.view.focus();
    this.editor = editor;
  }

  send() {
    this.sendButton.nativeElement.click();
  }

  addContent($event: any) {
    this.tagEditor?.addTyped();
    if (this.liveFeedback || this.sent) {
      return;
    }
    // The dialog takes a moment to close and still answers a second press meanwhile.
    this.sent = true;

    if (this.editor != undefined) {
      this.data = this.editor.getData();
    }
    if (this.notification.snippetType === 'edit' && this.contentChanged)
      this.notification.snippetType = 'paragraph';
    localStorage.removeItem(`${this.message?.id}_message`);
    localStorage.removeItem(`${this.message?.id}_tags`);
    if (this.dialogTitle === 'Modify data snippet') return this.sendEditMessage();
    this.prepareMessage(this.data);
    this.sendMessage();
  }

  private sendEditMessage() {
    const content = entryContentFromEditorHtml(this.data, this.knownFiles(), document.baseURI);
    // No null check: for empty editor HTML this throws, and no edit is sent.
    const notification: ChangeStreamNotification = {
      linkType: LinkType.PARAGRAPH,
      textcontent: content.textcontent,
      files: content.files,
      tags: [...this.tag],
    };
    notification.id = this.notification.id;
    this.sendMessage(notification);
  }

  onChange({ editor }: ChangeEvent) {
    if (!editor) return;
    localStorage.setItem(`${this.message.id}_message`, editor.getData());
    this.contentChanged = true;
  }

  editorChange(editor: any): any {
    if (this.initialized) {
      if (typeof editor != 'undefined') {
        const data = editor.getData();
        this.changeChain(data);
      }
    }
  }

  changeChain(data: any = null) {
    if (data) this.data = data;
    if (this.notification.snippetType === 'edit' && !this.editCleanupPublished) this.sendMessage();
  }

  prepareSubsnippetsQuoteContainer() {
    delete this.notification.subsnippets[0]?.id;
    delete this.notification.subsnippets[0]?.parentId;
    delete this.notification.subsnippets[0]?.updatedAt;
    delete this.notification.subsnippets[0]?.updatedBy;
    delete this.notification.subsnippets[0]?.createdAt;
    delete this.notification.subsnippets[0]?.createdBy;
    delete this.notification.subsnippets[0]?.defaultOrder;
    delete this.notification.subsnippets[0]?.subsnippets;

    this.notification.subsnippets[0].linkType = LinkType.QUOTE;
  }

  prepareMessage(data: string) {
    const content = entryContentFromEditorHtml(data, this.knownFiles(), document.baseURI);
    if (content != null) {
      this.notification.textcontent = content.textcontent;
      this.notification.files = content.files;
      this.notification.tags = this.tag;
    } else {
      this.notification.textcontent = '';
    }

    if (this.notification.linkType == LinkType.QUOTE) {
      // send paragraph and subsnippet (that is a copy of the reference);
      this.notification.linkType = LinkType.PARAGRAPH;
    }
  }

  /**
   * The files the editor HTML may refer to: the entry's saved files and the
   * files attached in the editor. Read the attachments when the content is
   * sent: the editor adds a file after it inserts the file's link, so a copy
   * taken on a change event can miss the newest file.
   */
  private knownFiles(): Filecontainer[] {
    return [...(this.message?.files ?? []), ...(this.editor?.fileAttachments ?? [])];
  }

  sendMessage(message: ChangeStreamNotification = undefined) {
    const notification = message ?? this.notification;
    // The dialog can outlive a virtual row during a feed refresh.
    if (notification.snippetType === 'edit') {
      clearTimeout(this.expiry);
      if (!notification.toDelete && !this.editCleanupPublished)
        this.expiry = setTimeout(() => this.dialog.close(), 300_000);
    }

    if (this.originId) {
      this.dataService.changeMessage(notification, this.originId);
      return;
    }

    if (this.referenceEntry) {
      return this.dataService.submitContent(notification, this.referenceEntry);
    }
  }

  loadLastUnsavedEdit() {
    if (this.lastEdit.message) {
      this.editor.setData(this.lastEdit.message);
      this.data = this.lastEdit.message;
    }
    if (this.lastEdit.tags) this.tag = JSON.parse(this.lastEdit.tags);
    this.hasStoredEdit = false;
  }

  updateTags(tags: string[]) {
    this.tag = tags;
    this.contentChanged = true;
    localStorage.setItem(`${this.message.id}_tags`, JSON.stringify(tags));
    this.changeChain();
  }

  toggleMetadataPanel() {
    this.metadataPanelExpanded = !this.metadataPanelExpanded;
  }

  noUnsavedEditTooltip() {
    if (this.lastEdit.message === this.data && this.lastEdit.tags === JSON.stringify(this.tag))
      return 'No unsaved edit in current session';
  }

  ngOnDestroy(): void {
    this.sendEditDelitionMessage();
  }

  sendEditDelitionMessage() {
    if (this.dialogTitle !== 'Modify data snippet' || this.editCleanupPublished) return;
    this.editCleanupPublished = true;
    this.notification.snippetType = 'edit';
    this.notification.toDelete = true;
    this.sendMessage();
  }

  @HostListener('window:beforeunload')
  @HostListener('window:unload')
  onUnload() {
    this.sendEditDelitionMessage();
  }
}

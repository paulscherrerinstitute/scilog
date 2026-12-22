import { EditMarker } from '@model/edits';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, from, takeUntil, timer } from 'rxjs';
import isEqual from 'lodash/isEqual';
import { QuoteSaveError } from '@shared/remote-data.service';
import {
  Component,
  ChangeDetectorRef,
  computed,
  inject,
  DestroyRef,
  signal,
  OnInit,
  Inject,
  ElementRef,
  HostListener,
  OnDestroy,
  ViewChild,
} from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialogRef,
  MatDialogState,
  MatDialogTitle,
  MatDialogContent,
  MatDialogActions,
} from '@angular/material/dialog';
import { ClassicEditor, FileAttachment } from '../ckeditor/editor';
import { AddContentService, EditLockLostError } from '../add-content.service';
import { ChangeStreamNotification } from '../changestreamnotification.model';
import { WidgetItemConfig } from '@model/config';
import { LinkType } from '@model/paragraphs';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { configureImageUploads } from '../ckeditor/image-uploads';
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

const EDITOR_LABELS = {
  create: { heading: 'New entry', action: 'Add entry', placeholder: 'Write a new entry…' },
  edit: { heading: 'Edit entry', action: 'Save changes', placeholder: 'Write a new entry…' },
  reply: { heading: 'Reply', action: 'Send reply', placeholder: 'Write a reply…' },
  comment: { heading: 'Add comment', action: 'Add comment', placeholder: 'Write a comment…' },
};

type EditorMode = keyof typeof EDITOR_LABELS;
type SaveState =
  | { status: 'idle' | 'saving' | 'failed' | 'saved' | 'conflict' }
  | { status: 'quotePending'; retry: () => Promise<void> };

/** What a new entry holds before it is sent: the editor's HTML, its attached files and tags. */
export interface EntryDraft {
  content: string;
  files: FileAttachment[];
  tags: string[];
}

interface EditorDataInput {
  snippet?: ChangeStreamNotification;
  /** For a new entry: the draft it starts from. */
  content?: string;
  files?: FileAttachment[];
  defaultTags?: string[];
  config: WidgetItemConfig;
  originId?: string;
  referenceEntry?: ChangeStreamNotification;
}

@Component({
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
  ],
})
export class AddContentComponent implements OnInit, OnDestroy {
  public Editor = ClassicEditor;
  public editorConfig: any = { ...CKeditorConfig };

  @ViewChild('sendButton', { read: ElementRef }) sendButton: ElementRef<HTMLButtonElement>;
  @ViewChild(TagEditorComponent) tagEditor: TagEditorComponent;

  data = '';
  initialData = '';
  private originalEditorHtml?: string;
  message?: ChangeStreamNotification;
  notification: ChangeStreamNotification = {};
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly dialog = inject(MatDialogRef<AddContentComponent>);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly saveState = signal<SaveState>({ status: 'idle' });
  protected readonly status = computed(() => this.saveState().status);
  protected readonly blocked = computed(
    () => this.status() === 'saving' || this.status() === 'saved',
  );
  protected mode: EditorMode = 'create';

  tag: string[] = [];
  config: WidgetItemConfig;
  originId: string;
  private referenceEntry: ChangeStreamNotification;
  private files: FileAttachment[];
  protected readonly uploading = signal(false);
  private readonly draftImages = new Map<string, File>();
  editor: any;
  lastEdit: { message?: string; tags?: string } = {};
  private expiresAt = 0;
  // Suppress heartbeats and releases until the post-renewal read proves ownership.
  private renewal?: Partial<EditMarker>;
  private heartbeat?: Promise<void>;
  private heartbeatDeadline = 0;
  private expiry?: ReturnType<typeof setTimeout>;
  private editEnded = false;
  private hasStoredEdit = false;
  quoted: { author: string; text: string } | null = null;

  constructor(
    private dataService: AddContentService,
    @Inject(MAT_DIALOG_DATA) data: EditorDataInput,
    private logbookInfo: LogbookInfoService,
  ) {
    this.editorConfig['autosave'] = {
      save: async (editor: ClassicEditor): Promise<void> => this.changeChain(editor.getData()),
      waitingTime: 5000,
    };
    this.message = data?.snippet;
    this.config = data?.config;
    this.originId = data?.originId;
    this.referenceEntry = data?.referenceEntry;
    this.data = data?.content ?? '';
    this.files = data?.files ?? [];
    this.tag = [...(data?.defaultTags ?? [])];
  }

  ngOnInit(): void {
    this.setupComponent();
    // The editor only takes its content once: feeding later changes back into
    // it would reload the whole document, resetting the cursor and any drag.
    this.initialData = this.data;
    this.editorConfig.placeholder = this.labels.placeholder;
  }

  protected get labels(): (typeof EDITOR_LABELS)[EditorMode] {
    return EDITOR_LABELS[this.mode];
  }

  get canRestore(): boolean {
    return (
      this.hasStoredEdit &&
      (this.lastEdit.message !== this.data || this.lastEdit.tags !== JSON.stringify(this.tag))
    );
  }

  /** Initialize the draft and acquire a lock for existing entries. */
  setupComponent(): void {
    if (!this.message) {
      this.mode = 'create';
      if (this.logbookInfo.logbookInfo == null) {
        console.error('Cannot initialize entry content without a logbook');
      } else {
        this.notification.parentId =
          this.config?.filter?.targetId ?? this.logbookInfo.logbookInfo.id;
      }
      this.notification.linkType = LinkType.PARAGRAPH;
      return;
    }

    if (this.message.id) {
      this.notification = { ...this.message };
      this.setFromLocalStorage();
      this.notification.snippetType = 'edit';
      this.notification.toDelete = false;
      this.mode = 'edit';
      this.renewLock();
      return;
    }
    if (this.message.parentId) {
      this.data = '';
      this.notification.parentId = this.message.parentId;

      if (this.message.linkType == LinkType.QUOTE) {
        this.mode = 'reply';
        this.notification.linkType = LinkType.QUOTE;
        this.quoted = this.describeQuoted(this.message.subsnippets?.[0]);
        this.notification.subsnippets = structuredClone(this.message.subsnippets);
        this.prepareSubsnippetsQuoteContainer();
      } else {
        this.mode = 'comment';
        this.notification.linkType = LinkType.COMMENT;
      }
    }
  }

  private describeQuoted(
    source?: Basesnippets & { textcontent?: string },
  ): { author: string; text: string } | null {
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

  private setFromLocalStorage(): void {
    const messageId = this.message.id;
    const message = localStorage.getItem(`${messageId}_message`);
    const tags = localStorage.getItem(`${messageId}_tags`);
    this.hasStoredEdit = message != null || tags != null;
    this.lastEdit = {
      message: message ?? this.data,
      tags: tags ?? JSON.stringify(this.tag),
    };
  }

  onEditorReady(editor: ClassicEditor): void {
    editor.ui
      .getEditableElement()
      .parentElement.insertBefore(editor.ui.view.toolbar.element, editor.ui.getEditableElement());
    configureImageUploads(editor, this.uploading);
    if (this.mode === 'create' && this.initialData) {
      editor.fileAttachments = [...this.files];
      editor.model.change((writer) => writer.setSelection(editor.model.document.getRoot(), 'end'));
    }
    editor.editing.view.focus();
    this.editor = editor;
    if (this.mode === 'edit') this.originalEditorHtml ??= editor.getData();
  }

  send(): void {
    this.sendButton.nativeElement.click();
  }

  /** Close without saving. A new entry hands what it holds back to whoever opened it. */
  cancel(): void {
    if (this.mode !== 'create') {
      this.dialog.close();
      return;
    }
    this.tagEditor?.addTyped();
    const draft: EntryDraft = {
      content: this.editor?.getData() ?? this.data,
      files: [...(this.editor?.fileAttachments ?? this.files)],
      tags: [...this.tag],
    };
    this.dialog.close(draft);
  }

  /** Keep the draft open until its originating widget confirms the write. */
  async addContent(_event: unknown): Promise<void> {
    if (this.blocked() || this.uploading() || this.destroyRef.destroyed) return;
    const state = this.saveState();
    if (state.status === 'conflict') return;
    this.saveState.set({ status: 'saving' });
    const previous = this.dialog.disableClose;
    this.dialog.disableClose = true;
    const id = this.message?.id;
    const draftKeys = id ? [id + '_message', id + '_tags'] : [];
    let stored: (string | null)[];
    try {
      if (state.status !== 'quotePending') this.tagEditor?.addTyped();
      stored = draftKeys.map((key) => localStorage.getItem(key));
      if (state.status === 'quotePending') {
        await state.retry();
      } else {
        if (this.editor) this.data = this.editor.getData();
        const editing = this.mode === 'edit';
        if (editing && Date.now() >= this.expiresAt && !(await this.resumeEdit())) return;
        if (editing && this.renewal) {
          const current = await this.dataService.canResumeEdit(this.message, this.renewal);
          if (this.editEnded) return;
          if (!current) {
            clearTimeout(this.expiry);
            this.saveState.set({ status: 'conflict' });
            return;
          }
          if (Date.now() >= this.expiresAt) throw new Error('Edit lock expired');
          this.renewal = undefined;
        }
        if (!editing) this.prepareMessage(this.data);
        const saved = await (editing ? this.sendEditMessage() : this.sendMessage());
        if (saved === false) throw new Error('Editor owner no longer available');
      }
      this.saveState.set({ status: 'saved' });
    } catch (error) {
      // A failed retry still owns the saved reply, even for a plain HTTP error.
      if (state.status === 'quotePending') this.saveState.set(state);
      else if (error instanceof QuoteSaveError)
        this.saveState.set({ status: 'quotePending', retry: error.retry });
      else {
        if (error instanceof EditLockLostError) {
          clearTimeout(this.expiry);
          this.expiresAt = 0;
        }
        this.saveState.set({ status: 'failed' });
        this.changeChain();
      }
      return;
    } finally {
      this.dialog.disableClose = previous;
    }
    if (this.destroyRef.destroyed) return;
    try {
      if (draftKeys.every((key, i) => localStorage.getItem(key) === stored[i])) {
        for (const key of draftKeys) localStorage.removeItem(key);
      }
    } catch (error) {
      console.warn('Entry saved but the local draft could not be cleared', error);
    }
    this.dialog.close(true);
  }

  private sendEditMessage(): Promise<void | boolean | EditMarker> {
    const content = entryContentFromEditorHtml(
      this.data,
      this.knownFiles(),
      document.baseURI,
      this.draftImages,
    );
    if (!content) throw new Error('Missing editor content');
    const notification: ChangeStreamNotification = {
      linkType: LinkType.PARAGRAPH,
      textcontent: content.textcontent,
      files: content.files,
      tags: [...this.tag],
    };
    notification.id = this.notification.id;
    this.scheduleEditTimeout();
    return this.sendMessage(notification);
  }

  onChange({ editor }: ChangeEvent): void {
    if (!editor) return;
    if (this.message?.id) localStorage.setItem(`${this.message.id}_message`, editor.getData());
  }

  /** Refresh the edit lock when CKEditor autosaves or tags change. */
  changeChain(data?: string): void {
    if (data !== undefined) {
      this.data = data;
      this.changeDetector.markForCheck();
    }
    if (this.mode === 'edit' && !this.renewal && Date.now() < this.expiresAt) this.renewLock();
  }

  prepareSubsnippetsQuoteContainer(): void {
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

  prepareMessage(data: string): void {
    const content = entryContentFromEditorHtml(
      data,
      this.knownFiles(),
      document.baseURI,
      this.draftImages,
    );
    this.notification.textcontent = content?.textcontent ?? '';
    this.notification.files = content?.files ?? [];
    this.notification.tags = [...this.tag];
    if (this.mode === 'reply') this.notification.linkType = LinkType.PARAGRAPH;
  }

  /**
   * The files the editor HTML may refer to: the entry's saved files and the
   * files attached in the editor. Read the attachments when the content is
   * sent: the editor adds a file after it inserts the file's link, so a copy
   * taken on a change event can miss the newest file.
   */
  private knownFiles(): Filecontainer[] {
    return [...(this.message?.files ?? []), ...(this.editor?.fileAttachments ?? this.files)];
  }

  private async resumeEdit(): Promise<boolean> {
    const pending = this.heartbeat;
    await pending;
    if (this.editEnded) return false;
    if (Date.now() < this.expiresAt) return true;
    if (pending && Date.now() >= this.heartbeatDeadline) throw new Error('Edit lock timed out');
    const unchanged = await this.dataService.canResumeEdit(this.message);
    if (this.editEnded) return false;
    if (!unchanged) {
      this.saveState.set({ status: 'conflict' });
      return false;
    }
    this.renewal = {};
    await this.renewLock();
    if (this.editEnded) return false;
    if (Date.now() >= this.expiresAt) throw new Error('Could not renew edit lock');
    return true;
  }

  private renewLock(): Promise<void> {
    if (this.heartbeat) return this.heartbeat;
    if (this.editEnded) return Promise.resolve();
    const started = Date.now();
    this.heartbeatDeadline = started < this.expiresAt ? this.expiresAt : started + 300_000;
    const response = from(this.sendMessage()).pipe(
      takeUntil(timer(this.heartbeatDeadline - started)),
      takeUntilDestroyed(this.destroyRef),
    );
    this.heartbeat = firstValueFrom(response, { defaultValue: false })
      .then((sent) => {
        if (sent !== false && !this.editEnded) {
          // A late acknowledgement cannot establish continuous ownership across a gap.
          if (Date.now() >= this.heartbeatDeadline) return;
          if (this.renewal) {
            if (typeof sent !== 'object' || !sent?.markerId) return;
            this.renewal = sent;
          }
          this.expiresAt = started + 300_000;
          this.scheduleEditTimeout();
        }
      })
      .finally(() => (this.heartbeat = undefined));
    return this.heartbeat;
  }

  private hasUnsavedEdit(): boolean {
    return (
      this.uploading() ||
      !!this.editor?.fileAttachments?.length ||
      !!this.tagEditor?.tagsCtrl?.dirty ||
      !isEqual(this.tag, this.message?.tags ?? []) ||
      (this.editor?.getData() ?? this.data) !== (this.originalEditorHtml ?? this.initialData)
    );
  }

  private scheduleEditTimeout(): void {
    clearTimeout(this.expiry);
    if (this.editEnded) return;
    const saving = this.status() === 'saving';
    this.expiry = setTimeout(
      () => {
        if (this.status() === 'saving') this.changeChain();
        else if (this.status() === 'idle' && !this.hasUnsavedEdit()) this.dialog.close();
      },
      Math.max(0, this.expiresAt - (saving ? 60_000 : 0) - Date.now()),
    );
  }

  /** Route a snapshot to its widget, or use the standalone entry permissions. */
  async sendMessage(message?: ChangeStreamNotification): Promise<void | boolean | EditMarker> {
    const notification = message ?? this.notification;
    try {
      const snapshot = structuredClone(notification);
      // File bytes are immutable. Keep their identity for retries of this draft.
      snapshot.files?.forEach((file, index) => {
        if (file.file) file.file = notification.files[index].file;
      });
      let reference =
        this.mode === 'edit' && message?.id && (this.originId || this.referenceEntry)
          ? {
              ...this.referenceEntry,
              canPatch: () =>
                !this.editEnded &&
                this.dialog.getState() === MatDialogState.OPEN &&
                Date.now() < this.expiresAt,
            }
          : this.referenceEntry;
      if (reference && notification.snippetType === 'edit' && !notification.toDelete)
        reference = { ...reference, lockExpiresAt: this.heartbeatDeadline };
      if (this.originId)
        return await this.dataService.changeMessage(snapshot, this.originId, reference);
      if (reference) return await this.dataService.submitContent(snapshot, reference);
      return false;
    } catch (error) {
      if (notification.snippetType !== 'edit') throw error;
      console.error('Could not update the edit lock', error);
      return false;
    }
  }

  loadLastUnsavedEdit(): void {
    if (this.lastEdit.message) {
      this.editor.setData(this.lastEdit.message);
      this.data = this.lastEdit.message;
    }
    if (this.lastEdit.tags) this.tag = JSON.parse(this.lastEdit.tags);
    this.hasStoredEdit = false;
  }

  updateTags(tags: string[]): void {
    this.tag = tags;
    if (this.message?.id) localStorage.setItem(`${this.message.id}_tags`, JSON.stringify(tags));
    this.changeChain();
  }

  ngOnDestroy(): void {
    this.releaseEditLock();
  }

  /** Release the edit lock once across widget teardown and window lifecycle events. */
  releaseEditLock(departing = false): void {
    if (this.mode !== 'edit' || this.editEnded) return;
    this.editEnded = true;
    clearTimeout(this.expiry);
    // Releasing an unverified lock could clear another editor's marker.
    if (this.renewal) return;
    if (Date.now() >= (this.heartbeat ? this.heartbeatDeadline : this.expiresAt)) return;
    if (departing) this.dataService.detachPendingHeartbeat(this.notification.id);
    this.notification.snippetType = 'edit';
    this.notification.toDelete = true;
    this.sendMessage();
  }

  /** Only release on committed navigation. A cancelled beforeunload keeps the editor active. */
  @HostListener('window:pagehide', ['$event'])
  onPageHide(event: PageTransitionEvent): void {
    if (this.mode !== 'edit' || this.editEnded) return;
    this.releaseEditLock(true);
    // A cached page must not restore an editor whose lock was released.
    if (event.persisted) this.dialog.close();
  }
}

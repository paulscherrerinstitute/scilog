import { EditMarker } from '@model/edits';
import { DashboardState } from '@shared/dashboard-state';
import { LogbookFeed, matchesFeed } from '../../core/logbook-feed';
import {
  Component,
  inject,
  signal,
  afterRenderEffect,
  ElementRef,
  HostListener,
  Input,
  OnInit,
  OnChanges,
  SimpleChanges,
  QueryList,
  ViewChild,
  ViewChildren,
  AfterViewInit,
  OnDestroy,
} from '@angular/core';

import { ChangeStreamNotification } from '@shared/changestreamnotification.model';
import { AddContentComponent } from '@shared/add-content/add-content.component';
import { AddContentService } from '@shared/add-content.service';
import { MatDialogConfig, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { v4 as uuid } from 'uuid';
import { Filecontainer } from '@model/basesnippets';
import { SnippetComponent } from '@shared/snippet/snippet.component';
import { LogbookInfoService } from '@shared/logbook-info.service';
import {
  firstValueFrom,
  fromEvent,
  takeUntil,
  Subject,
  Subscription,
  catchError,
  EMPTY,
} from 'rxjs';
import { ClassicEditor } from '@shared/ckeditor/editor';
import { configureImageUploads } from '@shared/ckeditor/image-uploads';
import { entryContentFromEditorHtml } from '../../../entries/entry-content';

import { TagEditorComponent } from '@shared/tag-editor/tag-editor.component';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { Hotkeys } from '@shared/hotkeys.service';
import { WidgetItemConfig } from '@model/config';
import { CKeditorConfig } from '@shared/ckeditor/ckeditor-config';
import { isDescending, LogbookScrollService } from '@shared/logbook-scroll.service';
import { ScrollToElementService } from '@shared/scroll-to-element.service';
import { LinkType } from 'src/app/core/model/paragraphs';
import { ResizedDirective } from '../../../core/directives/resized.directive';
import {
  SendShortcutDirective,
  sendKeys,
  sendKeysLabel,
} from '../../../core/directives/send-shortcut.directive';
import { UiScrollModule } from 'ngx-ui-scroll';
import { SnippetComponent as SnippetComponent_1 } from '../../core/snippet/snippet.component';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { CKEditorModule, CKEditorComponent } from '@ckeditor/ckeditor5-angular';
import { TagEditorComponent as TagEditorComponent_1 } from '../../core/tag-editor/tag-editor.component';

@Component({
  selector: 'app-logbook-item',
  templateUrl: './logbook-item.component.html',
  styleUrls: ['./logbook-item.component.scss'],
  providers: [LogbookScrollService, LogbookFeed],
  imports: [
    ResizedDirective,
    SendShortcutDirective,
    UiScrollModule,
    SnippetComponent_1,
    MatButton,
    MatIconButton,
    MatIcon,
    MatTooltip,
    CKEditorModule,
    TagEditorComponent_1,
  ],
})
export class LogbookItemComponent implements OnChanges, OnInit, AfterViewInit, OnDestroy {
  @Input() widgetId?: string;
  @Input()
  config: WidgetItemConfig;

  readonly originId = uuid();

  subscriptions: Subscription[] = [];

  private readonly cancelIndex = new Subject<void>();

  dataService: Subscription = null;

  private destroyed = false;
  readonly mobile = inject(DashboardState).mobile;

  tag: string[] = [];

  autoScrollFraction = 0.4; // fraction of viewport height (==clientHeight) in which auto scrolling is enabled
  messagesEnabled = false;

  _snippetHeightRef = 0;
  _editorHeightRef = 0;

  forceScrollToEnd = false;

  get isDescending(): boolean {
    return isDescending(this.config);
  }

  get isReadOnly(): boolean {
    return !!this.config?.general?.readonly;
  }

  readonly sendHint = `Send · ${sendKeysLabel()}`;

  @ViewChildren(SnippetComponent) childSnippets: QueryList<SnippetComponent>;

  @ViewChild('snippetContainer', { static: true }) snippetContainerRef: ElementRef;
  @ViewChild('editor') editorRef: ElementRef;
  @ViewChild('contentEditor') editorContentRef: CKEditorComponent;
  @ViewChild('tagEditor') tagEditorRef: TagEditorComponent;

  public Editor = ClassicEditor;
  public editorConfig = CKeditorConfig;
  dataEditor: any;

  constructor(
    private data: AddContentService,
    readonly feed: LogbookFeed,
    public dialog: MatDialog,
    public logbookInfo: LogbookInfoService,
    private logbookItemDataService: LogbookItemDataService,
    private hotkeys: Hotkeys,
    public logbookScrollService: LogbookScrollService,
    private scrollToElementService: ScrollToElementService,
  ) {
    afterRenderEffect({
      read: () => {
        if (this.feed.count()) this.measureScrollPosition();
        else this.showNewest.set(false);
      },
    });
    this.subscriptions.push(
      this.hotkeys
        .addShortcut({
          keys: 'control.shift.n',
          description: { label: 'Write a new entry', group: 'Logbook' },
        })
        .subscribe(() => {
          this.setFocusToEditor();
        }),
    );
    this.subscriptions.push(
      this.hotkeys.listShortcut(sendKeys(), { label: 'Send the entry', group: 'Logbook' }),
    );
    this.subscriptions.push(
      this.hotkeys
        .addShortcut({
          keys: 'shift.alt.enter',
          description: { label: 'Send it as a message', group: 'Logbook' },
        })
        .subscribe(() => {
          this.addMessage();
        }),
    );
  }

  ngOnInit(): void {
    this.logbookScrollService.containerRef = this.snippetContainerRef;

    this.dataService?.unsubscribe();
    this.dataService = this.data.handleMessages(this.originId, (message) =>
      this.submitContent(message),
    );

    this.subscriptions.push(
      this.feed.inserted.subscribe((position) => {
        if (position === 'outside') {
          if (this.forceScrollToEnd) {
            this.cancelSearchJump();
            void this.scrollTo(this.isDescending ? 'start' : 'end');
          }
          return;
        }
        if (
          position === 'end' &&
          !this.forceScrollToEnd &&
          !this.isAt('end', this.autoScrollFraction)
        )
          return;
        const request = this.searchJumpRequest;
        this.forceScrollToEnd = false;
        requestAnimationFrame(() => {
          if (!this.destroyed && request === this.searchJumpRequest) this.scrollWindowTo(position);
        });
      }),
    );

    this.scrollToElement();
  }

  private searchJumpRequest = 0;
  private initialFeed?: Promise<void>;
  private staysAtEnd = false;

  private scrollToElement() {
    this.subscriptions.push(
      this.scrollToElementService.$selectedItem.subscribe(async (selection) => {
        const request = ++this.searchJumpRequest;
        this.cancelIndex.next();
        const config = this.config;
        const id = selection?.event?.id;
        if (
          typeof id !== 'string' ||
          (selection.widgetId
            ? this.widgetId !== selection.widgetId
            : config?.general?.title !== selection.config?.general?.title)
        ) {
          return;
        }

        this.forceScrollToEnd = false;
        this.staysAtEnd = false;
        this.logbookScrollService.clearSearchAnchor();
        const index = await firstValueFrom(
          this.logbookItemDataService.getIndex$(id, config).pipe(
            takeUntil(this.cancelIndex),
            catchError(() => EMPTY),
          ),
          { defaultValue: -1 },
        );
        if (request !== this.searchJumpRequest || !(index >= 0)) return;
        // A phone search can mount a feed. Its initial placement must finish before the jump.
        await this.initialFeed;
        if (request !== this.searchJumpRequest || this.feed.error()) return;
        await this.goToSnippetIndex(index, () => request === this.searchJumpRequest);
        if (request === this.searchJumpRequest) {
          await this.logbookScrollService.anchorSearchResult(id);
        }
      }),
    );
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes.config) this.initializeView(this.config);
  }

  private initializeView(config: WidgetItemConfig): void {
    this.cancelSearchJump();
    this.draftImages.clear();
    this.sendError.set(null);
    this.staysAtEnd = !!config && !this.isDescending;
    this.initialFeed = this.feed.initialize(config);
  }

  /** Reinitialize the viewport only when setup failed before live updates started. */
  retryFeed(): void {
    if (this.feed.live) this.feed.retry();
    else this.initializeView(this.config);
  }

  private async scrollTo(position: 'end' | 'start') {
    const request = this.searchJumpRequest;
    let positionIndex = 0;
    if (position === 'end') {
      this.forceScrollToEnd = false;
      positionIndex =
        (await firstValueFrom(this.logbookItemDataService.getCount$(this.config))).count - 1;
    }
    if (request !== this.searchJumpRequest) return;
    await this.logbookScrollService.goToSnippetIndex(positionIndex);
    if (request !== this.searchJumpRequest) return;
    this.logbookScrollService.datasource.adapter.relax(() => {
      setTimeout(() => {
        if (request === this.searchJumpRequest) this.scrollWindowTo(position);
      }, 50);
    });
  }

  private scrollWindowTo(position: 'end' | 'start') {
    this.snippetContainerRef.nativeElement.scrollTop =
      position === 'end' ? this.snippetContainerRef.nativeElement.scrollHeight : 0;
  }

  /** Resolve only after the widget command has reached the server. */
  async submitContent(msg: ChangeStreamNotification): Promise<void | EditMarker> {
    return this.data.submitContent(msg, this.logbookInfo.logbookInfo);
  }

  /** Inherit tags only when the newest entry is in this widget’s buffer. */
  async openDialog(): Promise<void> {
    const current = this.feed.captureVisit();
    const scroll = this.logbookScrollService;
    const rows = await scroll.bufferedRows();
    if (this.destroyed || !current() || this.dialog.openDialogs.length) return;
    const atNewest = rows.length && (this.isDescending ? scroll.isBOF : scroll.isEOF);
    const newest = atNewest ? rows.at(this.isDescending ? 0 : -1) : undefined;
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.disableClose = true;
    dialogConfig.data = {
      defaultTags: newest?.tags,
      referenceEntry: structuredClone(this.logbookInfo.logbookInfo),
      config: this.config,
      originId: this.originId,
    };
    this.dialog.open(AddContentComponent, dialogConfig);
  }

  /** Allow selecting the same photo again after an upload failure. */
  async onFileChanged(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const selectedFile = input.files?.[0];
    input.value = '';
    if (!selectedFile || this.sending()) return;
    let fileHash = uuid();
    let snippetFiles: Filecontainer[] = [];
    let file: Filecontainer = {
      fileExtension: 'image/' + selectedFile.name.split('.')[1],
      file: selectedFile,
      fileHash: fileHash,
    };
    snippetFiles.push(file);

    var notification: ChangeStreamNotification = {
      parentId: this.config.filter.targetId,
      linkType: 'paragraph',
      textcontent: '<figure class="image"><img src="" title="' + fileHash + '"></figure>',
      files: snippetFiles,
    };
    const current = this.feed.captureVisit();
    this.sending.set(true);
    this.sendError.set(null);
    try {
      await this.submitContent(notification);
    } catch (error) {
      if (current()) this.sendError.set(error);
    } finally {
      this.sending.set(false);
    }
  }

  @HostListener('window:resize')
  onResized() {
    // CKEditor's mark hangs on <body> and does not follow the text area on its own.
    this.editorContentRef?.editorInstance?.ui?.update();
    const _heightRef =
      this.snippetContainerRef.nativeElement.parentElement.parentElement.parentElement.parentElement
        .offsetHeight;
    const _editorHeight = this.editorRef?.nativeElement?.offsetHeight;
    this.measureScrollPosition();
    if (this._snippetHeightRef != _heightRef || this._editorHeightRef != _editorHeight) {
      this._snippetHeightRef = _heightRef;
      this._editorHeightRef = _editorHeight;
      this.updateViewHeights();
    }
  }

  updateViewHeights() {
    const feed: HTMLElement | undefined = this.snippetContainerRef?.nativeElement;
    if (!feed?.style) return;
    const scrollbar = (feed.offsetWidth ?? 0) - (feed.clientWidth ?? 0);
    feed.parentElement?.parentElement?.style?.setProperty(
      '--feed-scrollbar',
      `${Math.max(scrollbar, 0)}px`,
    );
  }

  get audience(): string[] {
    const info = this.logbookInfo?.logbookInfo;
    if (info?.id && this.config?.filter.targetId && info.id !== this.config.filter.targetId)
      return [];
    return [...new Set([info?.ownerGroup, ...(info?.accessGroups ?? [])])].filter(Boolean);
  }

  get audienceHint(): string {
    const info = this.logbookInfo?.logbookInfo;
    const readers = (info?.accessGroups ?? []).join(', ');
    const owner = `New entries belong to ${info?.ownerGroup}`;
    return readers ? `${owner} and can be read by ${readers}.` : `${owner}.`;
  }

  get isEmpty() {
    const adapter = this.logbookScrollService.datasource?.adapter;
    return (
      !!adapter &&
      this.logbookScrollService.isLoaded &&
      adapter.itemsCount === 0 &&
      !!adapter.bof &&
      !!adapter.eof
    );
  }

  protected readonly showNewest = signal(false);

  protected measureScrollPosition(): void {
    this.showNewest.set(this.feed.count() > 0 && !this.isAt(this.isDescending ? 'start' : 'end'));
  }

  ngAfterViewInit(): void {
    this.updateViewHeights();
    // Notify the template only when the viewport crosses the newest edge.
    this.subscriptions.push(
      fromEvent(this.snippetContainerRef.nativeElement, 'scroll', { passive: true }).subscribe(() =>
        this.measureScrollPosition(),
      ),
    );
  }

  onEditorReady($event: any) {
    $event.ui
      .getEditableElement()
      .parentElement.insertBefore($event.ui.view.toolbar.element, $event.ui.getEditableElement());
    configureImageUploads($event, this.uploading);
  }

  addMessage() {
    if (this.messagesEnabled) {
      this.addContent(true);
    } else {
      console.log('currently disabled');
    }
  }

  setFocusToEditor() {
    const editor = this.editorContentRef?.editorInstance;
    if (editor?.ui.getEditableElement()?.getClientRects().length) editor.editing.view.focus();
  }

  /** Highlight the requested snippet only while its search is current. */
  async goToSnippetIndex(index: number, isCurrent = () => true): Promise<void> {
    await this.logbookScrollService.goToSnippetIndex(index);
    if (isCurrent())
      this.childSnippets.find((item) => item.index === index + 1)?.highlightSnippetBorder();
  }

  isAt(position: 'end' | 'start', scrollPortion = 0, offset = 1) {
    const element = this.snippetContainerRef?.nativeElement;
    if (element)
      return position === 'end'
        ? this.stillToScrollToEnd(element, scrollPortion, offset) <= 0
        : element.scrollTop <= offset;
  }

  private stillToScrollToEnd(element: Element, scrollPortion: number, offset: number) {
    return (
      element.scrollHeight - element.clientHeight * (1 + scrollPortion) - element.scrollTop - offset
    );
  }

  cancelSearchJump() {
    this.forceScrollToEnd = false;
    ++this.searchJumpRequest;
    this.cancelIndex.next();
    this.staysAtEnd = false;
    this.logbookScrollService.clearSearchAnchor();
  }

  onEntryResized() {
    this.logbookScrollService.onEntryResized();
    if (this.staysAtEnd && this.logbookScrollService.isEOF) this.scrollWindowTo('end');
    this.measureScrollPosition();
  }

  scrollOnClickTo(position: 'end' | 'start') {
    this.cancelSearchJump();
    this.staysAtEnd = position === 'end' && !this.isDescending;
    const scrollServicePosition = position === 'end' ? 'isEOF' : 'isBOF';
    if (this.logbookScrollService[scrollServicePosition]) this.scrollWindowTo(position);
    else this.scrollTo(position);
  }

  /** Whether leaving the widget would discard an unsent entry. */
  hasDraft(): boolean {
    return (
      this.sending() ||
      !!this.tagEditorRef?.tagsCtrl?.dirty ||
      !!this.editorContentRef?.editorInstance?.getData() ||
      this.ownedEditors().length > 0
    );
  }

  private ownedEditors(): MatDialogRef<AddContentComponent>[] {
    return this.dialog.openDialogs.filter(
      (dialogRef) =>
        dialogRef.componentInstance instanceof AddContentComponent &&
        dialogRef.componentInstance.originId === this.originId,
    );
  }

  protected readonly uploading = signal(false);
  private readonly draftImages = new Map<string, File>();
  readonly sending = signal(false);
  readonly sendError = signal<unknown>(null);

  /** Clear only the submitted revision of the active composer. */
  async addContent(isMessage = false): Promise<void> {
    if (this.sending() || this.uploading()) return;
    const editor = this.editorContentRef.editorInstance;
    const version = editor.model.document.version;
    const html = editor.getData();
    const target = this.config?.filter.targetId;
    const current = (): boolean =>
      !this.destroyed &&
      this.config?.filter.targetId === target &&
      this.editorContentRef?.editorInstance === editor;
    const tags = this.tagEditorRef;
    tags?.addTyped();
    this.sending.set(true);
    this.sendError.set(null);
    try {
      const content = entryContentFromEditorHtml(
        html,
        editor.fileAttachments,
        document.baseURI,
        this.draftImages,
      );

      if (!content) return;
      const notification: ChangeStreamNotification = { ...content, linkType: LinkType.PARAGRAPH };
      notification.parentId = target;
      notification.isMessage = isMessage;
      notification.tags = tags.tag.map((tag) => tag.name);

      this.forceScrollToEnd = matchesFeed(this.config.filter, notification);
      await this.submitContent(notification);
      if (current() && editor.model.document.version === version) {
        this.draftImages.clear();
        if (
          !tags.tagsCtrl?.value &&
          tags.tag.length === notification.tags.length &&
          tags.tag.every((tag, index) => tag.name === notification.tags[index])
        )
          tags.tagsCtrl?.markAsPristine();
        editor.fileAttachments?.splice(0);
        editor.setData('');
      }
    } catch (error) {
      this.forceScrollToEnd = false;
      if (current()) this.sendError.set(error);
    } finally {
      this.sending.set(false);
    }
  }

  _indexOrder(i: number) {
    if (this.isDescending) {
      return this.feed.count() - i;
    }
    return i + 1;
  }

  ngOnDestroy() {
    ++this.searchJumpRequest;
    this.cancelIndex.next();
    this.destroyed = true;

    this.ownedEditors().forEach((dialogRef) => {
      dialogRef.componentInstance.releaseEditLock();
      dialogRef.close();
    });

    if (this.dataService != null) {
      this.dataService.unsubscribe();
    }

    this.subscriptions.forEach((element) => {
      element.unsubscribe();
    });
  }
}

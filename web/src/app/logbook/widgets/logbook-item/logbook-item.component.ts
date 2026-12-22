import { EditMarker } from '@model/edits';
import { DashboardState } from '@shared/dashboard-state';
import { LogbookFeed, matchesFeed } from '../../core/logbook-feed';
import {
  Component,
  computed,
  inject,
  signal,
  ChangeDetectorRef,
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
import isEqual from 'lodash/isEqual';
import { AddContentComponent, EntryDraft } from '@shared/add-content/add-content.component';
import { AddContentService } from '@shared/add-content.service';
import { MatDialogConfig, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { v4 as uuid } from 'uuid';
import { Basesnippets, Filecontainer } from '@model/basesnippets';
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
  merge,
  filter,
  take,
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
import { dayHeading } from 'src/app/core/format/time';
import { MatTooltip } from '@angular/material/tooltip';
import { CKEditorModule, CKEditorComponent } from '@ckeditor/ckeditor5-angular';
import { TagEditorComponent as TagEditorComponent_1 } from '../../core/tag-editor/tag-editor.component';

const READER_SCROLL_MS = 800;
/** The height of one line of text in the phone's box, with the padding under it. */
const ONE_LINE = 34;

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

  /** Live entries added where the reader does not see them, until they reach the newest one. */
  private readonly unseen = signal<ReadonlySet<string>>(new Set());
  protected readonly newEntries = computed(() => this.unseen().size);
  protected readonly newEntriesLabel = computed(() => {
    const count = this.newEntries();
    return count ? `${count} new ${count === 1 ? 'entry' : 'entries'}` : '';
  });
  readonly dayChip = signal('');
  readonly dayChipVisible = signal(false);
  private dayChipTimer: ReturnType<typeof setTimeout> | null = null;
  private entryOpenedBy: number | null = null;

  readonly originId = uuid();

  subscriptions: Subscription[] = [];

  private readonly cancelIndex = new Subject<void>();

  dataService: Subscription = null;

  private destroyed = false;
  readonly mobile = inject(DashboardState).mobile;
  private readonly host = inject(ElementRef);

  tag: string[] = [];

  readonly composerRests = signal(true);
  /** On a phone the tags show only on request. */
  protected readonly tagsOpen = signal(false);
  /** The composer holds text, a picture or a file. Shows Send on a phone. */
  protected readonly composerFilled = signal(false);
  private composerTimer?: ReturnType<typeof setTimeout>;

  messagesEnabled = false;

  _snippetHeightRef = 0;
  _editorHeightRef = 0;

  /** With the oldest on top: the feed stays at the newest entry until the reader scrolls away. */
  private pinnedToEnd = false;
  /** Counts what the reader did that moves the feed elsewhere: a scroll away, a search, a jump. */
  private readerIntent = 0;
  private readerPresses = false;
  private readerScrollsUntil = 0;
  private lastScrollTop = 0;
  /** With the newest on top: what the reader had done when a new entry came while they were at the top. */
  private followTopAtIntent: number | null = null;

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
    private cdr: ChangeDetectorRef,
  ) {
    afterRenderEffect({
      read: () => {
        if (this.feed.count()) this.measureScrollPosition();
        else this.showNewest.set(false);
      },
    });
    // The send error stands between the feed and the box and takes from the box's room.
    afterRenderEffect(() => {
      this.sendError();
      this.measureComposerRoom();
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
      this.feed.inserting.subscribe(() => {
        const atTop = this.hasNewest && this.isAtNewest();
        this.followTopAtIntent = atTop ? this.readerIntent : null;
        // From here on the list moves the feed, until the reader does something again.
        if (this.pinnedToEnd) this.readerScrollsUntil = 0;
      }),
      this.feed.inserted.subscribe((id) => {
        if (!this.follow() && id) this.unseen.update((ids) => new Set(ids).add(id));
      }),
      this.feed.removed.subscribe((id) =>
        this.unseen.update((ids) => new Set([...ids].filter((other) => other !== id))),
      ),
    );

    this.scrollToElement();
  }

  private searchJumpRequest = 0;
  private initialFeed?: Promise<void>;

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

        this.logbookScrollService.clearSearchAnchor();
        ++this.readerIntent;
        const index = await firstValueFrom(
          this.logbookItemDataService.getIndex$(id, config).pipe(
            takeUntil(this.cancelIndex),
            catchError(() => EMPTY),
          ),
          { defaultValue: -1 },
        );
        if (request !== this.searchJumpRequest || !(index >= 0)) return;
        this.entryOpenedBy = request;
        this.pinnedToEnd = false;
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
    ++this.readerIntent;
    this.pinnedToEnd = !!config && !this.isDescending;
    this.unseen.set(new Set());
    this.initialFeed = this.feed.initialize(config).then(() => this.keepPinned());
  }

  /** Reinitialize the viewport only when setup failed before live updates started. */
  retryFeed(): void {
    if (this.feed.live) this.feed.retry();
    else this.initializeView(this.config);
  }

  private async jumpToNewest() {
    const request = this.searchJumpRequest;
    const index = this.isDescending
      ? 0
      : (await firstValueFrom(this.logbookItemDataService.getCount$(this.config))).count - 1;
    if (request !== this.searchJumpRequest) return;
    await this.logbookScrollService.goToSnippetIndex(index);
    if (request === this.searchJumpRequest) this.scrollToNewest();
  }

  private scrollToNewest() {
    const feed: HTMLElement = this.snippetContainerRef.nativeElement;
    feed.scrollTop = this.isDescending ? 0 : feed.scrollHeight;
    this.lastScrollTop = feed.scrollTop;
    void this.clearUnseenAtNewest();
  }

  /**
   * After a live entry changed the list: with the oldest on top, stay at the newest entry while
   * pinned there; with the newest on top, show it only to a reader who was at the top already.
   */
  private follow(): boolean {
    // A reader who opened an entry at the top reads that one, not what arrives above it.
    const readsOpened = this.entryOpenedBy === this.searchJumpRequest;
    const follows = this.isDescending
      ? this.followTopAtIntent === this.readerIntent && !readsOpened
      : this.pinnedToEnd && this.hasNewest;
    this.followTopAtIntent = null;
    if (follows) this.scrollToNewest();
    // Otherwise the list moved the feed to make room, not the reader.
    else this.lastScrollTop = this.snippetContainerRef.nativeElement.scrollTop;
    return follows;
  }

  /** Resolve only after the widget command has reached the server. */
  async submitContent(msg: ChangeStreamNotification): Promise<void | EditMarker> {
    return this.data.submitContent(msg, this.logbookInfo.logbookInfo);
  }

  /**
   * Open the full editor. With `carryDraft`, the composer's draft moves into it and what is not
   * sent comes back on Cancel. Without a draft, the tags come from the newest entry, and only when
   * that entry is in this widget’s buffer.
   */
  async openDialog(carryDraft = false): Promise<void> {
    const current = this.feed.captureVisit();
    const scroll = this.logbookScrollService;
    const rows = await scroll.bufferedRows();
    if (this.destroyed || !current() || this.dialog.openDialogs.length) return;
    const draft = carryDraft ? this.takeComposerDraft() : undefined;
    const newest = rows.length && this.hasNewest ? rows.at(this.isDescending ? 0 : -1) : undefined;
    const defaultTags = draft ? draft.tags : newest?.tags;
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.disableClose = true;
    dialogConfig.closeOnNavigation = false;
    dialogConfig.data = {
      content: draft?.content,
      files: draft?.files,
      defaultTags,
      referenceEntry: structuredClone(this.logbookInfo.logbookInfo),
      config: this.config,
      originId: this.originId,
    };
    const dialogRef = this.dialog.open<AddContentComponent, unknown, EntryDraft | true>(
      AddContentComponent,
      dialogConfig,
    );
    if (!carryDraft) return;
    const fullEditor = dialogRef.componentInstance;
    dialogRef.afterClosed().subscribe((result) => {
      if (result === true) this.keepSentTags(fullEditor?.tag);
      else if (result)
        this.returnDraft(result, !!draft || !isEqual(result.tags, defaultTags ?? []));
    });
  }

  /** Empty the composer and hand over what it held. Undefined when it holds nothing of its own. */
  private takeComposerDraft(): EntryDraft | undefined {
    const editor = this.editorContentRef?.editorInstance;
    const tags = this.tagEditorRef;
    if (!editor || this.sending() || this.uploading()) return undefined;
    tags?.addTyped();
    const content = editor.getData();
    const files = [...(editor.fileAttachments ?? [])];
    if (!content && !files.length && !tags?.tagsCtrl?.dirty) return undefined;
    editor.fileAttachments = [];
    editor.setData('');
    this.sendError.set(null);
    this.draftImages.clear();
    return { content, files, tags: tags ? tags.tagsToStrings(tags.tag) : [] };
  }

  /** After a send from the full editor the composer holds the tags of that entry, as after its own send. */
  private keepSentTags(tags?: string[]): void {
    if (this.destroyed || !tags) return;
    this.tag = [...tags];
    this.tagEditorRef?.tagsCtrl?.markAsPristine();
    this.cdr.markForCheck();
  }

  /**
   * Put an unsent draft back. Anything written meanwhile stays in front of it. One without text and
   * files only counts with `keepEmpty`.
   */
  private returnDraft(draft: EntryDraft, keepEmpty: boolean): void {
    const editor = this.editorContentRef?.editorInstance;
    if (this.destroyed || !editor) return;
    if (!draft.content && !draft.files.length && !keepEmpty) return;
    editor.setData(editor.getData() + draft.content);
    editor.model.change((writer) => writer.setSelection(editor.model.document.getRoot(), 'end'));
    editor.fileAttachments = [...(editor.fileAttachments ?? []), ...draft.files];
    this.tag = [...draft.tags];
    this.tagEditorRef?.tagsCtrl?.markAsDirty();
    this.cdr.markForCheck();
    this.setFocusToEditor();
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

  /** Measure the composer's room now and whenever the keyboard changes what is visible. */
  private trackComposerRoom(): void {
    this.measureComposerRoom();
    const visible = window.visualViewport;
    if (!visible) return;
    const measure = () => this.measureComposerRoom();
    this.subscriptions.push(
      fromEvent(visible, 'resize', { passive: true }).subscribe(measure),
      fromEvent(visible, 'scroll', { passive: true }).subscribe(measure),
    );
  }

  /**
   * On a phone the box may grow until the feed above it is gone, so its text gets the visible
   * height below the top of the feed, less the box's own frame and whatever else stands between
   * the feed and the box. The keyboard shrinks the visible height, so the room follows it, down to
   * one line.
   */
  measureComposerRoom(): void {
    const composer: unknown = this.editorRef?.nativeElement;
    if (!this.mobile() || !(composer instanceof HTMLElement)) return;
    const dock = composer.parentElement;
    const feed = composer.closest('.feed');
    const text = composer.querySelector<HTMLElement>('.ck-editor__editable');
    if (!dock || !feed || !text) return;
    const visible = window.visualViewport;
    const visibleTop = visible?.offsetTop ?? 0;
    const visibleBottom = visibleTop + (visible?.height ?? window.innerHeight);
    const top = Math.max(feed.getBoundingClientRect().top, visibleTop);
    const style = getComputedStyle(dock);
    const px = (value: string) => parseFloat(value) || 0;
    const dockFrame = px(style.paddingTop) + px(style.paddingBottom) + px(style.borderTopWidth);
    const frame = dockFrame + composer.offsetHeight - text.offsetHeight;
    const between = Array.from(feed.children)
      .filter((part) => part !== dock && !part.classList.contains('feed__viewport'))
      .reduce((height, part) => height + (part as HTMLElement).offsetHeight, 0);
    const room = Math.max(ONE_LINE, Math.floor(visibleBottom - top - frame - between - 8));
    this.host.nativeElement.style.setProperty('--sl-composer-room', `${room}px`);
  }

  @HostListener('window:resize')
  onResized() {
    // CKEditor's mark hangs on <body> and does not follow the text area on its own.
    this.editorContentRef?.editorInstance?.ui?.update();
    this.measureComposerRoom();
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
    this.keepPinned();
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
    this.showNewest.set(this.feed.count() > 0 && !this.isAtNewest());
  }

  ngAfterViewInit(): void {
    this.updateViewHeights();
    // When all entries are rendered, vscroll fills the remaining height with a spacer.
    // It includes the viewport padding and stays at its old size when the editor grows.
    // Discard only this filler after layout, never space reserved for unloaded entries.
    const adapter = this.logbookScrollService.datasource?.adapter;
    if (adapter?.isLoading$) {
      this.subscriptions.push(
        adapter.isLoading$.subscribe((loading) => {
          if (loading || !adapter.bof || !adapter.eof) return;
          const feed: HTMLElement = this.snippetContainerRef.nativeElement;
          const spacer = feed.querySelector<HTMLElement>(
            ':scope > [ui-scroll] > [data-padding-forward]',
          );
          if (spacer && spacer.style.height !== '0px') spacer.style.height = '0px';
        }),
      );
    }
    this.trackComposerRoom();
    // Notify the template only when the viewport crosses the newest edge.
    this.subscriptions.push(
      fromEvent(this.snippetContainerRef.nativeElement, 'scroll', { passive: true }).subscribe(
        () => {
          this.onFeedScroll();
          this.measureScrollPosition();
        },
      ),
    );
  }

  onEditorReady($event: any) {
    $event.ui
      .getEditableElement()
      .parentElement.insertBefore($event.ui.view.toolbar.element, $event.ui.getEditableElement());
    configureImageUploads($event, this.uploading);
    const model = $event.model;
    $event.model?.document?.on('change:data', () => {
      // Spaces alone are no entry: the editor's data is empty for them.
      this.composerFilled.set(
        model.hasContent(model.document.getRoot(), { ignoreWhitespaces: true }),
      );
      if (this.composerRests() && this.hasDraft()) this.wakeComposer();
    });
    $event.ui.focusTracker?.on(
      'change:isFocused',
      (_event: unknown, _name: string, on: boolean) => {
        if (!on) this.restComposer();
        else if (this.mobile()) this.wakeComposer();
      },
    );
    // CKEditor's own Alt+F10 only looks for a toolbar that is shown, so show it first.
    $event.keystrokes?.set(
      'Alt+F10',
      () => {
        this.wakeComposer();
        this.cdr.detectChanges();
      },
      { priority: 'high' },
    );
  }

  /** Show the tag editor in place of the tag line and move the focus into it. */
  protected openTags(): void {
    this.tagsOpen.set(true);
    // The pressed line leaves the page. Left without the focus, an empty box would rest and close
    // the tags again.
    this.cdr.detectChanges();
    this.tagEditorRef?.tagInput?.nativeElement.focus();
  }

  wakeComposer() {
    clearTimeout(this.composerTimer);
    this.composerRests.set(false);
  }

  /**
   * On a phone the box wakes once the text has the focus. Waking it on the press would move the tag
   * line under the finger, and the tap would open the tags.
   */
  protected onComposerPress(): void {
    if (!this.mobile()) this.wakeComposer();
  }

  onComposerKey(event: KeyboardEvent) {
    if (!['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) this.wakeComposer();
  }

  restComposer() {
    clearTimeout(this.composerTimer);
    this.composerTimer = setTimeout(() => {
      const composer: HTMLElement | undefined = this.editorRef?.nativeElement;
      const inUse =
        this.editorContentRef?.editorInstance?.ui?.focusTracker?.isFocused ||
        composer?.contains(document.activeElement);
      if (this.destroyed || inUse || this.hasDraft()) return;
      this.composerRests.set(true);
      this.tagsOpen.set(false);
    }, 250);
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
    if (!editor?.ui.getEditableElement()?.getClientRects().length) return;
    this.wakeComposer();
    editor.editing.view.focus();
  }

  /** Highlight the requested snippet only while its search is current. */
  async goToSnippetIndex(index: number, isCurrent = () => true): Promise<void> {
    await this.logbookScrollService.goToSnippetIndex(index);
    if (isCurrent())
      this.childSnippets.find((item) => item.index === index + 1)?.highlightSnippetBorder();
  }

  /** The newest entry is among the loaded ones. */
  private get hasNewest(): boolean {
    const scroll = this.logbookScrollService;
    return this.isDescending ? scroll.isBOF : scroll.isEOF;
  }

  /** At the newest end of the feed, give or take the pixel that browsers round away. */
  private isAtNewest(): boolean {
    const { scrollHeight, clientHeight, scrollTop } = this.snippetContainerRef.nativeElement;
    return (this.isDescending ? scrollTop : scrollHeight - clientHeight - scrollTop) <= 1;
  }

  cancelSearchJump() {
    ++this.searchJumpRequest;
    this.cancelIndex.next();
    this.logbookScrollService.clearSearchAnchor();
  }

  /** A wheel turn or a key: whatever moves the feed in a moment is the reader's doing. */
  onReaderInput() {
    this.cancelSearchJump();
    this.readerScrollsUntil = performance.now() + READER_SCROLL_MS;
  }

  onReaderPress({ pointerType, target }: PointerEvent) {
    this.onReaderInput();
    this.readerPresses = true;
    const released =
      pointerType === 'touch'
        ? // Only the entry a finger was put on hears that it is lifted, even once that entry is gone.
          merge(fromEvent(target, 'touchend'), fromEvent(target, 'touchcancel'))
        : merge(
            fromEvent(window, 'pointerup'),
            fromEvent(window, 'pointercancel'),
            // A context menu can keep the pointerup to itself.
            fromEvent<PointerEvent>(window, 'pointermove').pipe(filter((event) => !event.buttons)),
          );
    released.pipe(take(1)).subscribe(({ type }) => {
      this.readerPresses = false;
      if (type === 'pointercancel') this.onReaderInput();
    });
  }

  private onFeedScroll() {
    const { scrollTop } = this.snippetContainerRef.nativeElement;
    const now = performance.now();
    const moved = scrollTop - this.lastScrollTop;
    this.lastScrollTop = scrollTop;
    const leaves = this.isDescending ? moved > 0 : moved < 0;
    // Away from the newest entry and yet at it: the list got shorter, or it bounces back (Safari).
    const byItself = leaves && this.isAtNewest();
    void this.clearUnseenAtNewest();
    const reader =
      moved !== 0 && !byItself && (this.readerPresses || now < this.readerScrollsUntil);
    if (!reader) return;
    this.readerScrollsUntil = now + READER_SCROLL_MS;
    if (this.isDescending) {
      if (leaves) this.stopFollowing();
    } else if (leaves || !this.isAtNewest()) {
      this.stopFollowing();
    } else if (this.hasNewest) {
      this.pinnedToEnd = true;
    }
    this.showDay();
  }

  private showDay(): void {
    clearTimeout(this.dayChipTimer);
    this.dayChipTimer = setTimeout(() => {
      this.dayChipTimer = null;
      this.dayChipVisible.set(false);
    }, 1400);
    this.nameDay();
  }

  private nameDay(): void {
    const day = this.dayInSight();
    this.dayChipVisible.set(!!day);
    if (day) this.dayChip.set(day);
  }

  private dayInSight(): string {
    const feed = this.snippetContainerRef.nativeElement.getBoundingClientRect();
    let first: { top: number; createdAt?: Basesnippets['createdAt'] } = { top: feed.bottom };
    for (const entry of this.childSnippets ?? []) {
      const box = entry.host.nativeElement.getBoundingClientRect();
      // The list measures new entries far to the left of the feed.
      if (box.bottom > feed.top && box.top < first.top && box.right > feed.left) {
        first = { top: box.top, createdAt: entry.snippet?.createdAt };
      }
    }
    return dayHeading(first.createdAt);
  }

  private async clearUnseenAtNewest(): Promise<void> {
    if (!this.unseen().size) return;
    const scroll = this.logbookScrollService;
    // While the list places itself anew, the feed can be at its end for a moment.
    await scroll.datasource?.adapter.relax();
    // A page that did not load leaves the list short, or empty: the newest entry is not there yet.
    if (this.isAtNewest() && this.hasNewest && !scroll.pageError()) this.unseen.set(new Set());
  }

  private stopFollowing() {
    this.pinnedToEnd = false;
    ++this.readerIntent;
  }

  /** Keep a pinned feed at its newest entry while entries and pictures change its height. */
  private keepPinned() {
    if (!this.pinnedToEnd || this.destroyed || !this.logbookScrollService.datasource?.adapter)
      return;
    if (this.hasNewest) this.scrollToNewest();
  }

  onEntryResized() {
    this.logbookScrollService.onEntryResized();
    this.keepPinned();
    this.measureScrollPosition();
    // A late page puts other entries under the label while the feed stands still.
    if (this.dayChipTimer) this.nameDay();
    // After a retry the newest entry can show up without a scroll.
    void this.clearUnseenAtNewest();
  }

  onNewestClick() {
    ++this.readerIntent;
    this.goToNewest();
  }

  private goToNewest() {
    this.cancelSearchJump();
    this.pinnedToEnd = !this.isDescending;
    if (this.hasNewest) this.scrollToNewest();
    else void this.jumpToNewest();
  }

  /** Whether leaving the widget would discard an unsent entry. */
  hasDraft(): boolean {
    return (
      this.sending() ||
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
    const intent = this.readerIntent;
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

      const shown = matchesFeed(this.config.filter, notification);
      await this.submitContent(notification);
      // A saved entry shows at the newest end, unless it is filtered out or the reader moved on.
      if (current() && shown && intent === this.readerIntent) this.goToNewest();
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
      if (current()) this.sendError.set(error);
    } finally {
      this.sending.set(false);
      this.restComposer();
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

    clearTimeout(this.composerTimer);
    clearTimeout(this.dayChipTimer);
    if (this.dataService != null) {
      this.dataService.unsubscribe();
    }

    this.subscriptions.forEach((element) => {
      element.unsubscribe();
    });
  }
}

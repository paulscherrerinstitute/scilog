import { EditMarker } from '@model/edits';
import { DashboardState } from '@shared/dashboard-state';
import { LogbookFeed, matchesFeed } from '../../core/logbook-feed';
import { FeedTagFilter, withTags } from '../../core/feed-tag-filter';
import { FeedTagFilterBarComponent } from '../../core/feed-tag-filter-bar/feed-tag-filter-bar.component';
import {
  Component,
  computed,
  inject,
  signal,
  ChangeDetectorRef,
  afterNextRender,
  afterRenderEffect,
  ElementRef,
  HostListener,
  Injector,
  Input,
  OnInit,
  OnChanges,
  SimpleChanges,
  QueryList,
  viewChild,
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
  of,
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
import { MatSnackBarRef, TextOnlySnackBar } from '@angular/material/snack-bar';
import { SnackbarService } from '@shared/snackbar.service';
import { CKEditorModule, CKEditorComponent } from '@ckeditor/ckeditor5-angular';
import { TagEditorComponent as TagEditorComponent_1 } from '../../core/tag-editor/tag-editor.component';

const READER_SCROLL_MS = 800;

/** An entry, and how far below the top of the feed it stands. */
type HeldEntry = { id: string; offset: number };

@Component({
  selector: 'app-logbook-item',
  templateUrl: './logbook-item.component.html',
  styleUrls: ['./logbook-item.component.scss'],
  providers: [LogbookScrollService, LogbookFeed, FeedTagFilter],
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
    FeedTagFilterBarComponent,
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
  readonly tagFilter = inject(FeedTagFilter);
  private readonly tagBar = viewChild(FeedTagFilterBarComponent);
  private readonly snackbars = inject(SnackbarService);
  private readonly injector = inject(Injector);

  tag: string[] = [];

  readonly composerRests = signal(true);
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

  get feedConfig(): WidgetItemConfig {
    return withTags(this.config, this.tagFilter.tags());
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
    this.dataService = this.data.handleMessages(
      this.originId,
      (message) => this.submitContent(message),
      (message) => this.noticeSaved(message),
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
      this.tagFilter.changed.subscribe((pickedOn) => this.onTagsChanged(pickedOn)),
    );

    this.scrollToElement();
  }

  private searchJumpRequest = 0;
  private initialFeed?: Promise<void>;

  private scrollToElement() {
    this.subscriptions.push(
      this.scrollToElementService.$selectedItem.subscribe(async (selection) => {
        let request = ++this.searchJumpRequest;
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
        let index = await this.indexOf(id);
        if (request === this.searchJumpRequest && index === -1 && this.tagFilter.active()) {
          this.showAll();
          request = this.searchJumpRequest;
          index = await this.indexOf(id);
        }
        if (request !== this.searchJumpRequest || index === null || index < 0) return;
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

  /** Null when the lookup failed or was cancelled; -1 when the feed does not hold the entry. */
  private indexOf(id: string): Promise<number | null> {
    return firstValueFrom(
      this.logbookItemDataService.getIndex$(id, this.feedConfig).pipe(
        takeUntil(this.cancelIndex),
        catchError(() => of(null)),
      ),
      { defaultValue: null },
    );
  }

  /** Load the feed for the changed tags, and leave the focus and the reader where they were. */
  private onTagsChanged(pickedOn?: string): void {
    this.hiddenNotice?.dismiss();
    // The pressed tag goes away with its entry: its place in the bar takes the focus.
    if (pickedOn && this.snippetContainerRef.nativeElement.contains(document.activeElement))
      afterNextRender(() => this.tagBar()?.focusTag(), { injector: this.injector });
    // Until the feed is back at the held entry, its rows say nothing about the reader.
    const reading = this.placing ? this.held : this.entryRead(pickedOn);
    this.loadFeed(this.config);
    this.held = reading;
    if (!reading) return;
    const placing = this.keepInSight(reading.id, reading.offset).finally(() => {
      if (this.placing !== placing) return;
      this.placing = undefined;
      if (!this.tagFilter.active()) this.held = undefined;
    });
    this.placing = placing;
  }

  /** The entry held for a reader away from the newest one, while tags are picked. */
  private held?: HeldEntry;
  private placing?: Promise<void>;

  /**
   * The entry to hold in place while the feed loads again: the one whose tag was picked, else the
   * first one in sight. None for a reader at the newest entry, who stays there. The end of a list
   * that the picked tags made short is no such place: there the entry held before stays.
   */
  private entryRead(pickedOn?: string): HeldEntry | undefined {
    const adapter = this.logbookScrollService.datasource?.adapter;
    if (!this.feed.count() || !adapter) return undefined;
    const atNewest = this.hasNewest && this.isAtNewest();
    if (atNewest && !this.held) return undefined;
    const feed = (this.snippetContainerRef.nativeElement as HTMLElement).getBoundingClientRect();
    const rowOf = (id: string): HTMLElement | undefined =>
      this.childSnippets?.find((entry) => entry.snippet?.id === id)?.host.nativeElement
        .parentElement;
    let id = pickedOn;
    if (!id && atNewest) {
      const box = rowOf(this.held.id)?.getBoundingClientRect();
      if (box && box.bottom > feed.top && box.top < feed.bottom) id = this.held.id;
    }
    let row: Element | undefined = id ? rowOf(id) : undefined;
    if (!row) {
      id = (adapter.firstVisible?.data as Basesnippets)?.id;
      row = adapter.firstVisible?.element;
    }
    if (!id || !row) return undefined;
    const { clientTop } = this.snippetContainerRef.nativeElement;
    return { id, offset: row.getBoundingClientRect().top - feed.top - clientTop };
  }

  private async keepInSight(id: string, offset: number): Promise<void> {
    const request = this.searchJumpRequest;
    const index = await this.indexOf(id);
    if (request !== this.searchJumpRequest || index === null || index < 0) return;
    this.pinnedToEnd = false;
    // The held entry can stand at the top of the feed: a new one above it is announced, not shown.
    this.entryOpenedBy = request;
    await this.initialFeed;
    if (request !== this.searchJumpRequest || this.feed.error()) return;
    await this.logbookScrollService.goToSnippetIndex(index);
    if (request === this.searchJumpRequest) await this.logbookScrollService.holdEntry(id, offset);
  }

  /** Drop the picked tags to show an entry they hide: the feed starts again for that entry. */
  private showAll(): void {
    this.tagFilter.reset();
    this.hiddenNotice?.dismiss();
    this.loadFeed(this.config);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes.config && !changes.widgetId) return;
    const scope = this.feedScope();
    const dropsTags = scope !== this.scope && this.tagFilter.active();
    if (scope !== this.scope) {
      this.tagFilter.reset();
      this.hiddenNotice?.dismiss();
    }
    this.scope = scope;
    if (changes.config) this.initializeView(this.config);
    else if (dropsTags) this.loadFeed(this.config);
  }

  private scope?: string;

  private feedScope(): string {
    const { targetId, additionalLogbooks = [] } = this.config?.filter ?? {};
    return JSON.stringify([this.widgetId ?? null, targetId ?? null, additionalLogbooks]);
  }

  private initializeView(config: WidgetItemConfig): void {
    this.draftImages.clear();
    this.sendError.set(null);
    this.loadFeed(config);
  }

  private loadFeed(config: WidgetItemConfig): void {
    this.cancelSearchJump();
    this.held = undefined;
    ++this.readerIntent;
    this.readerScrollsUntil = 0;
    this.pinnedToEnd = !!config && !this.isDescending;
    this.unseen.set(new Set());
    this.initialFeed = this.feed
      .initialize(withTags(config, this.tagFilter.tags()))
      .then(() => this.keepPinned());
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
      : (await firstValueFrom(this.logbookItemDataService.getCount$(this.feedConfig))).count - 1;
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

  /** Inherit tags only when the newest entry is in this widget’s buffer. */
  async openDialog(): Promise<void> {
    const current = this.feed.captureVisit();
    const scroll = this.logbookScrollService;
    const rows = await scroll.bufferedRows();
    if (this.destroyed || !current() || this.dialog.openDialogs.length) return;
    const newest = rows.length && this.hasNewest ? rows.at(this.isDescending ? 0 : -1) : undefined;
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.disableClose = true;
    dialogConfig.closeOnNavigation = false;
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
    const target = notification.parentId;
    const current = () => !this.destroyed && this.config?.filter.targetId === target;
    this.sending.set(true);
    this.sendError.set(null);
    try {
      await this.submitContent(notification);
      if (current()) this.noticeSaved(notification);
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
    $event.model?.document?.on('change:data', () => {
      if (this.composerRests() && this.hasDraft()) this.wakeComposer();
    });
    $event.ui.focusTracker?.on(
      'change:isFocused',
      (_event: unknown, _name: string, on: boolean) => {
        if (!on) this.restComposer();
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

  wakeComposer() {
    clearTimeout(this.composerTimer);
    this.composerRests.set(false);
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
      if (!this.destroyed && !inUse && !this.hasDraft()) this.composerRests.set(true);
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
    this.held = undefined;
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

      await this.submitContent(notification);
      // A saved entry shows at the newest end, unless it is filtered out or the reader moved on.
      const shown = matchesFeed(this.feedConfig.filter, notification);
      if (current() && shown && intent === this.readerIntent) this.goToNewest();
      if (current()) this.noticeSaved(notification);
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

  private hiddenNotice?: MatSnackBarRef<TextOnlySnackBar>;

  noticeSaved(entry: ChangeStreamNotification): void {
    if (this.destroyed || !this.config || entry.id || entry.snippetType === 'edit') return;
    if (entry.linkType === LinkType.COMMENT) return;
    if (matchesFeed(this.feedConfig.filter, entry) || !matchesFeed(this.config.filter, entry))
      return;
    const tags = this.tagFilter.tags();
    this.hiddenNotice = this.snackbars.showNotice(
      'Sent. The tag filter hides it.',
      'Show all',
      8000,
    );
    this.hiddenNotice?.onAction().subscribe(() => {
      if (this.tagFilter.tags() === tags) this.showAll();
    });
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

    this.hiddenNotice?.dismiss();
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

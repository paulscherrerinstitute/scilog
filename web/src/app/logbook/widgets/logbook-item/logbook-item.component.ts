import { LogbookFeed, matchesFeed } from '../../core/logbook-feed';
import {
  Component,
  ElementRef,
  HostListener,
  Input,
  OnInit,
  QueryList,
  ViewChild,
  ViewChildren,
  AfterViewInit,
  OnDestroy,
  ChangeDetectionStrategy,
} from '@angular/core';

import { ChangeStreamNotification } from '@shared/changestreamnotification.model';
import { HttpClient } from '@angular/common/http';
import { AddContentComponent } from '@shared/add-content/add-content.component';
import { AddContentService } from '@shared/add-content.service';
import { MatDialogConfig, MatDialog } from '@angular/material/dialog';
import { v4 as uuid } from 'uuid';
import { Filecontainer } from '@model/basesnippets';
import { SnippetComponent } from '@shared/snippet/snippet.component';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { firstValueFrom, takeUntil, Subject, Subscription, catchError, EMPTY } from 'rxjs';
import { ActivatedRoute } from '@angular/router';
import { ViewsService } from '@shared/views.service';
import { ClassicEditor } from '@shared/ckeditor/editor';
import { CK5ImageUploadAdapter } from '@shared/ckeditor/ck5-image-upload-adapter';
import { entryContentFromEditorHtml } from '../../../entries/entry-content';
import { UserPreferencesService } from '@shared/user-preferences.service';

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
  changeDetection: ChangeDetectionStrategy.Eager,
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
export class LogbookItemComponent implements OnInit, AfterViewInit, OnDestroy {
  @Input()
  config: WidgetItemConfig;

  @Input()
  configIndex: number;

  readonly originId = uuid();

  subscriptions: Subscription[] = [];

  private readonly cancelIndex = new Subject<void>();

  dataService: Subscription = null;

  private destroyed = false;
  currentViewSubscription: Subscription = null;
  mobile: boolean = false;

  dashboardView: boolean = true;

  tag: string[] = [];

  editorClassRef: any = null;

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
    private route: ActivatedRoute,
    private views: ViewsService,
    private httpClient: HttpClient,
    private userPreferences: UserPreferencesService,
    private logbookItemDataService: LogbookItemDataService,
    private hotkeys: Hotkeys,
    public logbookScrollService: LogbookScrollService,
    private scrollToElementService: ScrollToElementService,
  ) {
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
    if (this.route.snapshot.queryParams.id) {
      this.dashboardView = false;
    }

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
    this.updateViewSubscription();

    this.scrollToElement();
  }

  private searchJumpRequest = 0;
  private staysAtEnd = false;

  private scrollToElement() {
    this.subscriptions.push(
      this.scrollToElementService.$selectedItem.subscribe(async (selection) => {
        const request = ++this.searchJumpRequest;
        this.cancelIndex.next();
        const config = this.config;
        const id = selection?.event?.id;
        if (typeof id !== 'string' || config?.general?.title !== selection.config?.general?.title) {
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
        await this.goToSnippetIndex(index, () => request === this.searchJumpRequest);
        if (request === this.searchJumpRequest) {
          await this.logbookScrollService.anchorSearchResult(id);
        }
      }),
    );
  }

  /** Bind the current widget to its feed and viewport. */
  updateViewSubscription(): void {
    this.currentViewSubscription?.unsubscribe();
    this.currentViewSubscription = this.views.currentWidgetConfigs.subscribe((widgets) => {
      this.config = widgets?.[this.configIndex]?.config;
      this.initializeView(this.config);
    });
  }

  private initializeView(config: WidgetItemConfig): void {
    this.cancelSearchJump();
    this.staysAtEnd = !!config && !this.isDescending;
    void this.feed.initialize(config);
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

  submitContent(msg: ChangeStreamNotification) {
    const referenceEntry: ChangeStreamNotification = {
      ownerGroup: this.logbookInfo.logbookInfo.ownerGroup,
      accessGroups: this.logbookInfo.logbookInfo.accessGroups,
      isPrivate: this.logbookInfo.logbookInfo.isPrivate,
    };

    if (msg.snippetType === 'edit') {
      const payload = this._prepareEditPostPayload(referenceEntry, msg);
      this.logbookItemDataService.uploadParagraph(payload);
    } else if (typeof msg.id !== 'undefined' && msg.id !== '') {
      const payload = this._preparePatchPayload(referenceEntry, msg);
      this.logbookItemDataService.uploadParagraph(payload, msg.id);
    } else {
      const payload = this._preparePostPayload(referenceEntry, msg);
      this.logbookItemDataService.uploadParagraph(payload);
    }
  }

  _prepareEditPostPayload(
    referenceEntry: ChangeStreamNotification,
    msg: ChangeStreamNotification,
  ): ChangeStreamNotification {
    return {
      ownerGroup: referenceEntry.ownerGroup,
      accessGroups: referenceEntry.accessGroups,
      snippetType: msg.snippetType,
      parentId: msg.id,
      toDelete: msg.toDelete,
      linkType: msg.linkType,
    };
  }

  _preparePatchPayload(
    referenceEntry: ChangeStreamNotification,
    msg: ChangeStreamNotification,
  ): ChangeStreamNotification {
    // I guess it should only take these variables if they are not defined in the msg...
    console.log('referenceEntry: ', referenceEntry);
    let payload: ChangeStreamNotification = {
      isPrivate: referenceEntry.isPrivate,
      tags: msg.tags,
      snippetType: 'paragraph',
      textcontent: msg.textcontent,
      id_session: localStorage.getItem('id_session'),
      files: msg.files,
    };
    if (msg.isMessage) {
      payload.isMessage = true;
    }
    return payload;
  }

  _preparePostPayload(
    referenceEntry: ChangeStreamNotification,
    msg: ChangeStreamNotification,
  ): ChangeStreamNotification {
    // I guess it should only take these variables if they are not defined in the msg...
    let payload: ChangeStreamNotification = {
      ownerGroup: referenceEntry.ownerGroup,
      accessGroups: referenceEntry.accessGroups,
      isPrivate: referenceEntry.isPrivate,
      tags: msg.tags,
      snippetType: 'paragraph',
      linkType: msg.linkType,
      textcontent: msg.textcontent,
      files: msg.files,
      subsnippets: msg.subsnippets,
    };
    if (msg.parentId) {
      payload.parentId = msg.parentId;
    }
    if (msg.isMessage) {
      payload.isMessage = true;
      payload.ownerGroup = this.userPreferences.userInfo.username;
    }
    console.log('posting data');
    console.log(payload);

    return payload;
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
      config: this.config,
      originId: this.originId,
    };
    this.dialog.open(AddContentComponent, dialogConfig);
  }

  onFileChanged(event: Event): void {
    const selectedFile = (event.target as HTMLInputElement).files?.[0];
    if (!selectedFile) return;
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
    this.submitContent(notification);
  }

  isMobile() {
    this.mobile = window.innerWidth < 959;
  }

  @HostListener('window:resize')
  onResized() {
    // CKEditor's mark hangs on <body> and does not follow the text area on its own.
    this.editorContentRef?.editorInstance?.ui?.update();
    const _heightRef =
      this.snippetContainerRef.nativeElement.parentElement.parentElement.parentElement.parentElement
        .offsetHeight;
    const _editorHeight = this.editorRef?.nativeElement?.offsetHeight;
    this.isMobile();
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

  ngAfterViewInit(): void {
    //Called after ngAfterContentInit when the component's view has been initialized. Applies to components only.
    //Add 'implements AfterViewInit' to the class.
    this.updateViewHeights();
  }

  onEditorReady($event: any) {
    $event.ui
      .getEditableElement()
      .parentElement.insertBefore($event.ui.view.toolbar.element, $event.ui.getEditableElement());
    $event.plugins.get('FileRepository').createUploadAdapter = (loader) => {
      return new CK5ImageUploadAdapter(loader, this.httpClient);
    };
    $event.editing.view.focus();
    this.editorClassRef = $event;
  }

  addMessage() {
    if (this.messagesEnabled) {
      this.addContent(true);
    } else {
      console.log('currently disabled');
    }
  }

  setFocusToEditor() {
    if (this.editorClassRef != null) {
      this.editorClassRef.editing.view.focus();
    }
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
  }

  scrollOnClickTo(position: 'end' | 'start') {
    this.cancelSearchJump();
    this.staysAtEnd = position === 'end' && !this.isDescending;
    const scrollServicePosition = position === 'end' ? 'isEOF' : 'isBOF';
    if (this.logbookScrollService[scrollServicePosition]) this.scrollWindowTo(position);
    else this.scrollTo(position);
  }

  addContent(isMessage = false) {
    this.tagEditorRef?.addTyped();
    const content = entryContentFromEditorHtml(
      this.editorContentRef.editorInstance.getData(),
      this.editorContentRef.editorInstance.fileAttachments,
      document.baseURI,
    );

    if (content != null) {
      const notification: ChangeStreamNotification = { ...content, linkType: LinkType.PARAGRAPH };
      notification.parentId = this.config.filter.targetId;
      notification.isMessage = isMessage;
      notification.tags = this.tagEditorRef.tag.map((tag) => tag.name);

      this.forceScrollToEnd = matchesFeed(this.config.filter, notification);
      this.submitContent(notification);
      this.editorContentRef.editorInstance.setData('');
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

    this.dialog.openDialogs
      .filter(
        (dialogRef) =>
          dialogRef.componentInstance instanceof AddContentComponent &&
          dialogRef.componentInstance.originId === this.originId,
      )
      .forEach((dialogRef) => {
        dialogRef.componentInstance.sendEditDelitionMessage();
        dialogRef.close();
      });
    if (this.currentViewSubscription != null) {
      this.currentViewSubscription.unsubscribe();
    }

    if (this.dataService != null) {
      this.dataService.unsubscribe();
    }

    this.subscriptions.forEach((element) => {
      element.unsubscribe();
    });
  }
}

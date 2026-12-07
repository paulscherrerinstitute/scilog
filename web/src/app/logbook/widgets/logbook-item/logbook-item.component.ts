import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  Input,
  OnInit,
  QueryList,
  Renderer2,
  ViewChild,
  ViewChildren,
  AfterViewInit,
  OnDestroy,
  ChangeDetectionStrategy,
} from '@angular/core';
import { ChangeStreamService } from '@shared/change-stream.service';
import { ChangeStreamNotification } from '@shared/changestreamnotification.model';
import { HttpClient } from '@angular/common/http';
import { AddContentComponent } from '@shared/add-content/add-content.component';
import { AddContentService } from '@shared/add-content.service';
import { MatDialogConfig, MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { v4 as uuid } from 'uuid';
import { Basesnippets, Filecontainer } from '@model/basesnippets';
import { SnippetComponent } from '@shared/snippet/snippet.component';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { Subject, Subscription, BehaviorSubject, concatMap, merge, catchError, EMPTY } from 'rxjs';
import { ActivatedRoute } from '@angular/router';
import { ViewsService } from '@shared/views.service';
import { ClassicEditor } from '@shared/ckeditor/editor';
import { CK5ImageUploadAdapter } from '@shared/ckeditor/ck5-image-upload-adapter';
import { entryContentFromEditorHtml } from '../../../entries/entry-content';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { debounceTime } from 'rxjs/operators';
import { TagEditorComponent } from '@shared/tag-editor/tag-editor.component';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { Hotkeys } from '@shared/hotkeys.service';
import { WidgetItemConfig } from '@model/config';
import { TagService } from '@shared/tag.service';
import { CKeditorConfig } from '@shared/ckeditor/ckeditor-config';
import { LogbookScrollService } from '@shared/logbook-scroll.service';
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

/** How long after the wheel, a key or a touch a scroll of the feed is taken for the reader's own. */
const READER_SCROLL_MS = 800;

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-logbook-item',
  templateUrl: './logbook-item.component.html',
  styleUrls: ['./logbook-item.component.scss'],
  providers: [ChangeStreamService, LogbookScrollService],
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

  showLoadingCircle = true;
  viewOption = 'widgets';
  message: ChangeStreamNotification;
  notifications: ChangeStreamNotification[] = [];
  array: ChangeStreamNotification[];
  key = 'defaultOrder';
  isOpen = false;
  selectedFile: File;
  subscriptions: Subscription[] = [];

  private _searchString: string = '';
  searchStringSubject: Subject<void> = new Subject();
  searchSnippetIndex: string = '';

  dataService: Subscription = null;
  changeStreamSubscriptions: Subscription[] = [];
  private destroyed = false;
  private readonly pendingSubsnippets = new Map<
    string,
    { snippet: Basesnippets; timer: ReturnType<typeof setTimeout> }
  >();
  postEntrySubscription: Subscription = null;
  currentViewSubscription: Subscription = null;
  logbookId: string;
  targetId: string;
  mobile: boolean = false;

  lastFunc: any;
  lastRan: any;
  dashboardView: boolean = true;

  modifiedMetadata = false;
  metadataPanelExpanded = false;
  tag: string[] = [];

  renderedHeights: number[] = [];
  editorClassRef: any = null;

  autoScrollFraction = 0.4; // fraction of viewport height (==clientHeight) in which auto scrolling is enabled
  messagesEnabled = false;
  searchObservable: BehaviorSubject<number> = null;
  isLightMode = false;
  isReadOnly = false;

  _snippetHeightRef = 0;
  _editorHeightRef = 0;
  showSearch = false;
  showSearchExpanded = false;

  forceScrollToEnd = false;

  logbookCount = 0;
  isDescending: boolean;

  /** A feed in ascending order follows its newest entry until the reader scrolls away from it. */
  private pinnedToEnd = true;
  readonly sendHint = `Send · ${sendKeysLabel()}`;
  private pinQueued = false;
  private readerScrollsUntil = 0;
  /** The day of the entry at the top of the feed, shown while scrolling. */
  dayChip = '';
  dayChipVisible = false;
  private dayChipTimer?: ReturnType<typeof setTimeout>;
  private firstVisibleSubscription: Subscription = null;
  /** The entries that arrived while the reader was somewhere else in the feed, by their id. */
  private readonly unseen = new Set<string>();
  /** The address that opens this feed at one entry; the entry's id goes at its end. */
  entryLinkBase = '';
  /** The entry the address of the page asks for, until the feed has gone to it. */
  private linkedEntry: string | null = null;
  private linkedEntrySeen: string | null = null;
  private feedRuns = false;

  @ViewChildren(SnippetComponent) childSnippets: QueryList<SnippetComponent>;

  @ViewChild('snippetContainer') snippetContainerRef: ElementRef;
  @ViewChild('editor') editorRef: ElementRef;
  @ViewChild('contentEditor') editorContentRef: CKEditorComponent;
  @ViewChild('tagEditor') tagEditorRef: TagEditorComponent;
  @ViewChild('searchSnippets') searchSnippetsRef: ElementRef;

  public Editor = ClassicEditor;
  public editorConfig = CKeditorConfig;
  dataEditor: any;

  constructor(
    private data: AddContentService,
    private notificationService: ChangeStreamService,
    public dialog: MatDialog,
    public logbookInfo: LogbookInfoService,
    private route: ActivatedRoute,
    private views: ViewsService,
    private renderer: Renderer2,
    private httpClient: HttpClient,
    private userPreferences: UserPreferencesService,
    private logbookItemDataService: LogbookItemDataService,
    private hotkeys: Hotkeys,
    private tagService: TagService,
    public logbookScrollService: LogbookScrollService,
    private scrollToElementService: ScrollToElementService,
    private cdr: ChangeDetectorRef,
    private snackBar: MatSnackBar,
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
    this.subscriptions.push(
      this.route.parent.url.subscribe((urlPath) => {
        if (typeof urlPath[1] != 'undefined') {
          this.logbookId = urlPath[1].path;
        }
      }),
    );
    if (this.logbookInfo.logbookInfo == null) {
      this.logbookInfo.getLogbookInfo(this.logbookId);
    }
  }

  ngOnInit(): void {
    this.isLightMode = localStorage.getItem('light-mode') == 'true';
    if (this.route.snapshot.queryParams.id) {
      this.dashboardView = false;
    }

    this.subscriptions.push(
      this.searchStringSubject.pipe(debounceTime(500)).subscribe(() => {
        this.logbookScrollService.reset();
      }),
    );

    // Read before the feed starts, so that a link to an entry is known when it does.
    this.subscriptions.push(
      this.route.queryParams.subscribe((params) => this.onLinkedEntry(params?.['entry'])),
    );

    this.updateViewSubscription();

    this.scrollToElement();
  }

  private searchJumpRequest = 0;

  private scrollToElement() {
    this.subscriptions.push(
      this.scrollToElementService.$selectedItem.subscribe(async (selection) => {
        const request = ++this.searchJumpRequest;
        const config = this.config;
        const id = selection?.event?.id;
        if (typeof id !== 'string' || config?.general?.title !== selection.config?.general?.title) {
          return;
        }

        await this.jumpToEntry(id, config, request);
      }),
    );
  }

  /**
   * Shows one entry of this feed. Resolves to false when the feed does not hold the entry, and to
   * null when a newer request took over on the way.
   */
  private async jumpToEntry(
    id: string,
    config: WidgetItemConfig,
    request = ++this.searchJumpRequest,
  ): Promise<boolean | null> {
    this.logbookScrollService.clearSearchAnchor();
    const index = await this.logbookItemDataService.getIndex(id, config);
    if (request !== this.searchJumpRequest) return null;
    if (!(index >= 0)) return false;
    // The reader asked to be taken elsewhere: the feed stops following its newest entry.
    this.pinnedToEnd = false;
    await this.goToSnippetIndex(index, () => request === this.searchJumpRequest);
    if (request === this.searchJumpRequest) {
      await this.logbookScrollService.anchorSearchResult(id);
    }
    return true;
  }

  /** The page's address names an entry: `...dashboard-item?id=1&entry=<id>`. */
  private onLinkedEntry(id: unknown) {
    const entry = typeof id === 'string' && id ? id : null;
    if (entry === this.linkedEntrySeen) return;
    this.linkedEntrySeen = entry;
    this.linkedEntry = entry;
    if (this.feedRuns) void this.openLinkedEntry();
  }

  /** Goes to the entry a link asked for: once, and only on the page that shows one feed. */
  private async openLinkedEntry() {
    const id = this.linkedEntry;
    if (!id || this.dashboardView) return;
    this.linkedEntry = null;
    let found: boolean | null;
    try {
      found = await this.jumpToEntry(id, this.config);
    } catch (error) {
      console.error('Failed to open the linked entry', error);
      found = false;
    }
    if (found === false && !this.destroyed) {
      this.snackBar.open(
        'The linked entry is not in this view. It may have been deleted, or the view leaves it out.',
        'Dismiss',
        { duration: 8000, verticalPosition: 'top' },
      );
    }
  }

  private updateEntryLinkBase() {
    const known = !!this.logbookId && Number.isInteger(Number(this.configIndex));
    this.entryLinkBase = known
      ? new URL(
          `logbooks/${encodeURIComponent(this.logbookId)}/dashboard-item?id=${Number(this.configIndex)}&entry=`,
          document.baseURI,
        ).href
      : '';
  }

  updateViewSubscription() {
    // console.log("Config: ", this.config);
    if (this.currentViewSubscription != null) {
      this.currentViewSubscription.unsubscribe();
    }
    this.currentViewSubscription = this.views.currentWidgetConfigs.subscribe(async (config) => {
      // console.log(config[this.configIndex].config);
      if (config != null) {
        this.clearPendingSubsnippets();
        ++this.searchJumpRequest;
        this.logbookScrollService.clearSearchAnchor();
        this.feedRuns = false;
        this.unseen.clear();
        this.updateEntryLinkBase();
        this.config = config[this.configIndex].config;
        this.isDescending = this.config?.view?.order[0]?.split(' ')?.[1] === 'DESC';
        // Decided before the entries are asked for: a jump made meanwhile ends the following.
        this.pinnedToEnd = !this.isDescending;
        this.targetId = this.config.filter.targetId;
        this.isReadOnly = this.config.general.readonly;
        await this.logbookScrollService.initialize(this.config);
        this.logbookCount = (await this.logbookItemDataService.getCount(this.config)).count;
        this.logbookScrollService.containerRef = this.snippetContainerRef;
        this.keepPinned();
        this.followFirstVisible();
        // console.log(res)
        this.startNotificationManager();
        this.feedRuns = true;
        void this.openLinkedEntry();
      }
    });
  }

  startNotificationManager() {
    if (typeof this.config != 'undefined') {
      if (this.changeStreamSubscriptions.length > 0) {
        this.changeStreamSubscriptions.forEach((sub) => sub.unsubscribe());
      }
      let logbooks = [this.config.filter.targetId, ...this.config.filter?.additionalLogbooks];
      this.changeStreamSubscriptions.push(
        merge(
          ...logbooks.map((log) =>
            this.notificationService.getNotification(log, this.config).pipe(
              catchError((error) => {
                console.error('Logbook notification stream failed', log, error);
                return EMPTY;
              }),
            ),
          ),
        )
          .pipe(
            // Finish each scroller mutation before processing the next notification.
            concatMap(async (notification) => {
              this.notifications.push(notification);
              try {
                await this.parseNotification(notification);
              } catch (error) {
                console.error('Failed to apply logbook update', error);
              }
            }),
          )
          .subscribe(),
      );

      if (this.dataService == null) {
        this.dataService = this.data.currentMessage.subscribe((message) => {
          // console.log(message);
          this.message = message;
          if (message != null && Object.keys(this.message).length != 0) {
            // console.log(this.message);
            this.submitContent(message);
            this.message = null;
          }
        });
      }
    }
  }

  async parseNotification(notification: ChangeStreamNotification) {
    switch (notification.operationType) {
      case 'update':
        // An entry that is deleted before the reader saw it is no longer one to go and see.
        if (notification.content?.deleted) this.unseen.delete(notification.id);
        const pending = this.pendingSubsnippets.get(notification.id);
        if (
          pending &&
          (this.findPos(notification, 'id', 'id', true).length === 2 ||
            (notification.content?.parentId && !notification.content.deleted))
        ) {
          // Rendered copies and parent changes must use the normal update path.
          this.removePendingSubsnippet(notification.id);
        } else if (pending && notification.content) {
          if (notification.content.deleted) this.removePendingSubsnippet(notification.id);
          else this.updateSnippetValues(notification.content, pending.snippet);
          return;
        }
        console.log('notification: ', notification);
        if (notification.content) {
          let updatePos = this.findPos(notification)[0];
          let isSubsnippet = false;
          let subPos: number[];
          if (updatePos == this.childSnippets.toArray().length) {
            subPos = this.findPos(notification, 'id', 'id', true);
            isSubsnippet = true;
            console.log(subPos);
          }
          // deleting elements is communicated by special tags. If they are present, delete the element
          if (
            notification.content.deleted ||
            (this.config.filter?.tags?.length > 0 &&
              !this.config.filter.tags.some((tag: string) =>
                notification.content.tags?.includes(tag),
              )) ||
            this.config.filter.excludeTags?.some((tag: string) =>
              notification.content.tags?.includes(tag),
            )
          ) {
            if (isSubsnippet && subPos.length == 2) {
              // subsnippets don't have a viewport index so we can / have to update the childSnippet directly.
              // However, afterwards we need to make sure that viewport's height is updated
              console.log('delete subsnippet:', subPos);
              this.childSnippets.toArray()[subPos[0]].snippet.subsnippets.splice(subPos[1], 1);
              this.logbookScrollService.updateViewportEstimate(); // update current viewport's buffer size estimate
            } else {
              // first-level snippets can be removed directly by using the datasource adapter
              console.log('deleting snippet:', updatePos);
              this.logbookScrollService.remove(notification.id);
              this.logbookCount -= 1;
            }
          } else if (notification.content.parentId) {
            // if the parentID changed, we have to get the snippet from the DB
            let snippetTmp = await this.logbookItemDataService.getBasesnippet(notification.id);
            console.log('restored snippet: ', snippetTmp);
            notification.operationType = 'insert';
            notification.content = snippetTmp;
            await this.parseNotification(notification);
          } else {
            // true update
            // we only need to update already rendered elements. The data is anyway already up to date in the backend
            if (subPos?.length === 2) {
              const snippetPos = this.childSnippets.toArray()[subPos[0]].snippet;
              const subSnippet = snippetPos.subsnippets[subPos[1]];
              this.updateSnippetValues(notification.content, subSnippet);
              snippetPos.subsnippets = [subSnippet];
            }
            if (updatePos < this.childSnippets.toArray().length) {
              let updateEntry = this.childSnippets.toArray()[updatePos];
              console.log(updatePos);
              this.updateSnippetValues(notification.content, updateEntry.snippet);
              console.log('updated array at pos ', updatePos);
              updateEntry.updateContent();
            }
            this.logbookScrollService.updateViewportEstimate();
          }
        }

        break;
      case 'insert':
        if (notification.content.snippetType === 'edit') {
          return await this.fireEditCondition(notification);
        }
        if (
          notification.content.snippetType == 'paragraph' ||
          notification.content.snippetType == 'image'
        ) {
          // first check if the incoming message satisfies the current filters
          let snippetsFiltered = this.applyFilters([notification.content]);
          console.log('SnippetsFiltered:', snippetsFiltered);
          if (snippetsFiltered.length > 0) {
            if (!['quote', 'comment'].includes(notification.content.linkType)) {
              for (const [id, pending] of this.pendingSubsnippets) {
                if (pending.snippet.parentId !== notification.content.id) continue;
                this.attachSubsnippet(notification.content, pending.snippet);
                this.removePendingSubsnippet(id);
              }
            }
            if (
              this.childSnippets.toArray().length == 0 &&
              !['quote', 'comment'].includes(notification.content.linkType)
            ) {
              await this.logbookScrollService.appendToEOF(notification.content);
            } else {
              let pos: number;
              switch (notification.content?.linkType) {
                case 'quote':
                case 'comment':
                  const config = this.config;
                  await this.logbookScrollService.relax();
                  if (this.destroyed || this.config !== config) return;
                  pos = this.findPos(notification.content, 'id', 'parentId')[0];
                  if (pos < this.childSnippets.toArray().length) {
                    this.removePendingSubsnippet(notification.content.id);
                    this.attachSubsnippet(
                      this.childSnippets.toArray()[pos].snippet,
                      notification.content,
                    );
                  } else {
                    this.bufferSubsnippet(notification.content);
                  }
                  break;
                case 'paragraph':
                  // pos = this.insertIntoSortedArray(notification.content);
                  // console.log(pos);
                  console.log(notification.content);
                  let _descending = this.isDescending;
                  const firstOrder = this.snippetAtFeedEnd('first').snippet.defaultOrder;
                  const lastOrder = this.snippetAtFeedEnd('last').snippet.defaultOrder;
                  let _bof = _descending
                    ? notification.content.defaultOrder > firstOrder
                    : notification.content.defaultOrder < firstOrder;
                  let _eof = _descending
                    ? notification.content.defaultOrder < lastOrder
                    : notification.content.defaultOrder > lastOrder;
                  if (this.logbookScrollService.isBOF && _bof) {
                    console.log('prepending to BOF');
                    await this.logbookScrollService.prependToBOF(notification.content);
                    // let autoScrollEnabled = ((this.snippetContainerRef.nativeElement.scrollHeight - this.snippetContainerRef.nativeElement.scrollTop - this.snippetContainerRef.nativeElement.clientHeight < this.autoScrollFraction*this.snippetContainerRef.nativeElement.clientHeight))? true: false;
                    if (true) {
                      setTimeout(() => {
                        this.snippetContainerRef.nativeElement.scrollTop = 0;
                      }, 50);
                    }
                  } else if (this.logbookScrollService.isEOF && _eof) {
                    console.log('appending to EOF');
                    console.log(notification.content);
                    await this.logbookScrollService.appendToEOF(notification.content);
                    let autoScrollEnabled = this.isAt('end', this.autoScrollFraction, 0);
                    console.log('autoscroll: ', autoScrollEnabled);
                    if (autoScrollEnabled || this.forceScrollToEnd) {
                      console.log('scheduling scrolling to EOF');
                      this.logbookScrollService.scrollToEnd = true;
                      // await this.logbookScrollService.isLoaded$;
                      setTimeout(() => {
                        console.log('scrolling to EOF');
                        this.scrollWindowTo('end');
                      }, 50);
                    } else {
                      // The reader is further up and stays there: the button to the newest
                      // entry says how many arrived meanwhile.
                      this.unseen.add(notification.content.id);
                    }
                  } else {
                    if (
                      notification.content.defaultOrder > firstOrder &&
                      notification.content.defaultOrder < lastOrder
                    ) {
                      console.log('inserting between rendered items');
                    }
                    if (this.forceScrollToEnd) {
                      console.log('scrolling to new item');
                      await this.scrollTo('end');
                    } else {
                      await this.logbookScrollService.appendToEOF(notification.content);
                      this.unseen.add(notification.content.id);
                    }
                  }
                  break;

                default:
                  break;
              }
            }
            // add tags
            if (notification.content?.tags) {
              this.tagService.addTags(notification.content.tags);
            }
          }
        }
        break;
      case 'delete':
        console.log('delete');
        break;
      default:
        break;
    }
  }

  private bufferSubsnippet(snippet: Basesnippets) {
    if (!snippet.id || !snippet.parentId || this.pendingSubsnippets.has(snippet.id)) return;
    if (this.pendingSubsnippets.size >= 50) {
      this.removePendingSubsnippet(this.pendingSubsnippets.keys().next().value);
    }
    const id = snippet.id;
    const timer = setTimeout(() => this.removePendingSubsnippet(id), 5000);
    this.pendingSubsnippets.set(id, { snippet, timer });
  }

  private removePendingSubsnippet(id: string) {
    const pending = this.pendingSubsnippets.get(id);
    if (pending) clearTimeout(pending.timer);
    this.pendingSubsnippets.delete(id);
  }

  private clearPendingSubsnippets() {
    for (const id of this.pendingSubsnippets.keys()) this.removePendingSubsnippet(id);
  }

  private attachSubsnippet(parent: Basesnippets, child: Basesnippets) {
    if (!parent.subsnippets?.some(({ id }) => id === child.id)) {
      parent.subsnippets = [...(parent.subsnippets ?? []), child];
    }
  }

  private async scrollTo(position: 'end' | 'start') {
    const request = this.searchJumpRequest;
    let positionIndex = 0;
    if (position === 'end') {
      this.forceScrollToEnd = false;
      positionIndex = (await this.logbookItemDataService.getCount(this.config)).count - 1;
    }
    if (request !== this.searchJumpRequest) return;
    await this.logbookScrollService.goToSnippetIndex(positionIndex, () => {
      if (request !== this.searchJumpRequest) return;
      this.logbookScrollService.datasource.adapter.relax(() => {
        setTimeout(() => {
          if (request === this.searchJumpRequest) this.scrollWindowTo(position);
        }, 50);
      });
    });
  }

  private scrollWindowTo(position: 'end' | 'start') {
    this.snippetContainerRef.nativeElement.scrollTop =
      position === 'end' ? this.snippetContainerRef.nativeElement.scrollHeight : 0;
  }

  private updateSnippetValues(content: Basesnippets, snippet: Basesnippets) {
    for (const key in content) {
      snippet[key] = content[key];
    }
  }

  // private updateSnippetValues(notification: ChangeStreamNotification, subSnippet: any) {
  //   for (const key in notification.content) {
  //     subSnippet[key] = notification.content[key];
  //   }
  // }

  submitContent(msg: ChangeStreamNotification) {
    // in the future, this should be extended to support inserting snippets below/above other snippets
    // for now, I just take the last array entry
    let referenceEntry: ChangeStreamNotification = {};
    referenceEntry.ownerGroup = this.logbookInfo.logbookInfo.ownerGroup;
    referenceEntry.accessGroups = this.logbookInfo.logbookInfo.accessGroups;
    referenceEntry.isPrivate = this.logbookInfo.logbookInfo.isPrivate;
    if (msg.snippetType === 'edit') {
      // POST -- EDIT SNIPPET
      let payload: ChangeStreamNotification = this._prepareEditPostPayload(referenceEntry, msg);
      this.logbookItemDataService.uploadParagraph(payload);
    } else if (typeof msg.id != 'undefined' && msg.id != '') {
      // PATCH -- UPDATE SNIPPET
      let payload = this._preparePatchPayload(referenceEntry, msg);
      this.logbookItemDataService.uploadParagraph(payload, msg.id);
    } else {
      // POST -- NEW SNIPPET
      let payload = this._preparePostPayload(referenceEntry, msg);
      this.logbookItemDataService.uploadParagraph(payload);
    }

    this.modifiedMetadata = false;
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

  async fireEditCondition(notification: ChangeStreamNotification) {
    const pos = this.findPos(
      notification.content,
      'id',
      'parentId',
      notification.content.linkType === LinkType.COMMENT,
    );
    let posChild: SnippetComponent | Basesnippets = this.childSnippets.toArray()[pos[0]];
    if (pos.length === 2) {
      posChild = (posChild as SnippetComponent).snippet.subsnippets[pos[1]] as Basesnippets;
      posChild.snippetType = 'paragraph';
    }
    posChild.subsnippets = [
      ...(posChild.subsnippets ?? []).filter((s) => s.snippetType !== 'edit'),
      notification.content,
    ];
  }

  applyFilters(snippets: Basesnippets[]) {
    return snippets.filter((snippet) => {
      let includeSnippet = true;
      if (snippet.linkType && (snippet.linkType == 'comment' || snippet.linkType == 'quote')) {
        return includeSnippet;
      }
      if (this.config.filter.tags?.length > 0) {
        this.config.filter.tags.forEach((tag) => {
          if (!snippet.tags.includes(tag)) {
            includeSnippet = false;
          }
        });
      }
      if (!includeSnippet) {
        return includeSnippet;
      }
      if (this.config.filter.excludeTags?.length > 0) {
        this.config.filter.excludeTags.forEach((tag) => {
          if (snippet.tags.includes(tag)) {
            includeSnippet = false;
          }
        });
      }
      if (!includeSnippet) {
        return includeSnippet;
      }
      if (typeof this.config.filter.targetId != 'undefined') {
        let logbookIds = [this.config.filter.targetId, ...this.config.filter.additionalLogbooks];
        return logbookIds.includes(snippet.parentId);
      }
      return includeSnippet;
    });
  }

  findPos(
    newInput: ChangeStreamNotification,
    tagOld: string = 'id',
    tagNew: string = 'id',
    subsnippets: boolean = false,
  ) {
    // console.log(newInput);
    if (subsnippets) {
      for (let index = 0; index < this.childSnippets.toArray().length; index++) {
        if (this.childSnippets.toArray()[index].snippet.subsnippets) {
          for (
            let indexSub = 0;
            indexSub < this.childSnippets.toArray()[index].snippet.subsnippets.length;
            indexSub++
          ) {
            if (
              this.childSnippets.toArray()[index].snippet.subsnippets[indexSub][tagOld] ==
              newInput[tagNew]
            ) {
              return [index, indexSub];
            }
          }
        }
      }
    } else {
      console.log('no subsnippets');
      for (let index = 0; index < this.childSnippets.toArray().length; index++) {
        if (this.childSnippets.toArray()[index].snippet[tagOld] == newInput[tagNew]) {
          // console.log("found index", index);
          return [index];
        }
      }
    }

    console.log('could not find entry');
    return [this.childSnippets.toArray().length];
  }

  changeView(viewType: string) {
    this.viewOption = viewType;
  }

  closeToolSelection() {
    this.isOpen = false;
  }
  toggle() {
    this.isOpen = !this.isOpen;
  }

  toggleSearch() {
    this.showSearchExpanded = !this.showSearchExpanded;
    if (!this.showSearchExpanded) {
      setTimeout(() => {
        this.showSearch = false;
      }, 200);
    } else {
      this.showSearch = true;
    }
  }

  /**
   * The entry that stands first or last in the feed. The query list keeps the entries in the
   * order the list drew them, and a feed that opens at its newest entry draws the older ones
   * afterwards, so the ends of that list are not the ends of the page.
   */
  private snippetAtFeedEnd(end: 'first' | 'last'): SnippetComponent | undefined {
    let found: SnippetComponent | undefined;
    let foundAt = 0;
    (this.childSnippets?.toArray() ?? []).forEach((entry, drawn) => {
      // An entry knows its place in the feed; a list without places counts in its own order.
      const at = typeof entry.index === 'number' ? entry.index : drawn;
      if (found === undefined || (end === 'last' ? at >= foundAt : at < foundAt)) {
        found = entry;
        foundAt = at;
      }
    });
    return found;
  }

  openDialog() {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.disableClose = true;
    dialogConfig.data = {
      // A new entry starts with the tags of the newest entry on the page.
      defaultTags: this.snippetAtFeedEnd(this.isDescending ? 'first' : 'last')?.snippet?.tags,
      config: this.config,
    };
    const dialogRef = this.dialog.open(AddContentComponent, dialogConfig);
  }

  addSnippet(event) {
    this.openDialog();

    this.isOpen = false;
  }

  onFileChanged($event) {
    console.log($event.target);
    console.log((this.selectedFile = $event.target.files[0]));
    let fileHash = uuid();
    let snippetFiles: Filecontainer[] = [];
    let file: Filecontainer = {
      fileExtension: 'image/' + this.selectedFile.name.split('.')[1],
      file: this.selectedFile,
      fileHash: fileHash,
    };
    snippetFiles.push(file);

    var notification: ChangeStreamNotification = {
      parentId: this.targetId,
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
    // The editor's mark hangs on <body>; it follows the text area only when told that it moved.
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

  /**
   * The feed and the composer share the height through CSS. What is left to do when that space
   * changes is to keep the composer's edges on the feed's, and the newest entry in view.
   */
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

  /**
   * Remembers whether the reader is at the newest entry, and shows which day is in view. Only the
   * reader leaves the newest entry: the feed also scrolls while entries and images arrive in it,
   * and that must not end the following.
   */
  onFeedScroll() {
    const feed: HTMLElement | undefined = this.snippetContainerRef?.nativeElement;
    if (!feed) return;
    const now = performance.now();
    if (feed.scrollHeight - feed.clientHeight - feed.scrollTop < 48) {
      // A list that is being replaced holds nothing for a moment, and nothing is as far down as
      // it goes. Only the end of the entries is the newest entry.
      if (this.logbookScrollService.datasource?.adapter?.eof) {
        this.pinnedToEnd = true;
        if (!this.isDescending) this.unseen.clear();
      }
    } else if (now < this.readerScrollsUntil) {
      this.pinnedToEnd = false;
      // a fling or a held key goes on scrolling after the last touch
      this.readerScrollsUntil = now + READER_SCROLL_MS;
    }
    // With the newest entry on top, the top of the list is where the new ones are.
    if (
      this.isDescending &&
      feed.scrollTop < 48 &&
      this.logbookScrollService.datasource?.adapter?.bof
    ) {
      this.unseen.clear();
    }
    if (!this.dayChip) return;
    this.dayChipVisible = true;
    clearTimeout(this.dayChipTimer);
    this.dayChipTimer = setTimeout(() => (this.dayChipVisible = false), 1400);
  }

  /** An entry changed height: an image arrived, a comment was added, a code block got its colours. */
  onEntryResized() {
    this.logbookScrollService.onEntryResized();
    this.keepPinned();
  }

  /**
   * Stays at the newest entry while the reader has not scrolled away from it. The feed is moved
   * with the change: a new height is reported after the layout and before the frame is painted,
   * so the place the growth pushed the feed to is never shown. Waiting for the next frame showed
   * it, once for every image that arrived. One more look a frame later catches what the list
   * moves on its own after that.
   */
  private keepPinned() {
    if (!this.pinnedToEnd || this.isDescending) return;
    if (!this.logbookScrollService.datasource?.adapter?.eof) return;
    if (!this.snippetContainerRef?.nativeElement) return;
    this.scrollWindowTo('end');
    if (this.pinQueued) return;
    this.pinQueued = true;
    requestAnimationFrame(() => {
      this.pinQueued = false;
      if (this.destroyed || !this.pinnedToEnd || !this.snippetContainerRef?.nativeElement) return;
      this.scrollWindowTo('end');
    });
  }

  private followFirstVisible() {
    if (this.firstVisibleSubscription) return;
    const firstVisible$ = this.logbookScrollService.datasource?.adapter?.firstVisible$;
    if (!firstVisible$) return;
    this.firstVisibleSubscription = firstVisible$.subscribe((item) => {
      const createdAt = (item?.data as Basesnippets)?.createdAt;
      if (createdAt) this.dayChip = dayHeading(createdAt);
    });
  }

  /** The groups a new entry is shared with: the owner group first, then the other access groups. */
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

  /** How many entries arrived while the reader was somewhere else in the feed. */
  get newEntries(): number {
    return this.unseen.size;
  }

  /** "1 new entry", "3 new entries": what the button to the newest entry says. */
  get newEntriesLabel(): string {
    return this.newEntries === 1 ? '1 new entry' : `${this.newEntries} new entries`;
  }

  /** True while the composer holds text that has not been sent. */
  hasDraft(): boolean {
    return !!this.editorContentRef?.editorInstance?.getData?.()?.trim();
  }

  /** True once the feed has loaded and holds no entry at all. */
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
    this.cdr.detectChanges();
  }

  onEditorReady($event: any) {
    $event.ui
      .getEditableElement()
      .parentElement.insertBefore($event.ui.view.toolbar.element, $event.ui.getEditableElement());
    $event.plugins.get('FileRepository').createUploadAdapter = (loader) => {
      return new CK5ImageUploadAdapter(loader, this.httpClient);
    };
    // Ready to type on a desktop. On a touch screen focusing would open the keyboard unasked.
    if (window.matchMedia?.('(pointer: fine)').matches ?? true) $event.editing.view.focus();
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

  setFocusToSearch() {
    this.searchSnippetsRef.nativeElement.focus();
  }

  async goToSnippetIndex(index: number, isCurrent = () => true) {
    await this.logbookScrollService.goToSnippetIndex(index, (index: number) => {
      if (!isCurrent()) return;
      this.childSnippets.toArray().forEach((element) => {
        if (element.index == index) {
          element.highlightSnippetBorder();
        }
      });
    });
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

  /** The wheel, a key, a finger or the scrollbar: the scrolling that follows is the reader's own. */
  onReaderInput() {
    this.cancelSearchJump();
    this.readerScrollsUntil = performance.now() + READER_SCROLL_MS;
  }

  cancelSearchJump() {
    ++this.searchJumpRequest;
    this.logbookScrollService.clearSearchAnchor();
  }

  scrollOnClickTo(position: 'end' | 'start') {
    this.cancelSearchJump();
    this.unseen.clear();
    const scrollServicePosition = position === 'end' ? 'isEOF' : 'isBOF';
    if (this.logbookScrollService[scrollServicePosition]) this.scrollWindowTo(position);
    else this.scrollTo(position);
  }

  addContent(isMessage = false) {
    this.forceScrollToEnd = true;
    const content = entryContentFromEditorHtml(
      this.editorContentRef.editorInstance.getData(),
      this.editorContentRef.editorInstance.fileAttachments,
      document.baseURI,
    );

    if (content != null) {
      const notification: ChangeStreamNotification = { ...content, linkType: LinkType.PARAGRAPH };
      notification.parentId = this.targetId;
      notification.isMessage = isMessage;
      // The tags under the editor stay as they are sent: they are the tags of the newest entry
      // from here on. Setting them from the drawn entries at this point brought back the tags of
      // the entry before, so that every second entry of a series went out with the old tags.
      notification.tags = this.tagEditorRef.tag.map((tag) => tag.name);

      this.submitContent(notification);
      this.editorContentRef.editorInstance.setData('');
    }
  }

  snippetIsLoading(status: boolean, id: string) {
    console.log(status, id);
    this.logbookScrollService.setItemStatus(id, status);
  }
  // updateTags(tags: string[]) {
  //   this.tag = tags;
  //   this.modifiedMetadata = true;
  // }

  // updateEditorTags() {
  //   console.log(this.childSnippets.last.snippet.tags)
  //   if (this.childSnippets.last.snippet.tags) {
  //     this.tag = this.childSnippets.last.snippet.tags;
  //     this.tagEditorRef.tagIn = this.tag;
  //     this.tagEditorRef.loadData();
  //   }
  // }

  public get searchString(): string {
    return this._searchString;
  }
  public set searchString(value: string) {
    this.logbookItemDataService.searchString = value;
    this._searchString = value;
    this.searchStringSubject.next();
  }

  _indexOrder(i: number) {
    if (this.isDescending) {
      return this.logbookCount - i;
    }
    return i + 1;
  }

  ngOnDestroy() {
    this.clearPendingSubsnippets();
    ++this.searchJumpRequest;
    this.destroyed = true;
    clearTimeout(this.dayChipTimer);
    this.firstVisibleSubscription?.unsubscribe();
    if (this.currentViewSubscription != null) {
      this.currentViewSubscription.unsubscribe();
    }
    if (this.changeStreamSubscriptions.length > 0) {
      this.changeStreamSubscriptions.forEach((sub) => sub.unsubscribe());
    }
    if (this.dataService != null) {
      this.dataService.unsubscribe();
    }

    console.log('unsubscribe: ', this.subscriptions.length);
    this.subscriptions.forEach((element) => {
      element.unsubscribe();
    });
  }
}

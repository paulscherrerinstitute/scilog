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
  signal,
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

const READER_SCROLL_MS = 800;

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-logbook-item',
  templateUrl: './logbook-item.component.html',
  styleUrls: ['./logbook-item.component.scss'],
  providers: [LogbookScrollService],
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

  showLoadingCircle = true;
  viewOption = 'widgets';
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
  private sending = 0;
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
  readonly composerRests = signal(true);
  private composerTimer?: ReturnType<typeof setTimeout>;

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

  private pinnedToEnd = true;
  readonly sendHint = `Send · ${sendKeysLabel()}`;
  private pinQueued = false;
  private readerScrollsUntil = 0;
  private lastScrollTop = 0;
  readonly dayChip = signal('');
  private firstVisibleAt?: Basesnippets['createdAt'];
  dayChipVisible = false;
  private dayChipTimer?: ReturnType<typeof setTimeout>;
  private firstVisibleSubscription: Subscription = null;
  private readonly unseen = new Set<string>();
  entryLinkBase = '';
  private linkedEntry: string | null = null;
  private linkedEntrySeen: string | null = null;
  private linkedEntryOpening: string | null = null;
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

    this.dataService?.unsubscribe();
    this.dataService = this.data.handleMessages(this.originId, (message) =>
      this.submitContent(message),
    );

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

  private viewInitialization = 0;
  private async jumpToEntry(
    id: string,
    config: WidgetItemConfig,
    request = ++this.searchJumpRequest,
  ): Promise<boolean | null> {
    this.logbookScrollService.clearSearchAnchor();
    const pinnedBefore = this.pinnedToEnd;
    this.pinnedToEnd = false;
    const index = await this.logbookItemDataService.getIndex(id, config);
    if (request !== this.searchJumpRequest) return null;
    if (!(index >= 0)) {
      this.pinnedToEnd = pinnedBefore;
      return false;
    }
    await this.goToSnippetIndex(index, () => request === this.searchJumpRequest);
    if (request === this.searchJumpRequest) {
      await this.logbookScrollService.anchorSearchResult(id);
    }
    return true;
  }

  private onLinkedEntry(id: unknown) {
    const entry = typeof id === 'string' && id ? id : null;
    if (entry === this.linkedEntrySeen) return;
    this.linkedEntrySeen = entry;
    if (this.linkedEntryOpening) {
      this.linkedEntryOpening = null;
      this.cancelSearchJump();
    }
    this.linkedEntry = entry;
    if (this.feedRuns) void this.openLinkedEntry();
  }

  private async openLinkedEntry() {
    const id = this.linkedEntry;
    if (!id || this.dashboardView) return;
    this.linkedEntry = null;
    this.linkedEntryOpening = id;
    const request = ++this.searchJumpRequest;
    let message = '';
    try {
      if ((await this.jumpToEntry(id, this.config, request)) === false) {
        message =
          'The linked entry is not in this view. It may have been deleted, or the view leaves it out.';
      }
    } catch (error) {
      console.error('Failed to open the linked entry', error);
      if (request === this.searchJumpRequest) {
        message = 'The linked entry could not be opened. Reload the page to try again.';
      }
    }
    if (this.linkedEntryOpening === id) this.linkedEntryOpening = null;
    if (message && !this.destroyed) {
      this.snackBar.open(message, 'Dismiss', { duration: 8000, verticalPosition: 'top' });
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
    ++this.viewInitialization;
    // console.log("Config: ", this.config);
    if (this.currentViewSubscription != null) {
      this.currentViewSubscription.unsubscribe();
    }
    this.currentViewSubscription = this.views.currentWidgetConfigs.subscribe(async (config) => {
      const initialization = ++this.viewInitialization;
      // console.log(config[this.configIndex].config);
      if (config != null) {
        this.clearPendingSubsnippets();
        if (this.linkedEntryOpening) {
          this.linkedEntry = this.linkedEntryOpening;
          this.linkedEntryOpening = null;
        }
        ++this.searchJumpRequest;
        this.logbookScrollService.clearSearchAnchor();
        this.feedRuns = false;
        this.unseen.clear();
        this.updateEntryLinkBase();
        this.config = config[this.configIndex].config;
        this.isDescending = this.config?.view?.order[0]?.split(' ')?.[1] === 'DESC';
        this.pinnedToEnd = !this.isDescending;
        this.targetId = this.config.filter.targetId;
        this.isReadOnly = this.config.general.readonly;
        const currentConfig = this.config;
        const isCurrent = (): boolean =>
          !this.destroyed && initialization === this.viewInitialization;
        await this.logbookScrollService.initialize(currentConfig, isCurrent);
        if (!isCurrent()) return;
        const { count } = await this.logbookItemDataService.getCount(currentConfig);
        if (!isCurrent()) return;
        this.logbookCount = count;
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
    if (this.destroyed) return;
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
    }
  }

  async parseNotification(notification: ChangeStreamNotification) {
    switch (notification.operationType) {
      case 'replace': {
        const config = this.config;
        const { count } = await this.logbookItemDataService.getCount(config);
        if (this.destroyed || this.config !== config) return;
        this.clearPendingSubsnippets();
        this.logbookCount = count;
        await this.logbookScrollService.reload();
        break;
      }
      case 'update':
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
              this.unseen.delete(notification.id);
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
                  const shownConfig = this.config;
                  const stillShown = () => !this.destroyed && this.config === shownConfig;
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
                    const follow =
                      !_descending || this.forceScrollToEnd || this.isAt('start', 0, 48);
                    await this.logbookScrollService.prependToBOF(notification.content);
                    if (!stillShown()) return;
                    if (follow) {
                      setTimeout(() => {
                        this.snippetContainerRef.nativeElement.scrollTop = 0;
                      }, 50);
                    } else {
                      this.unseen.add(notification.content.id);
                    }
                  } else if (this.logbookScrollService.isEOF && _eof) {
                    console.log('appending to EOF');
                    console.log(notification.content);
                    await this.logbookScrollService.appendToEOF(notification.content);
                    if (!stillShown()) return;
                    if (this.pinnedToEnd || this.forceScrollToEnd) {
                      this.pinnedToEnd = true;
                      this.logbookScrollService.scrollToEnd = true;
                      setTimeout(() => {
                        if (!this.destroyed && this.pinnedToEnd) this.scrollWindowTo('end');
                      }, 50);
                    } else {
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
                      if (!stillShown()) return;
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
          if (request !== this.searchJumpRequest) return;
          this.unseen.clear();
          this.scrollWindowTo(position);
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
    const referenceEntry: ChangeStreamNotification = {
      ownerGroup: this.logbookInfo.logbookInfo.ownerGroup,
      accessGroups: this.logbookInfo.logbookInfo.accessGroups,
      isPrivate: this.logbookInfo.logbookInfo.isPrivate,
    };

    let upload: Promise<unknown>;
    if (msg.snippetType === 'edit') {
      const payload = this._prepareEditPostPayload(referenceEntry, msg);
      upload = this.logbookItemDataService.uploadParagraph(payload);
    } else if (typeof msg.id !== 'undefined' && msg.id !== '') {
      const payload = this._preparePatchPayload(referenceEntry, msg);
      upload = this.logbookItemDataService.uploadParagraph(payload, msg.id);
    } else {
      const payload = this._preparePostPayload(referenceEntry, msg);
      upload = this.logbookItemDataService.uploadParagraph(payload);
    }
    this.sending++;
    Promise.resolve(upload).then(
      () => this.sending--,
      (error) => {
        this.sending--;
        console.error('The entry could not be sent', error);
      },
    );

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

  private newestTags(): string[] | undefined {
    const adapter = this.logbookScrollService.datasource?.adapter;
    if (!(this.isDescending ? adapter?.bof : adapter?.eof)) return undefined;
    return this.snippetAtFeedEnd(this.isDescending ? 'first' : 'last')?.snippet?.tags;
  }

  private snippetAtFeedEnd(end: 'first' | 'last'): SnippetComponent | undefined {
    let found: SnippetComponent | undefined;
    let foundAt = 0;
    (this.childSnippets?.toArray() ?? []).forEach((entry, drawn) => {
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
      defaultTags: this.newestTags(),
      config: this.config,
      originId: this.originId,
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
    this.keepPinned();
  }

  onFeedScroll() {
    const feed: HTMLElement | undefined = this.snippetContainerRef?.nativeElement;
    if (!feed) return;
    const now = performance.now();
    const reader = now < this.readerScrollsUntil;
    const up = feed.scrollTop < this.lastScrollTop;
    this.lastScrollTop = feed.scrollTop;
    if (reader) this.readerScrollsUntil = now + READER_SCROLL_MS;
    if (reader && up) {
      this.pinnedToEnd = false;
    } else if (feed.scrollHeight - feed.clientHeight - feed.scrollTop < 48) {
      if (this.logbookScrollService.datasource?.adapter?.eof) {
        if (reader) this.pinnedToEnd = true;
        if (!this.isDescending) this.unseen.clear();
      }
    } else if (reader) {
      this.pinnedToEnd = false;
    }
    if (
      this.isDescending &&
      feed.scrollTop < 48 &&
      this.logbookScrollService.datasource?.adapter?.bof
    ) {
      this.unseen.clear();
    }
    this.dayChip.set(dayHeading(this.firstVisibleAt));
    if (!this.dayChip()) return;
    this.dayChipVisible = true;
    clearTimeout(this.dayChipTimer);
    this.dayChipTimer = setTimeout(() => (this.dayChipVisible = false), 1400);
  }

  onEntryResized() {
    this.logbookScrollService.onEntryResized();
    this.keepPinned();
  }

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
      if (!this.logbookScrollService.datasource?.adapter?.eof) return;
      this.scrollWindowTo('end');
    });
  }

  private followFirstVisible() {
    if (this.firstVisibleSubscription) return;
    const firstVisible$ = this.logbookScrollService.datasource?.adapter?.firstVisible$;
    if (!firstVisible$) return;
    this.firstVisibleSubscription = firstVisible$.subscribe((item) => {
      this.firstVisibleAt = (item?.data as Basesnippets)?.createdAt;
      this.dayChip.set(dayHeading(this.firstVisibleAt));
    });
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

  get newEntries(): number {
    return this.unseen.size;
  }

  get newEntriesLabel(): string {
    return this.newEntries === 1 ? '1 new entry' : `${this.newEntries} new entries`;
  }

  hasDraft(): boolean {
    return !!this.editorContentRef?.editorInstance?.getData?.()?.trim();
  }

  hasUnsent(): boolean {
    if (this.hasDraft() || this.sending > 0) return true;
    return this.dialog.openDialogs.some(
      (dialogRef) =>
        dialogRef.componentInstance instanceof AddContentComponent &&
        dialogRef.componentInstance.originId === this.originId &&
        dialogRef.componentInstance.hasUnsent(),
    );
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
    this.cdr.detectChanges();
  }

  onEditorReady($event: any) {
    $event.ui
      .getEditableElement()
      .parentElement.insertBefore($event.ui.view.toolbar.element, $event.ui.getEditableElement());
    $event.plugins.get('FileRepository').createUploadAdapter = (loader) => {
      return new CK5ImageUploadAdapter(loader, this.httpClient);
    };
    if (window.matchMedia?.('(pointer: fine)').matches ?? true) $event.editing.view.focus();
    this.editorClassRef = $event;
    $event.model?.document?.on('change:data', () => {
      if (this.hasDraft()) this.wakeComposer();
    });
    $event.ui.focusTracker?.on(
      'change:isFocused',
      (_event: unknown, _name: string, on: boolean) => {
        if (!on) this.restComposer();
      },
    );
  }

  wakeComposer() {
    clearTimeout(this.composerTimer);
    this.composerRests.set(false);
  }

  onComposerKey(event: KeyboardEvent) {
    if (!['Tab', 'Shift', 'Control', 'Meta'].includes(event.key)) this.wakeComposer();
  }

  restComposer() {
    clearTimeout(this.composerTimer);
    this.composerTimer = setTimeout(() => {
      const composer: HTMLElement | undefined = this.editorRef?.nativeElement;
      const inUse =
        this.editorClassRef?.ui?.focusTracker?.isFocused ||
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
    if (this.editorClassRef != null) {
      this.wakeComposer();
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
    this.pinnedToEnd = position === 'end' && !this.isDescending;
    const scrollServicePosition = position === 'end' ? 'isEOF' : 'isBOF';
    if (this.logbookScrollService[scrollServicePosition]) {
      this.unseen.clear();
      this.scrollWindowTo(position);
    } else this.scrollTo(position);
  }

  addContent(isMessage = false) {
    this.forceScrollToEnd = true;
    this.tagEditorRef?.addTyped();
    const content = entryContentFromEditorHtml(
      this.editorContentRef.editorInstance.getData(),
      this.editorContentRef.editorInstance.fileAttachments,
      document.baseURI,
    );

    if (content != null) {
      const notification: ChangeStreamNotification = { ...content, linkType: LinkType.PARAGRAPH };
      notification.parentId = this.targetId;
      notification.isMessage = isMessage;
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
    clearTimeout(this.composerTimer);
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

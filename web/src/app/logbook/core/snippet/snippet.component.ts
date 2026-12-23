import {
  Component,
  OnInit,
  Input,
  ElementRef,
  ViewChild,
  Output,
  EventEmitter,
  ChangeDetectorRef,
  SimpleChange,
  SimpleChanges,
  AfterContentInit,
  AfterViewChecked,
  OnDestroy,
  ChangeDetectionStrategy,
  viewChild,
} from '@angular/core';
import { ChangeStreamNotification } from '../changestreamnotification.model';
import { MatDialogConfig, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { AddContentComponent } from '../add-content/add-content.component';
import { Paragraphs, LinkType } from '@model/paragraphs';
import { BehaviorSubject, Subscription } from 'rxjs';
import { SnippetContentComponent } from './snippet-content/snippet-content.component';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { SnippetDashboardNameComponent } from './snippet-dashboard-name/snippet-dashboard-name.component';
import { SnippetInfoComponent } from './snippet-info/snippet-info.component';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { WidgetItemConfig } from '@model/config';
import { Edits } from 'src/app/core/model/edits';
import { Basesnippets } from 'src/app/core/model/basesnippets';
import { IsAllowedService } from 'src/app/overview/is-allowed.service';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIconButton } from '@angular/material/button';
import { Menu } from '@angular/aria/menu';
import { MENU } from 'src/app/core/menu/menu';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Clipboard } from '@angular/cdk/clipboard';
import { SearchRequestService } from 'src/app/core/search-request.service';
import { domainPart, initialsOf, localPart, toneOf } from 'src/app/core/format/people';
import { clockTime, dayLabel, fullDateTime } from 'src/app/core/format/time';
import { confirmWith } from 'src/app/core/confirm/confirm-dialog.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-snippet',
  templateUrl: './snippet.component.html',
  styleUrls: ['./snippet.component.scss'],
  providers: [IsAllowedService],
  imports: [MatIcon, MatTooltip, MatIconButton, ...MENU, SnippetContentComponent],
})
export class SnippetComponent implements OnInit, AfterContentInit, AfterViewChecked, OnDestroy {
  @Input()
  snippet: ChangeStreamNotification;

  @Input()
  updatedAt: string;

  @Input()
  index: number;

  @Input()
  indexOrdered: number;

  @Input()
  isLogbook: boolean = true;

  @Input()
  config: WidgetItemConfig = {
    general: {},
    filter: {},
    view: {},
  };

  @Input()
  showEditButtonsMenu: boolean = true;

  @Input()
  linkType: LinkType = LinkType.PARAGRAPH;

  /**
   * The entry is shown to be picked, as in the search results: a click anywhere on it selects it,
   * so its pictures and tags do nothing of their own.
   */
  @Input()
  pickOnly = false;

  /**
   * The address of the page that shows this entry, up to where the entry's id goes. Without it no
   * link to the entry is offered.
   */
  @Input()
  linkBase = '';

  @Output()
  selected = new EventEmitter<ChangeStreamNotification>();

  @Output()
  isLoading = new EventEmitter<boolean>();

  protected readonly menu = viewChild<Menu<string>>('menu');

  isSelected = false;
  highlightState = 'default';
  styleClass = 'snippet';
  isHighlighted = false;
  content: string;
  imageToShow: string | ArrayBuffer;
  showImage: boolean;

  timerId = null;
  _enableEdit = { update: false, delete: false };
  snippetIsAccessedByAnotherUser = false;
  editingBy = '';

  enableComments = true;
  showEditButtons = true;
  showInfoButton = true;
  renderedHeight: number = 0;
  _hideMetadata: boolean = false;

  figures: any;
  subscriptions: Subscription[] = [];
  _timeoutMilliseconds = 300000;
  _editDialog: MatDialogRef<AddContentComponent, any>;

  @ViewChild('snippetContainer', { read: ElementRef }) snippetContainerRef: ElementRef;
  @ViewChild('snippetContent') snippetContentRef: SnippetContentComponent;

  _subsnippets: BehaviorSubject<Basesnippets[]>;

  // How the author is shown; the address itself stays in the tooltip.
  authorName = '';
  authorDomain = '';
  authorInitials = '';
  authorTone = 1;
  private _when = { key: '', clock: '', day: '', full: '' };

  constructor(
    public dialog: MatDialog,
    private logbookItemDataService: LogbookItemDataService,
    private userPreferences: UserPreferencesService,
    protected isActionAllowed: IsAllowedService,
    private clipboard: Clipboard,
    private snackBar: MatSnackBar,
    private searchRequests: SearchRequestService,
  ) {}

  ngOnInit(): void {
    this.authorName = localPart(this.snippet.createdBy);
    this.authorDomain = domainPart(this.snippet.createdBy);
    this.authorInitials = initialsOf(this.snippet.createdBy);
    this.authorTone = toneOf(this.snippet.createdBy);
    if (this.snippet.isMessage) {
      this.enableComments = false;
      this.showEditButtons = false;

      if (this.snippet.updatedBy != this.userPreferences.userInfo.email) {
        this.styleClass = 'messagesReply'; // just for testing
      } else {
        this.styleClass = 'messages';
      }
    }
    if (this.snippet.linkType == LinkType.COMMENT) {
      this.styleClass = 'snippetComment';
      this.enableComments = false;
    }
    // console.log(this.snippet);

    if (!this.config.view.hideMetadata) {
      if (typeof this.snippet?.tags == 'undefined' || this.snippet.tags.length == 0) {
        this._hideMetadata = true;
      } else {
        this._hideMetadata = false;
      }
    } else {
      this._hideMetadata = true;
    }
    // enable edit for snippet
    this.isActionAllowed.snippet = this.snippet;
    this.enableEdit = true;
    this._subsnippets = new BehaviorSubject(this.snippet.subsnippets);
  }

  @Input()
  set subsnippets(subsnippets: Basesnippets[]) {
    this._subsnippets?.next(subsnippets ?? []);
  }

  get subsnippets() {
    return this._subsnippets.value;
  }

  /** When the entry was written. "Today" turns into a date overnight, so the day is part of the key. */
  get when() {
    const key = `${this.snippet?.createdAt}|${new Date().toDateString()}`;
    if (this._when.key !== key) {
      this._when = {
        key,
        clock: clockTime(this.snippet?.createdAt),
        day: dayLabel(this.snippet?.createdAt),
        full: fullDateTime(this.snippet?.createdAt),
      };
    }
    return this._when;
  }

  // The API sets `createdAt` and `updatedAt` with two separate clock reads,
  // so a new entry can have two different times. The web app sends
  // `id_session` only when it saves an edited entry, so check that too.
  get isEdited() {
    return this.snippet?.updatedAt !== this.snippet?.createdAt && !!this.snippet?.id_session;
  }

  // The entries this entry replies to, shown before its text.
  get quotes() {
    return this.snippet?.subsnippets?.filter((child) => child.linkType === LinkType.QUOTE) ?? [];
  }

  // An entry's children are quotes, comments and 'edit' locks. Keep every
  // paragraph that isn't a quote, not only `LinkType.COMMENT`: the API
  // stores a child without a `linkType` as `LinkType.PARAGRAPH`.
  get comments() {
    return (
      this.snippet?.subsnippets?.filter(
        (snippet) => snippet.linkType !== LinkType.QUOTE && snippet.snippetType === 'paragraph',
      ) ?? []
    );
  }

  ngAfterContentInit() {
    this._subsnippets.subscribe(() => {
      this.setLocked();
    });
  }

  public get enableEdit(): any {
    return this._enableEdit;
  }

  public set enableEdit(v: boolean) {
    this._enableEdit.update = this.isActionAllowed.canUpdate() && v;
    this._enableEdit.delete = this.isActionAllowed.canDelete() && v;
  }

  ngAfterViewChecked(): void {
    //Called after every check of the component's view. Applies to components only.
    //Add 'implements AfterViewChecked' to the class.
    if (this.snippetContainerRef.nativeElement.offsetHeight != this.renderedHeight) {
      this.renderedHeight = this.snippetContainerRef.nativeElement.offsetHeight;
    }
  }

  highlightSnippetBorder(): void {
    this.highlightState = 'highlight';
    setTimeout(() => {
      this.highlightState = 'default';
    }, 1000);
  }

  updateContent() {
    this.snippetContentRef.prepareContent();
    if (!this.config.view.hideMetadata) {
      if (typeof this.snippet?.tags == 'undefined' || this.snippet.tags.length == 0) {
        this._hideMetadata = true;
      } else {
        this._hideMetadata = false;
      }
    } else {
      this._hideMetadata = true;
    }
    // console.log(this.content)
  }

  updateHtmlContent(content: string) {
    this.content = content;
    // this.snippetContainerRef.nativeElement.
  }

  editSnippet() {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.data = {
      snippet: this.snippet,
      content: this.content,
      defaultTags: this.snippet.tags,
      config: this.config,
    };
    // What was typed is not thrown away by a click next to the dialog.
    dialogConfig.disableClose = true;
    const dialogRef = this.dialog.open(AddContentComponent, dialogConfig);
    this._editDialog = dialogRef;
  }

  selectSnippet($event) {
    // console.log($event);
    this.selected.emit(this.snippet);
    // this.isSelected = !this.isSelected;
  }

  protected onMenu(choice: string) {
    switch (choice) {
      case 'info':
        return this.showInfo();
      case 'edit':
        return this.editSnippet();
      case 'name':
        return this.setDashboardName();
      case 'comment':
        return this.addComment();
      case 'reply':
        return this.addCitation();
      case 'link':
        return this.copyLink();
      case 'delete':
        return this.deleteSnippet();
    }
  }

  async deleteSnippet() {
    const confirmed = await confirmWith(this.dialog, {
      title: 'Delete this entry?',
      message: 'It disappears from the logbook for everyone. This cannot be undone.',
      confirmLabel: 'Delete entry',
      danger: true,
    });
    if (confirmed) this.logbookItemDataService.deleteLogbookItem(this.snippet.id);
  }

  lockEditUntilTimeout(editingBy: string, timeOut?: number) {
    this.editingBy = editingBy;
    this.lockEdit();
    this.setEditTimeout(timeOut ?? this._timeoutMilliseconds);
  }

  setEditTimeout(timeOut: number) {
    this.timerId = setTimeout(async () => {
      await this.releaseLock();
      this._editDialog?.close();
    }, timeOut);
  }

  async releaseLock() {
    this.enableEdit = true;
    this.snippetIsAccessedByAnotherUser = false;
    await this.logbookItemDataService.deleteAllInProgressEditing(this.snippet.id);
  }

  lockEdit() {
    clearTimeout(this.timerId);
    this.snippetIsAccessedByAnotherUser = true;
    this.enableEdit = false;
  }

  addComment() {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;

    let parentId = this.snippet.id;
    if (this.linkType == LinkType.COMMENT) {
      parentId = this.snippet.parentId;
    }
    let snippet: Paragraphs = {
      parentId: parentId,
      linkType: LinkType.COMMENT,
    };
    dialogConfig.data = { snippet: snippet, defaultTags: this.snippet.tags, config: this.config };
    this.openAddContentComponent(dialogConfig);
  }

  setDashboardName() {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;

    dialogConfig.data = this.snippet;
    const dialogRef = this.dialog.open(SnippetDashboardNameComponent, dialogConfig);
    // this.subscriptions.push(dialogRef.afterClosed().subscribe(result => {
    //   console.log(`Dialog result: ${result}`);
    // }));
  }

  async addCitation() {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;

    let parentId = this.snippet.parentId;
    if (this.snippet.linkType == LinkType.COMMENT) {
      let parent_snippet = await this.logbookItemDataService.getBasesnippet(this.snippet.parentId);
      parentId = parent_snippet.parentId;
    }

    let snippet: Paragraphs = {
      parentId: parentId,
      linkType: LinkType.QUOTE,
      subsnippets: [this.snippet],
    };
    dialogConfig.data = { snippet: snippet, defaultTags: this.snippet.tags, config: this.config };
    this.openAddContentComponent(dialogConfig);
  }

  openAddContentComponent(dialogConfig: MatDialogConfig) {
    // What was typed is not thrown away by a click next to the dialog.
    this.dialog.open(AddContentComponent, { ...dialogConfig, disableClose: true });
  }

  setElementLoading($event) {
    this.isLoading.emit($event);
  }

  /** A link is offered for entries of the logbook itself; a comment is found through its entry. */
  get canCopyLink(): boolean {
    return (
      !!this.linkBase &&
      !!this.snippet?.id &&
      !this.snippet.isMessage &&
      this.snippet.linkType !== LinkType.COMMENT
    );
  }

  /** The address that opens the logbook at this entry. */
  get link(): string {
    return `${this.linkBase}${encodeURIComponent(this.snippet.id)}`;
  }

  copyLink() {
    // The CDK's clipboard works on plain http too; `navigator.clipboard` exists on https and
    // localhost only.
    const copied = this.clipboard.copy(this.link);
    this.snackBar.open(
      copied ? 'Link to this entry copied' : 'The link could not be copied',
      'Dismiss',
      { duration: 3000, verticalPosition: 'top' },
    );
  }

  /** The search reads a tag as one word after "#", so a tag with a space cannot be looked for. */
  canSearchTag(tag: string): boolean {
    return !this.pickOnly && /^\S+$/.test(tag ?? '');
  }

  searchTag(tag: string, event: Event) {
    // The click is for the tag, not for the entry around it.
    event.stopPropagation();
    this.searchRequests.open(`#${tag}`);
  }

  showInfo() {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;

    dialogConfig.data = this.snippet;
    const dialogRef = this.dialog.open(SnippetInfoComponent, dialogConfig);
  }

  getLastEditedSnippet(subSnippets: Edits[]) {
    let out: Edits;
    let maxCreatedAt = 0;
    for (let i = 0; i < subSnippets?.length; i++) {
      if (subSnippets[i].snippetType !== 'edit') continue;
      if (subSnippets[i].toDelete) {
        out = subSnippets[i];
        break;
      }
      const createdAt = Date.parse(subSnippets[i].createdAt);
      if (createdAt > maxCreatedAt) {
        maxCreatedAt = createdAt;
        out = subSnippets[i];
      }
    }
    return out;
  }

  setLocked() {
    const lastEdited = this.getLastEditedSnippet(this.subsnippets);
    if (!lastEdited) return;
    const timeFromLock = new Date().getTime() - Date.parse(lastEdited.createdAt);
    if (!lastEdited.toDelete && timeFromLock < this._timeoutMilliseconds) {
      this.lockEditUntilTimeout(lastEdited.updatedBy, this._timeoutMilliseconds - timeFromLock);
      return;
    }
    this.releaseLock();
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach((subscription) => subscription.unsubscribe());
  }
}

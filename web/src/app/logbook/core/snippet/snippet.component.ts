import { Clock } from 'src/app/core/format/when.pipe';
import { firstValueFrom } from 'rxjs';
import {
  Component,
  input,
  computed,
  OnChanges,
  Input,
  signal,
  DestroyRef,
  inject,
  Output,
  EventEmitter,
  SimpleChanges,
  OnDestroy,
} from '@angular/core';
import { LogbookFeed } from '../logbook-feed';
import { ChangeStreamNotification } from '../changestreamnotification.model';
import { MatDialog } from '@angular/material/dialog';
import { AddContentComponent } from '../add-content/add-content.component';
import { LinkType } from '@model/paragraphs';
import { SnippetContentComponent } from './snippet-content/snippet-content.component';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { SnippetDashboardNameComponent } from './snippet-dashboard-name/snippet-dashboard-name.component';
import { SnippetInfoComponent } from './snippet-info/snippet-info.component';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { WidgetItemConfig } from '@model/config';
import { Edits, latestEdit } from '@model/edits';
import { IsAllowedService } from 'src/app/overview/is-allowed.service';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIconButton } from '@angular/material/button';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { MatDivider } from '@angular/material/divider';
import { domainPart, initialsOf, localPart, toneOf } from 'src/app/core/format/people';
import { clockTime, dayLabel, fullDateTime } from 'src/app/core/format/time';
import { confirmWith } from 'src/app/core/confirm/confirm-dialog.component';
import { DashboardState } from 'src/app/core/dashboard-state';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Clipboard } from '@angular/cdk/clipboard';

@Component({
  selector: 'app-snippet',
  templateUrl: './snippet.component.html',
  styleUrls: ['./snippet.component.scss'],
  providers: [IsAllowedService],
  imports: [
    MatIcon,
    MatTooltip,
    MatIconButton,
    MatMenuTrigger,
    MatMenu,
    MatMenuItem,
    MatDivider,
    SnippetContentComponent,
  ],
})
export class SnippetComponent implements OnChanges, OnDestroy {
  private readonly feed = inject(LogbookFeed, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly dashboard = inject(DashboardState, { optional: true });
  private readonly clipboard = inject(Clipboard);
  private readonly snackBar = inject(MatSnackBar);

  /** Address the entry id is appended to for "Copy link". */
  @Input()
  linkBase = '';

  /** Immutable entry snapshot, including comments, quotes and edit locks. */
  readonly entry = input.required<ChangeStreamNotification>();
  get snippet(): ChangeStreamNotification {
    return this.entry();
  }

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
  originId: string;

  @Input()
  showEditButtonsMenu: boolean = true;

  @Input()
  linkType: LinkType = LinkType.PARAGRAPH;

  @Input()
  pickOnly = false;

  @Output()
  selected = new EventEmitter<ChangeStreamNotification>();

  isHighlighted = false;
  readonly highlighted = signal(false);
  private highlightTimer: ReturnType<typeof setTimeout>;
  readonly styleClass = computed(() => {
    const entry = this.entry();
    if (entry.linkType === LinkType.COMMENT) return 'snippetComment';
    if (!entry.isMessage) return 'snippet';
    return entry.updatedBy === this.userPreferences.userInfo.email ? 'messages' : 'messagesReply';
  });
  content: string;

  protected readonly activeEdit = signal<Edits | null>(null);
  protected permissions = { update: false, delete: false };
  private editTimer: ReturnType<typeof setTimeout>;

  readonly enableComments = computed(
    () => !this.entry().isMessage && this.entry().linkType !== LinkType.COMMENT,
  );
  readonly showEditButtons = computed(() => !this.entry().isMessage);

  readonly authorName = computed(() => localPart(this.entry().createdBy));
  readonly authorDomain = computed(() => domainPart(this.entry().createdBy));
  readonly authorInitials = computed(() => initialsOf(this.entry().createdBy));
  readonly authorTone = computed(() => toneOf(this.entry().createdBy));
  private readonly today = inject(Clock).today;

  constructor(
    public dialog: MatDialog,
    private logbookItemDataService: LogbookItemDataService,
    private userPreferences: UserPreferencesService,
    protected isActionAllowed: IsAllowedService,
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes.entry) return;
    this.refreshPermissions();
    const previous: ChangeStreamNotification | undefined = changes.entry.previousValue;
    const entry = this.entry();
    const lock = latestEdit(entry.subsnippets);
    if (previous?.id === entry.id && previous && lock === latestEdit(previous.subsnippets)) return;

    clearTimeout(this.editTimer);
    this.activeEdit.set(null);
    if (!lock || lock.toDelete) return;
    const remaining = Date.parse(lock.createdAt) + 300_000 - Date.now();
    if (!(remaining > 0)) return;
    this.activeEdit.set(lock);
    this.editTimer = setTimeout(() => {
      this.activeEdit.set(null);
      this.refreshPermissions();
    }, remaining);
  }

  protected refreshPermissions(): void {
    this.isActionAllowed.snippet = this.entry();
    this.isActionAllowed.tooltips = {};
    this.permissions = {
      update: this.isActionAllowed.canUpdate(),
      delete: this.isActionAllowed.canDelete(),
    };
  }

  protected readonly when = computed(() => {
    const created = this.entry().createdAt;
    return {
      clock: clockTime(created),
      day: dayLabel(created, new Date(this.today())),
      full: fullDateTime(created),
    };
  });

  // The API sets `createdAt` and `updatedAt` with two separate clock reads,
  // so a new entry can have two different times. The web app sends
  // `id_session` only when it saves an edited entry, so check that too.
  get isEdited(): boolean {
    return this.snippet?.updatedAt !== this.snippet?.createdAt && !!this.snippet?.id_session;
  }

  readonly quotes = computed(
    () => this.entry().subsnippets?.filter((child) => child.linkType === LinkType.QUOTE) ?? [],
  );

  // Older comments may use the default paragraph link type.
  readonly comments = computed(
    () =>
      this.entry().subsnippets?.filter(
        (child) => child.linkType !== LinkType.QUOTE && child.snippetType === 'paragraph',
      ) ?? [],
  );

  highlightSnippetBorder(): void {
    clearTimeout(this.highlightTimer);
    this.highlighted.set(true);
    this.highlightTimer = setTimeout(() => this.highlighted.set(false), 1000);
  }

  editSnippet(): void {
    this.openEditor(this.entry(), this.content);
  }

  selectSnippet(): void {
    this.selected.emit(this.snippet);
  }

  async deleteSnippet(): Promise<void> {
    const id = this.entry().id;
    const confirmed = await confirmWith(this.dialog, {
      title: 'Delete this entry?',
      message: 'It disappears from the logbook for everyone. This cannot be undone.',
      confirmLabel: 'Delete entry',
      danger: true,
    });
    if (confirmed) this.logbookItemDataService.deleteLogbookItem(id);
  }

  addComment(): void {
    const parentId = this.linkType === LinkType.COMMENT ? this.snippet.parentId : this.snippet.id;
    this.openEditor({ parentId, linkType: LinkType.COMMENT });
  }

  setDashboardName(): void {
    this.dialog.open(SnippetDashboardNameComponent, { autoFocus: true, data: this.entry() });
  }

  async addCitation(): Promise<void> {
    const entry = this.entry();
    let source = entry;
    let parentId = entry.parentId;
    if (entry.linkType === LinkType.COMMENT) {
      const current = this.feed?.captureVisit();
      const parent = await firstValueFrom(
        this.logbookItemDataService.getBasesnippet$(entry.parentId),
      );
      // Virtual scrolling can remount an entire thread after a sibling or lock changes.
      if (this.destroyRef.destroyed) {
        if (!current?.()) return;
        source = await this.feed.bufferedComment(entry);
      } else {
        source = this.entry();
      }
      if (
        (current && !current()) ||
        !source ||
        source.deleted ||
        source.id !== entry.id ||
        source.parentId !== entry.parentId ||
        source.linkType !== LinkType.COMMENT
      )
        return;
      parentId = parent.parentId;
    }

    this.openEditor(
      { parentId, linkType: LinkType.QUOTE, subsnippets: [source] },
      undefined,
      source,
    );
  }

  private openEditor(
    snippet: ChangeStreamNotification,
    content?: string,
    reference = this.entry(),
  ): void {
    const { tags, ownerGroup, accessGroups, isPrivate } = reference;
    this.dialog.open(AddContentComponent, {
      autoFocus: true,
      // Escape or a click beside the dialog must not throw away what was typed.
      disableClose: true,
      // A feed asks before leaving with this dialog open, so the dialog must survive a stay.
      closeOnNavigation: !this.originId,
      data: {
        snippet,
        content,
        defaultTags: tags,
        config: this.config,
        originId: this.originId,
        referenceEntry: { ownerGroup, accessGroups, isPrivate },
      },
    });
  }

  get canCopyLink(): boolean {
    return (
      !!this.linkBase &&
      !!this.snippet?.id &&
      !this.snippet.isMessage &&
      this.snippet.linkType !== LinkType.COMMENT
    );
  }

  get link(): string {
    return `${this.linkBase}${encodeURIComponent(this.snippet.id)}`;
  }

  copyLink(): void {
    // `navigator.clipboard` is missing on plain http.
    const copied = this.clipboard.copy(this.link);
    this.snackBar.open(
      copied ? 'Link to this entry copied' : 'The link could not be copied',
      'Dismiss',
      { duration: 3000, verticalPosition: 'top' },
    );
  }

  canSearchTag(tag: string): boolean {
    return !this.pickOnly && /^\S+$/.test(tag ?? '');
  }

  searchTag(tag: string, event: Event): void {
    event.stopPropagation();
    this.dashboard?.searchRequests.next({ query: `#${tag}`, feed: this.config });
  }

  showInfo(): void {
    this.dialog.open(SnippetInfoComponent, { autoFocus: true, data: this.entry() });
  }

  ngOnDestroy(): void {
    clearTimeout(this.highlightTimer);
    clearTimeout(this.editTimer);
  }
}

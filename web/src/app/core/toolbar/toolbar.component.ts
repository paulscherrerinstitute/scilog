import {
  Component,
  ChangeDetectorRef,
  EventEmitter,
  Input,
  OnInit,
  Output,
  OnDestroy,
  ElementRef,
  ViewChild,
  ChangeDetectionStrategy,
  inject,
} from '@angular/core';
import { MatDialog, MatDialogConfig } from '@angular/material/dialog';
import { Subscription } from 'rxjs';
import { AuthService } from '../auth-services/auth.service';
import { Hotkeys } from '../hotkeys.service';
import { LogbookInfoService } from '../logbook-info.service';
import { UserPreferencesService } from '../user-preferences.service';
import { ViewsService } from '../views.service';
import { UserInfo } from '@model/user-info';
import { Views } from '@model/views';
import { SettingsComponent } from '@shared/settings/settings.component';
import { WidgetConfig } from '@model/config';
import { AppConfigService, AppConfig } from 'src/app/app-config.service';
import { CookiesService } from '../cookies.service';
import { DashboardEditService } from '../dashboard-edit.service';
import { RouterLink } from '@angular/router';
import { BrandMarkComponent } from '../brand/brand-mark.component';
import { initialsOf, toneOf } from '../format/people';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { FeedFilterFieldComponent } from '../feed-filter/feed-filter-field.component';
import { FeedFilterService } from '../feed-filter/feed-filter.service';
import { MatTooltip } from '@angular/material/tooltip';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { MatDivider } from '@angular/material/divider';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-toolbar',
  templateUrl: './toolbar.component.html',
  styleUrls: ['./toolbar.component.scss'],
  imports: [
    RouterLink,
    BrandMarkComponent,
    MatIconButton,
    MatIcon,
    FeedFilterFieldComponent,
    MatTooltip,
    MatMenuTrigger,
    MatMenu,
    MatMenuItem,
    MatDivider,
  ],
})
export class ToolbarComponent implements OnInit, OnDestroy {
  @Input()
  showMenuIcon: boolean;

  protected readonly dashboardEdit = inject(DashboardEditService);
  protected readonly feedFilter = inject(FeedFilterService);
  private readonly cdr = inject(ChangeDetectorRef);

  searched: string;
  subscriptions: Subscription[] = [];
  logbookName: string;
  isLogbookOpen = false;
  username: string;
  currentView: string = '';
  filterOpen = false;
  logbookId: string | null = null;
  config: WidgetConfig[];

  @Output() openMenu = new EventEmitter<any>();
  @Output() overviewSearch = new EventEmitter<string>();

  @ViewChild(FeedFilterFieldComponent) private filterField?: FeedFilterFieldComponent;
  @ViewChild('overviewInput') private overviewInput?: ElementRef<HTMLInputElement>;
  private overviewSearchTimer?: ReturnType<typeof setTimeout>;

  views: Views[] = [];
  appConfig: AppConfig = this.appConfigService.getConfig();

  constructor(
    private appConfigService: AppConfigService,
    private authService: AuthService,
    private dialog: MatDialog,
    private logbookService: LogbookInfoService,
    private userPreferences: UserPreferencesService,
    private viewService: ViewsService,
    private hotkeys: Hotkeys,
    private cookie: CookiesService,
  ) {}

  ngOnInit(): void {
    this.subscriptions.push(
      this.logbookService.currentLogbookInfo.subscribe((logbook) => {
        if (logbook != null && logbook.name != '') {
          this.logbookName = logbook.name;
          this.isLogbookOpen = true;
        } else {
          this.isLogbookOpen = false;
        }
        this.logbookId = logbook?.id ?? null;
        this.feedFilter.openLogbook(this.logbookId);
      }),
    );
    this.subscriptions.push(
      this.userPreferences.currentUserInfo.subscribe((userInfo: UserInfo) => {
        this.username = userInfo.username;
      }),
    );
    this.subscriptions.push(
      this.viewService.currentWidgetConfigs.subscribe((config: WidgetConfig[]) => {
        this.config = config;
        this.views = this.viewService.views;
        if (this.viewService.view != null) {
          this.currentView = this.viewService.view.id;
        } else {
          this.currentView = '';
        }
      }),
    );

    this.subscriptions.push(
      this.hotkeys
        .addShortcut({
          keys: 'shift.control.f',
          description: { label: 'Filter this logbook', group: 'General' },
        })
        .subscribe(() => {
          this.openFilter();
        }),
    );
  }

  setSearch(search: string) {
    this.searched = search;
    this.overviewSearch.emit(search);
  }

  logout() {
    this.cookie.idToken = localStorage.getItem('id_token');
    this.authService.logout();
    location.href = `${this.appConfig.lbBaseURL}/${this.appConfig.oAuth2Endpoint.authURL}/logout`;
  }

  openSideMenu() {
    this.openMenu.emit();
  }

  openSettings(settingsType: 'profileSettings' | 'viewSettings') {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = false;
    dialogConfig.disableClose = true;
    dialogConfig.data = settingsType;
    dialogConfig.panelClass = 'app-full-bleed-dialog';
    this.dialog.open(SettingsComponent, dialogConfig);
  }

  openFilter() {
    if (!this.isLogbookOpen) {
      this.overviewInput?.nativeElement.focus();
      return;
    }
    this.filterOpen = true;
    this.cdr.detectChanges();
    this.filterField?.focus();
  }

  onOverviewSearch(value: string) {
    clearTimeout(this.overviewSearchTimer);
    this.overviewSearchTimer = setTimeout(() => this.setSearch(value.trim()), 250);
  }

  resetSearch() {
    clearTimeout(this.overviewSearchTimer);
    if (this.overviewInput) this.overviewInput.nativeElement.value = '';
    if (this.searched) this.setSearch('');
  }

  get userInitials() {
    return initialsOf(this.username);
  }

  get userTone() {
    return toneOf(this.username);
  }

  loadView(index: number) {
    this.viewService.setView(index);
  }

  openHelp() {
    // for now, just open the hotkey table
    this.hotkeys.openHelpModal();
  }

  ngOnDestroy(): void {
    //Called once, before the instance is destroyed.
    //Add 'implements OnDestroy' to the class.
    clearTimeout(this.overviewSearchTimer);
    this.subscriptions.forEach((sub) => {
      sub.unsubscribe();
    });
  }
}

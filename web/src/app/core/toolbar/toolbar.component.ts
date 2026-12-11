import {
  Component,
  DestroyRef,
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
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AboutComponent } from '../about/about.component';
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
import { SearchRequestService } from '../search-request.service';
import { DashboardEditService } from '../dashboard-edit.service';
import { RouterLink } from '@angular/router';
import { BrandMarkComponent } from '../brand/brand-mark.component';
import { initialsOf, toneOf } from '../format/people';
import { DOCUMENT } from '@angular/common';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { SearchWindowComponent } from '../../logbook/core/search-window/search-window.component';
import { MatTooltip } from '@angular/material/tooltip';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { MatDivider } from '@angular/material/divider';
import { CdkTrapFocus } from '@angular/cdk/a11y';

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
    SearchWindowComponent,
    MatTooltip,
    MatMenuTrigger,
    MatMenu,
    MatMenuItem,
    MatDivider,
    CdkTrapFocus,
  ],
})
export class ToolbarComponent implements OnInit, OnDestroy {
  private readonly location = inject(DOCUMENT).location;
  private readonly destroyRef = inject(DestroyRef);
  @Input()
  showMenuIcon: boolean;
  @Input() menuOpen = false;

  protected readonly dashboardEdit = inject(DashboardEditService);

  searched: string;
  query = '';
  subscriptions: Subscription[] = [];
  logbookName: string;
  isLogbookOpen = false;
  username: string;
  currentView: string = '';
  showSearch = false;
  config: WidgetConfig[];

  @Output() openMenu = new EventEmitter<any>();
  @Output() overviewSearch = new EventEmitter<string>();

  @ViewChild('accountButton') private accountButton?: ElementRef<HTMLButtonElement>;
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
    private searchRequests: SearchRequestService,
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
          description: { label: 'Search this logbook', group: 'General' },
        })
        .subscribe(() => {
          this.openSearch();
        }),
    );
    this.subscriptions.push(
      this.searchRequests.requests.subscribe((query) => this.openSearch(query)),
    );
  }

  setSearch(search: string) {
    this.searched = search;
    this.overviewSearch.emit(search);
  }

  logout() {
    const endpoint = this.appConfig.oAuth2Endpoint?.authURL;
    this.cookie.clearIdToken();
    if (endpoint) this.cookie.idToken = localStorage.getItem('id_token');
    this.authService.logout();
    this.location.href = endpoint ? `${this.appConfig.lbBaseURL}/${endpoint}/logout` : '/login';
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

  openAbout() {
    if (this.dialog.getDialogById('scilog-about')) return;
    const ref = this.dialog.open(AboutComponent, {
      id: 'scilog-about',
      ariaLabel: 'About SciLog',
      width: '336px',
      maxWidth: 'calc(100vw - 32px)',
      restoreFocus: false,
    });
    // The menu item is removed when its menu closes. Return focus to the avatar.
    ref
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.accountButton?.nativeElement.focus());
  }

  openSearch(query = '') {
    if (!this.isLogbookOpen) {
      this.overviewInput?.nativeElement.focus();
      return;
    }
    if (this.showSearch) return;
    this.query = query;
    this.showSearch = true;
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

  closeSearch() {
    this.showSearch = false;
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

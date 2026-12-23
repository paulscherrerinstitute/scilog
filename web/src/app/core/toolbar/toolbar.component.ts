import {
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  OnDestroy,
  ElementRef,
  ViewChild,
  ChangeDetectionStrategy,
  inject,
  viewChild,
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
import { SearchRequestService } from '../search-request.service';
import { DashboardEditService } from '../dashboard-edit.service';
import { RouterLink } from '@angular/router';
import { BrandMarkComponent } from '../brand/brand-mark.component';
import { initialsOf, toneOf } from '../format/people';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { SearchWindowComponent } from '../../logbook/core/search-window/search-window.component';
import { MatTooltip } from '@angular/material/tooltip';
import { Menu } from '@angular/aria/menu';
import { MENU } from '../menu/menu';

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
    ...MENU,
  ],
})
export class ToolbarComponent implements OnInit, OnDestroy {
  @Input()
  showMenuIcon: boolean;

  protected readonly dashboardEdit = inject(DashboardEditService);
  protected readonly viewsMenu = viewChild<Menu<string>>('viewsMenu');
  protected readonly accountMenu = viewChild<Menu<string>>('accountMenu');

  searched: string;
  /** What the search looks for as it opens, when something on the page asked for it. */
  query = '';
  subscriptions: Subscription[] = [];
  logbookName: string;
  isLogbookOpen = false;
  username: string;
  currentView: string = '';
  showSearch = false;
  /** Has the keyboard again once the search is closed. */
  private focusBeforeSearch: HTMLElement | null = null;
  config: WidgetConfig[];

  @Output() openMenu = new EventEmitter<any>();
  @Output() overviewSearch = new EventEmitter<string>();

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

  openSearch(query = '') {
    // On the overview the search is the field in the bar itself.
    if (!this.isLogbookOpen) {
      this.overviewInput?.nativeElement.focus();
      return;
    }
    if (this.showSearch) return;
    this.focusBeforeSearch = document.activeElement as HTMLElement | null;
    this.query = query;
    this.showSearch = true;
  }

  /** Filters the overview while typing, once the typing pauses. */
  onOverviewSearch(value: string) {
    clearTimeout(this.overviewSearchTimer);
    this.overviewSearchTimer = setTimeout(() => this.setSearch(value.trim()), 250);
  }

  /** Empties the overview's search field and shows every logbook again. */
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
    this.focusBeforeSearch?.focus({ preventScroll: true });
    this.focusBeforeSearch = null;
  }

  loadView(index: number) {
    this.viewService.setView(index);
  }

  /** A view is chosen by its place in the list. */
  protected onViewsMenu(choice: string) {
    if (choice === 'settings') this.openSettings('viewSettings');
    else this.loadView(Number(choice));
  }

  protected onAccountMenu(choice: string) {
    if (choice === 'settings') this.openSettings('profileSettings');
    else if (choice === 'sign-out') this.logout();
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

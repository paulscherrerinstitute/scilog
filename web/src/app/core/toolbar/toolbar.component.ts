import { AvatarComponent } from '../avatar/avatar.component';
import {
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  Output,
  ElementRef,
  ViewChild,
  linkedSignal,
  inject,
} from '@angular/core';
import { AboutComponent } from '../about/about.component';
import { MatDialog, MatDialogConfig } from '@angular/material/dialog';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from '../auth-services/auth.service';
import { Hotkeys } from '../hotkeys.service';
import { LogbookInfoService } from '../logbook-info.service';
import { UserPreferencesService } from '../user-preferences.service';
import { ViewsService } from '../views.service';
import { DashboardState, SearchRequest } from '../dashboard-state';
import { SettingsComponent } from '@shared/settings/settings.component';
import { AppConfigService, AppConfig } from 'src/app/app-config.service';
import { CookiesService } from '../cookies.service';
import { RouterLink } from '@angular/router';
import { BrandMarkComponent } from '../brand/brand-mark.component';
import { BrandWordmarkComponent } from '../brand/brand-wordmark.component';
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
  selector: 'app-toolbar',
  templateUrl: './toolbar.component.html',
  styleUrls: ['./toolbar.component.scss'],
  imports: [
    AvatarComponent,
    RouterLink,
    BrandMarkComponent,
    BrandWordmarkComponent,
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
export class ToolbarComponent {
  private readonly location = inject(DOCUMENT).location;
  private readonly destroyRef = inject(DestroyRef);
  private readonly dashboard = inject(DashboardState, { optional: true });
  @Input()
  showMenuIcon: boolean;
  @Input() menuOpen = false;

  searched: string;
  get logbookName(): string {
    return this.logbookService.logbookInfo?.name ?? '';
  }
  get isLogbookOpen(): boolean {
    return !!this.logbookName;
  }
  get username(): string {
    return this.userPreferences.userInfo?.username;
  }
  get userEmail(): string {
    return this.userPreferences.userInfo?.email;
  }
  readonly showSearch = linkedSignal({
    source: () => this.logbookService.logbookInfo?.id,
    computation: () => false,
  });
  protected request: SearchRequest = { query: '' };
  @Output() openMenu = new EventEmitter<any>();
  @Output() overviewSearch = new EventEmitter<string>();

  @ViewChild('accountButton') private accountButton?: ElementRef<HTMLButtonElement>;
  @ViewChild('overviewInput') private overviewInput?: ElementRef<HTMLInputElement>;
  private overviewSearchTimer?: ReturnType<typeof setTimeout>;

  appConfig: AppConfig = this.appConfigService.getConfig();

  constructor(
    private appConfigService: AppConfigService,
    private authService: AuthService,
    private dialog: MatDialog,
    private logbookService: LogbookInfoService,
    private userPreferences: UserPreferencesService,
    protected readonly viewService: ViewsService,
    private hotkeys: Hotkeys,
    private cookie: CookiesService,
  ) {
    this.hotkeys
      .addShortcut({
        keys: 'shift.control.f',
        description: { label: 'Search this logbook', group: 'General' },
      })
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.openSearch());
    this.dashboard?.searchRequests
      .pipe(takeUntilDestroyed())
      .subscribe((request) => this.openSearch(request));
    inject(DestroyRef).onDestroy(() => clearTimeout(this.overviewSearchTimer));
  }

  setSearch(search: string): void {
    this.searched = search;
    this.overviewSearch.emit(search);
  }

  logout(): void {
    const endpoint = this.appConfig.oAuth2Endpoint?.authURL;
    this.cookie.clearIdToken();
    if (endpoint) this.cookie.idToken = localStorage.getItem('id_token');
    this.authService.logout();
    this.location.href = endpoint ? `${this.appConfig.lbBaseURL}/${endpoint}/logout` : '/login';
  }

  openSideMenu(): void {
    this.openMenu.emit();
  }

  openSettings(settingsType: 'profileSettings' | 'viewSettings'): void {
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

  openSearch(request: SearchRequest = { query: '' }): void {
    if (!this.isLogbookOpen) {
      this.overviewInput?.nativeElement.focus();
      return;
    }
    if (this.showSearch()) return;
    this.request = request;
    this.showSearch.set(true);
  }

  onOverviewSearch(value: string): void {
    clearTimeout(this.overviewSearchTimer);
    this.overviewSearchTimer = setTimeout(() => this.setSearch(value.trim()), 250);
  }

  resetSearch(): void {
    clearTimeout(this.overviewSearchTimer);
    if (this.overviewInput) this.overviewInput.nativeElement.value = '';
    if (this.searched) this.setSearch('');
  }

  get userInitials(): string {
    return initialsOf(this.username);
  }

  get userTone(): number {
    return toneOf(this.username);
  }

  closeSearch(): void {
    this.showSearch.set(false);
  }

  loadView(index: number): void {
    if (!this.viewService.canSelectView(this.viewService.views()[index])) return;
    if (this.dashboard && !this.dashboard.mayChangeView()) return;
    this.viewService.setView(index);
  }

  openHelp(): void {
    // for now, just open the hotkey table
    this.hotkeys.openHelpModal();
  }
}

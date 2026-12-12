import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { AppConfigService } from '../app-config.service';
import { Hotkeys } from '@shared/hotkeys.service';
import {
  ViewChild,
  Component,
  HostListener,
  OnInit,
  OnDestroy,
  signal,
  computed,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { ActivatedRoute, Router, RouterLink, RouterOutlet } from '@angular/router';
import { LogbookInfoService } from '@shared/logbook-info.service';

import { DashboardEditService } from '@shared/dashboard-edit.service';
import { TasksService } from '@shared/tasks.service';
import { ViewsService } from '@shared/views.service';

import { ToolbarComponent } from '../core/toolbar/toolbar.component';
import { ResizedDirective } from '../core/directives/resized.directive';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { NavigationButtonComponent } from './navigation-button/navigation-button.component';
import { LogbookDataService } from '@shared/remote-data.service';

@Component({
  selector: 'app-logbook',
  templateUrl: './logbook.component.html',
  styleUrls: ['./logbook.component.scss'],
  imports: [
    ToolbarComponent,
    ResizedDirective,
    MatTooltip,
    RouterLink,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    MatIcon,
    NavigationButtonComponent,
    RouterOutlet,
    CdkTrapFocus,
  ],
})
export class LogbookComponent implements OnInit, OnDestroy {
  @ViewChild('addTrigger') private addTrigger: MatMenuTrigger;
  readonly scicatEnabled: boolean;
  readonly logbookId = signal<string | null>(null);
  readonly numTasks = this.tasks.numTasks;
  readonly sidenavOpened = signal(true);
  readonly mobile = signal(false);
  readonly widgetConfigs = this.views.widgetConfigs;
  readonly sections = [
    { type: 'logbook', icon: 'menu_book', label: 'Logbook' },
    { type: 'tasks', icon: 'checklist', label: 'Tasks' },
    { type: 'chat', icon: 'forum', label: 'Chat' },
    { type: 'snippetViewer', icon: 'pageview', label: 'Viewer' },
    { type: 'scicatViewer', icon: 'dataset', label: 'SciCat' },
  ];
  readonly widgetIndices = computed(() => {
    const indices = new Map<string, number[]>();
    this.widgetConfigs().forEach((widget, index) => {
      const type = widget.config.general.type;
      const entries = indices.get(type) ?? [];
      if (type !== 'tasks' || !entries.length) entries.push(index);
      indices.set(type, entries);
    });
    return indices;
  });
  subscriptions: Subscription[] = [];

  constructor(
    private route: ActivatedRoute,
    private logbookInfo: LogbookInfoService,
    private logbookDataService: LogbookDataService,
    private tasks: TasksService,
    private views: ViewsService,
    private router: Router,

    protected dashboard: DashboardEditService,
    private hotkeys: Hotkeys,
    appConfig: AppConfigService,
  ) {
    this.scicatEnabled = !!appConfig.getScicatSettings()?.scicatWidgetEnabled;
  }

  ngOnInit() {
    this.setMobileDependentOptions();
    this.subscriptions.push(
      this.hotkeys
        .addShortcut({
          keys: 'shift.control.d',
          description: { label: 'Add a widget', group: 'Dashboard' },
        })
        .subscribe(() => this.addTrigger?.openMenu()),
    );
    this.subscriptions.push(
      this.route.paramMap.subscribe((params) => {
        this.logbookId.set(params.get('logbookId'));
        this.updateLogbookInfo();
        this.logbookDataService.touchLogbook(this.logbookId()).catch(() => {
          console.error('Error touching logbook');
        });
      }),
    );
  }

  async updateLogbookInfo(): Promise<void> {
    if (this.logbookId() && this.logbookInfo.logbookInfo?.id !== this.logbookId()) {
      await this.logbookInfo.getLogbookInfo(this.logbookId());
    }
  }

  openMenu(): void {
    if (this.sidenavOpened()) this.closeMenu();
    else this.sidenavOpened.set(true);
  }

  closeMenu(): void {
    if (!this.mobile() || !this.sidenavOpened()) return;
    this.sidenavOpened.set(false);
    if (document.activeElement?.closest('#logbook-menu'))
      document.querySelector<HTMLElement>('.bar__menu')?.focus();
  }

  async openDashboardItem(index: number) {
    this.closeMenu();
    if (this.route.firstChild?.snapshot.routeConfig?.path !== 'dashboard') {
      const activated = await this.router.navigate(['dashboard'], { relativeTo: this.route });
      if (!activated) return;
    }
    this.dashboard.selectWidget.next(index);
  }

  @HostListener('window:resize')
  onResized() {
    this.setMobileDependentOptions();
  }

  private setMobileDependentOptions() {
    this.mobile.set(window.innerWidth < 960);
    this.sidenavOpened.set(!this.mobile());
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach((subscription) => subscription.unsubscribe());
  }
}

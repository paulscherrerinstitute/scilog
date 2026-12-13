import { Component, HostListener, OnInit, OnDestroy, signal, computed } from '@angular/core';
import { ChangeStreamNotification } from '@shared/changestreamnotification.model';
import { Subscription } from 'rxjs';
import {
  ActivatedRoute,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { Logbooks } from '@model/logbooks';
import { TasksService } from '@shared/tasks.service';
import { ViewsService } from '@shared/views.service';
import { ToolbarComponent } from '../core/toolbar/toolbar.component';
import { ResizedDirective } from '../core/directives/resized.directive';
import { MatDrawerMode } from '@angular/material/sidenav';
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
    RouterLinkActive,
    MatIcon,
    NavigationButtonComponent,
    RouterOutlet,
    CdkTrapFocus,
  ],
})
export class LogbookComponent implements OnInit, OnDestroy {
  readonly logbookId = signal<string | null>(null);

  showLoadingCircle = true;
  array: ChangeStreamNotification[];

  readonly numTasks = this.tasks.numTasks;

  readonly sidenavOpened = signal(true);
  sidenavOver: MatDrawerMode = 'push';
  expandHeight = '42px';
  collapseHeight = '42px';
  displayMode = 'flat';
  readonly mobile = signal(false);
  viewOption = 'table';
  logbook: Logbooks;
  readonly widgetConfigs = this.views.widgetConfigs;
  dashboardView = true;

  private readonly widgetIndices = computed(() => {
    const indices = new Map<string, number[]>();
    this.widgetConfigs().forEach((widget, index) => {
      const type = widget.config.general.type;
      const entries = indices.get(type) ?? [];
      entries.push(index);
      indices.set(type, entries);
    });
    return indices;
  });
  readonly logbookContainer = computed(() => this.widgetIndices().get('logbook') ?? []);
  readonly tasksContainer = computed(() => this.widgetIndices().get('tasks') ?? []);
  readonly chatContainer = computed(() => this.widgetIndices().get('chat') ?? []);
  readonly snippetViewerContainer = computed(() => this.widgetIndices().get('snippetViewer') ?? []);

  subscriptions: Subscription[] = [];

  constructor(
    private route: ActivatedRoute,
    private logbookInfo: LogbookInfoService,
    private logbookDataService: LogbookDataService,
    private tasks: TasksService,
    private views: ViewsService,
    private router: Router,
  ) {}

  ngOnInit(): void {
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

  openDashboardItem(id: number): void {}

  initialNavigation(): void {
    if (this.mobile() && this.logbookId()) {
      this.router.navigate(['logbooks/' + this.logbookId() + '/dashboard-item'], {
        queryParams: { id: 0 },
      });
    }
  }

  @HostListener('window:resize')
  onResized(): void {
    this.setMobileDependentOptions();
  }

  private setMobileDependentOptions(): void {
    this.mobile.set(window.innerWidth < 960);
    if (this.mobile()) {
      this.sidenavOpened.set(false);
      this.sidenavOver = 'over';
      if (this.route.snapshot.queryParams.id) {
        this.dashboardView = false;
      }
    } else {
      this.sidenavOpened.set(true);
      this.sidenavOver = 'side';
    }
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach((subscription) => subscription.unsubscribe());
  }
}

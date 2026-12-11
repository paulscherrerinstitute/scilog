import { Component, HostListener, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { ChangeStreamNotification } from '@shared/changestreamnotification.model';
import { Subscription, filter } from 'rxjs';
import {
  ActivatedRoute,
  NavigationCancel,
  NavigationEnd,
  NavigationSkipped,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { Logbooks } from '@model/logbooks';
import { WidgetConfig } from '@model/config';
import { TasksService } from '@shared/tasks.service';
import { ViewsService } from '@shared/views.service';
import { TagService } from '@shared/tag.service';
import { ToolbarComponent } from '../core/toolbar/toolbar.component';
import { ResizedDirective } from '../core/directives/resized.directive';
import { MatDrawerMode } from '@angular/material/sidenav';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { NavigationButtonComponent } from './navigation-button/navigation-button.component';
import { LogbookDataService } from '@shared/remote-data.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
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
  logbookId: string;

  showLoadingCircle = true;
  array: ChangeStreamNotification[];

  numTasks = 0;

  sidenavOpened = true;
  sidenavOver: MatDrawerMode = 'push';
  expandHeight = '42px';
  collapseHeight = '42px';
  displayMode = 'flat';
  mobile = false;
  viewOption = 'table';
  logbook: Logbooks;
  widgetConfigs: WidgetConfig[];
  dashboardView = true;

  logbookContainer: number[] = [];
  tasksContainer: number[] = [];
  chatContainer: number[] = [];
  snippetViewerContainer: number[] = [];

  subscriptions: Subscription[] = [];

  constructor(
    private route: ActivatedRoute,
    private logbookInfo: LogbookInfoService,
    private logbookDataService: LogbookDataService,
    private tasks: TasksService,
    private views: ViewsService,
    private router: Router,
    private tags: TagService,
  ) {}

  ngOnInit() {
    this.subscriptions.push(
      this.tasks.currentTasks.subscribe((tasks) => {
        this.numTasks = this.tasks.numTasks;
      }),
    );

    this.subscriptions.push(
      this.views.currentWidgetConfigs.subscribe((view) => {
        if (view != null && view.length > 0) {
          this.widgetConfigs = view;
          this.logbookContainer = [];
          this.chatContainer = [];
          this.tasksContainer = [];
          this.snippetViewerContainer = [];
          view.forEach((view, index) => {
            switch (view.config.general.type) {
              case 'logbook':
                this.logbookContainer.push(index);
                break;
              case 'chat':
                this.chatContainer.push(index);
                break;
              case 'tasks':
                this.tasksContainer.push(index);
                break;
              case 'snippetViewer':
                this.snippetViewerContainer.push(index);
                break;
              default:
                break;
            }
          });
        }
      }),
    );

    this.subscriptions.push(
      this.router.events
        .pipe(
          filter((event) =>
            [NavigationEnd, NavigationSkipped, NavigationCancel].some(
              (end) => event instanceof end,
            ),
          ),
        )
        .subscribe(() => this.closeMenu()),
    );

    this.subscriptions.push(
      this.route.paramMap.subscribe((params) => {
        this.logbookId = params.get('logbookId');
        this.updateLogbookInfo();
        this.logbookDataService.touchLogbook(this.logbookId).catch(() => {
          console.error('Error touching logbook');
        });
      }),
    );
  }

  async updateLogbookInfo() {
    const open = this.logbookInfo.logbookInfo;
    if (open?.id !== this.logbookId) {
      if (open) this.logbookInfo.logbookInfo = null;
      await this.logbookInfo.getLogbookInfo(this.logbookId);
    }
    await this.tags.updateTags();
  }

  openMenu() {
    if (this.sidenavOpened) this.closeMenu();
    else this.sidenavOpened = true;
  }

  closeMenu() {
    if (!this.mobile || !this.sidenavOpened) return;
    this.sidenavOpened = false;
    if (document.activeElement?.closest('#logbook-menu'))
      document.querySelector<HTMLElement>('.bar__menu')?.focus();
  }

  openDashboardItem(id: number) {}

  initialNavigation() {
    if (this.mobile && this.logbookId) {
      this.router.navigate(['logbooks/' + this.logbookId + '/dashboard-item'], {
        queryParams: { id: 0 },
      });
    }
  }

  @HostListener('window:resize')
  onResized() {
    this.setMobileDependentOptions();
  }

  private setMobileDependentOptions() {
    const mobile = window.innerWidth < 960;
    if (mobile !== this.mobile) this.sidenavOpened = !mobile;
    this.mobile = mobile;
    if (this.mobile) {
      this.sidenavOver = 'over';
      if (this.route.snapshot.queryParams.id) {
        this.dashboardView = false;
      }
    } else {
      this.sidenavOver = 'side';
    }
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach((subscription) => subscription.unsubscribe());
  }
}

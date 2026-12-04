import {
  computed,
  Component,
  HostListener,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy,
} from '@angular/core';
import { ChangeStreamService } from '@shared/change-stream.service';
import { ChangeStreamNotification } from '@shared/changestreamnotification.model';
import { Subscription } from 'rxjs';
import { ActivatedRoute, Router, RouterLink, RouterOutlet } from '@angular/router';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { Logbooks } from '@model/logbooks';
import { TasksService } from '@shared/tasks.service';
import { ViewsService } from '@shared/views.service';
import { TagService } from '@shared/tag.service';
import { ToolbarComponent } from '../core/toolbar/toolbar.component';
import { ResizedDirective } from '../core/directives/resized.directive';
import {
  MatSidenavContainer,
  MatSidenav,
  MatSidenavContent,
  MatDrawerMode,
} from '@angular/material/sidenav';
import { MatFabButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';
import { MatDivider } from '@angular/material/divider';
import { NavigationButtonComponent } from './navigation-button/navigation-button.component';
import { NgStyle } from '@angular/common';
import { LogbookDataService } from '@shared/remote-data.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-logbook',
  templateUrl: './logbook.component.html',
  styleUrls: ['./logbook.component.scss'],
  providers: [ChangeStreamService],
  imports: [
    ToolbarComponent,
    ResizedDirective,
    MatSidenavContainer,
    MatSidenav,
    MatFabButton,
    MatTooltip,
    RouterLink,
    MatIcon,
    MatDivider,
    NavigationButtonComponent,
    MatSidenavContent,
    NgStyle,
    RouterOutlet,
  ],
})
export class LogbookComponent implements OnInit, OnDestroy {
  logbookId: string;

  showLoadingCircle = true;
  array: ChangeStreamNotification[];

  readonly numTasks = this.tasks.numTasks;

  sidenavOpened = true;
  sidenavOver: MatDrawerMode = 'push';
  expandHeight = '42px';
  collapseHeight = '42px';
  displayMode = 'flat';
  mobile = false;
  viewOption = 'table';
  logbook: Logbooks;
  readonly widgetConfigs = computed(() => this.views.widgets() ?? []);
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
    private tags: TagService,
  ) {}

  ngOnInit() {
    this.subscriptions.push(
      this.route.paramMap.subscribe((params) => {
        this.logbookId = params.get('logbookId');
        console.log('logbook: ', this.logbookId);
        this.updateLogbookInfo();
        this.logbookDataService.touchLogbook(this.logbookId).catch(() => {
          console.error('Error touching logbook');
        });
      }),
    );
  }

  async updateLogbookInfo() {
    if (this.logbookInfo.logbookInfo == null) {
      await this.logbookInfo.getLogbookInfo(this.logbookId);
    }
    await this.tags.updateTags();
    console.log(this.tags.getTags());
  }

  openMenu() {
    this.sidenavOpened = !this.sidenavOpened;
  }

  deactivateLogbook() {
    this.logbookInfo.logbookInfo = null;
  }

  openDashboardItem(id: number) {}

  initialNavigation() {
    if (this.mobile && this.logbookId) {
      console.log(['logbooks/' + this.logbookId + '/dashboard-item']);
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
    this.mobile = window.innerWidth < 959;
    if (this.mobile) {
      this.sidenavOpened = false;
      this.sidenavOver = 'over';
      if (this.route.snapshot.queryParams.id) {
        this.dashboardView = false;
      }
    } else {
      this.sidenavOpened = true;
      this.sidenavOver = 'side';
    }
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach((subscription) => subscription.unsubscribe());
  }
}

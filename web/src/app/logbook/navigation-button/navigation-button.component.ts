import {
  Component,
  Input,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { WidgetConfig } from '@model/config';
import { Menu } from '@angular/aria/menu';
import { MENU } from 'src/app/core/menu/menu';
import { MatIcon } from '@angular/material/icon';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-navigation-button',
  templateUrl: './navigation-button.component.html',
  styleUrls: ['./navigation-button.component.scss'],
  imports: [MatIcon, ...MENU],
})
export class NavigationButtonComponent implements OnInit, OnDestroy {
  @Input()
  widgetConfigs: WidgetConfig[];

  @Input()
  logbookId: string;

  @Input()
  container: number[];

  @Input()
  type: string;

  @Input()
  badgeNumber: number;

  protected readonly menu = viewChild<Menu<string>>('menu');

  iconName: string;
  iconTip: string;
  urlPath: object;
  /** The widget that is open full page right now, if any. */
  activeIndex: number | null = null;
  subscriptions: Subscription[] = [];

  constructor(
    private router: Router,
    private route: ActivatedRoute,
  ) {}

  ngOnInit(): void {
    if (this.route.parent != null) {
      this.subscriptions.push(
        this.route.parent.url.subscribe((urlPath) => {
          this.urlPath = urlPath;
        }),
      );
    }

    // The rail marks the widget that is open; follow the address to know which one that is.
    if (this.router.events) {
      this.subscriptions.push(
        this.router.events.subscribe((event) => {
          if (event instanceof NavigationEnd) this.updateActive();
        }),
      );
    }
    this.updateActive();

    switch (this.type) {
      case 'logbook':
        this.iconName = 'menu_book';
        this.iconTip = 'Logbook';
        break;
      case 'task':
        this.iconName = 'checklist';
        this.iconTip = 'Tasks';
        break;
      case 'chat':
        this.iconName = 'forum';
        this.iconTip = 'Chat';
        break;
      case 'snippetViewer':
        this.iconName = 'pageview';
        this.iconTip = 'Viewer';
        break;
      default:
        break;
    }
  }

  get isActive(): boolean {
    return this.activeIndex !== null && !!this.container?.includes(this.activeIndex);
  }

  private updateActive() {
    const [path, query = ''] = (this.router.url ?? '').split('?');
    const id = new URLSearchParams(query).get('id');
    this.activeIndex =
      path.endsWith('/dashboard-item') && id !== null && /^\d+$/.test(id) ? Number(id) : null;
  }

  navigateToItem(index: number) {
    if (typeof this.urlPath != 'undefined') {
      this.router.navigate(['logbooks/' + this.logbookId + '/dashboard-item'], {
        queryParams: { id: index },
      });
    }
  }

  ngOnDestroy(): void {
    //Called once, before the instance is destroyed.
    //Add 'implements OnDestroy' to the class.
    this.subscriptions.forEach((sub) => {
      sub.unsubscribe();
    });
  }
}

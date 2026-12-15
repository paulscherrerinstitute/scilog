import { Component, Input, OnInit } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import { toSignal } from '@angular/core/rxjs-interop';
import { WidgetConfig } from '@model/config';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { MatIcon } from '@angular/material/icon';

@Component({
  selector: 'app-navigation-button',
  templateUrl: './navigation-button.component.html',
  styleUrls: ['./navigation-button.component.scss'],
  imports: [MatMenuTrigger, MatIcon, MatMenu, MatMenuItem],
})
export class NavigationButtonComponent implements OnInit {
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

  iconName: string;
  iconTip: string;
  readonly activeIndex = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
      startWith(this.router.url),
      map((url) => {
        const [path, query = ''] = url.split('#')[0].split('?');
        const id = new URLSearchParams(query).get('id');
        return path.endsWith('/dashboard-item') && id !== null && /^\d+$/.test(id)
          ? Number(id)
          : null;
      }),
    ),
    { requireSync: true },
  );

  constructor(private router: Router) {}

  ngOnInit(): void {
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
    const index = this.activeIndex();
    return index !== null && !!this.container?.includes(index);
  }

  /** Open the selected tile in the current logbook. */
  navigateToItem(index: number): void {
    if (!this.logbookId) return;
    void this.router.navigate(['/logbooks', this.logbookId, 'dashboard-item'], {
      queryParams: { id: index },
    });
  }
}

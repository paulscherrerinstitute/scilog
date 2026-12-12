import { Component, Input, output, inject } from '@angular/core';
import { DashboardEditService } from '@shared/dashboard-edit.service';

import { WidgetConfig } from '@model/config';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { MatIcon } from '@angular/material/icon';

@Component({
  selector: 'app-navigation-button',
  templateUrl: './navigation-button.component.html',
  styleUrls: ['./navigation-button.component.scss'],
  imports: [MatMenuTrigger, MatIcon, MatMenu, MatMenuItem],
})
export class NavigationButtonComponent {
  @Input()
  widgetConfigs: WidgetConfig[];

  @Input()
  container: number[];

  @Input()
  badgeNumber: number;

  @Input({ required: true }) section: { type: string; icon: string; label: string };
  readonly selected = output<number>();
  protected readonly dashboard = inject(DashboardEditService);

  get activeIndex() {
    return this.dashboard.mobileWidget() ?? this.dashboard.activeTask();
  }

  get isActive(): boolean {
    return this.activeIndex !== null && !!this.container?.includes(this.activeIndex);
  }
}

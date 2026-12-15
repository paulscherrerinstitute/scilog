import { NgTemplateOutlet } from '@angular/common';
import { Component, Input, output, inject } from '@angular/core';
import { DashboardState } from '@shared/dashboard-state';

import { WidgetConfig } from '@model/config';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { MatIcon } from '@angular/material/icon';

@Component({
  selector: 'app-navigation-button',
  templateUrl: './navigation-button.component.html',
  styleUrls: ['./navigation-button.component.scss'],
  imports: [NgTemplateOutlet, MatMenuTrigger, MatIcon, MatMenu, MatMenuItem],
})
export class NavigationButtonComponent {
  @Input({ required: true }) widgets: WidgetConfig[];

  @Input()
  badgeNumber: number;

  @Input({ required: true }) section: { type: string; icon: string; label: string };
  readonly selected = output<WidgetConfig>();
  protected readonly dashboard = inject(DashboardState);

  get isActive(): boolean {
    return this.widgets.some((widget) => widget.id === this.dashboard.activeId());
  }
}

import { Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';

export type WidgetType = 'logbook' | 'tasks' | 'snippetViewer' | 'scicatViewer';

@Injectable({ providedIn: 'root' })
export class DashboardEditService {
  readonly addWidget = new Subject<WidgetType>();
  readonly selectWidget = new Subject<number>();
  readonly activeTask = signal<number | null>(null);
  readonly mobileWidget = signal<number | null>(null);
  readonly available = signal(false);
}

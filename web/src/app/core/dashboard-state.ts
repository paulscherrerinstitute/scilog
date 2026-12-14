import { toSignal } from '@angular/core/rxjs-interop';
import { fromEvent, map, Subject } from 'rxjs';
import { Injectable, signal, computed } from '@angular/core';

const isPhone = () => window.innerWidth < 960;
export type WidgetType = 'logbook' | 'tasks' | 'snippetViewer' | 'scicatViewer';

@Injectable()
export class DashboardState {
  readonly addWidget = new Subject<WidgetType>();
  readonly mobile = toSignal(fromEvent(window, 'resize').pipe(map(isPhone)), {
    initialValue: isPhone(),
  });
  readonly toggleTasks = new Subject<void>();
  readonly selection = signal<{ id: string; snippetId?: string } | null>(null);
  readonly activeId = signal<string | null>(null);
  readonly mounted = signal(false);
  readonly available = computed(() => this.mounted() && !this.mobile());
}

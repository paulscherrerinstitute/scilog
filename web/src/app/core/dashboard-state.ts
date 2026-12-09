import { WidgetItemConfig, WidgetType } from '@model/config';
import { toSignal } from '@angular/core/rxjs-interop';
import { fromEvent, map, Subject } from 'rxjs';
import { Injectable, signal, computed } from '@angular/core';

const isPhone = () => window.innerWidth < 960;

export interface SearchRequest {
  query: string;
  feed?: WidgetItemConfig;
}

@Injectable()
export class DashboardState {
  readonly addWidget = new Subject<WidgetType>();
  readonly mobile = toSignal(fromEvent(window, 'resize').pipe(map(isPhone)), {
    initialValue: isPhone(),
  });
  /** Whether another view may replace what is open. The mounted dashboard decides. */
  mayChangeView = (): boolean => true;
  readonly toggleTasks = new Subject<void>();
  readonly searchRequests = new Subject<SearchRequest>();
  readonly selection = signal<{ id: string; snippetId?: string } | null>(null);
  readonly activeId = signal<string | null>(null);
  readonly mounted = signal(false);
  readonly available = computed(() => this.mounted() && !this.mobile());
}

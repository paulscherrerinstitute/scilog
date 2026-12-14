import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import { WidgetItemConfig } from '@model/config';

export interface SearchSelection {
  widgetId?: string;
  event: { id?: string };
  config: Pick<WidgetItemConfig, 'general'>;
}

@Injectable({ providedIn: 'root' })
export class ScrollToElementService {
  private readonly selections = new Subject<SearchSelection>();
  $selectedItem = this.selections.asObservable();

  /** Send a search jump only to currently mounted widgets. */
  select(selection: SearchSelection): void {
    this.selections.next(selection);
  }
}

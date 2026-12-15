import { Injectable, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { SearchDataService } from '@shared/remote-data.service';
import { ScrollBaseService } from '@shared/scroll-base.service';
import { Basesnippets } from '@model/basesnippets';
import { WidgetItemConfig } from '@model/config';

@Injectable({ providedIn: 'root' })
export class SearchScrollService extends ScrollBaseService {
  private search = '';
  private readonly empty = signal(false);
  /** Only the first page can establish that the search has no matches. */
  readonly noMatches = this.empty.asReadonly();

  constructor(private readonly dataService: SearchDataService) {
    super();
  }

  /** Cancel ranges from the last term before opening a new search. */
  override reset(search = ''): void {
    this.search = search;
    this.empty.set(false);
    super.reset();
  }

  protected override loadRange(
    index: number,
    count: number,
    config: WidgetItemConfig,
  ): Observable<Basesnippets[]> {
    const page = this.dataService.getDataBuffer$({ index, count, config, search: this.search });
    return index === 0 ? page.pipe(tap((rows) => this.empty.set(rows.length === 0))) : page;
  }
}

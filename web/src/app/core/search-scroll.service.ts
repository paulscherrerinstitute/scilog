import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { SearchDataService } from '@shared/remote-data.service';
import { ScrollBaseService } from '@shared/scroll-base.service';
import { Basesnippets } from '@model/basesnippets';
import { WidgetItemConfig } from '@model/config';

@Injectable({ providedIn: 'root' })
export class SearchScrollService extends ScrollBaseService {
  private search = '';
  constructor(private readonly dataService: SearchDataService) {
    super();
  }

  /** Cancel ranges from the last term before opening a new search. */
  override reset(search = ''): void {
    this.search = search;
    super.reset();
  }

  protected override loadRange(
    index: number,
    count: number,
    config: WidgetItemConfig,
  ): Observable<Basesnippets[]> {
    return this.dataService.getDataBuffer$({ index, count, config, search: this.search });
  }
}

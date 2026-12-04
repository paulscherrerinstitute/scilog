import { Injectable, signal } from '@angular/core';
import { Logbooks } from '@model/logbooks';
import { ViewsService } from './views.service';
import { LogbookDataService } from '@shared/remote-data.service';

@Injectable({
  providedIn: 'root',
})
export class LogbookInfoService {
  private readonly logbook = signal<Logbooks>(null);
  readonly currentLogbookInfo = this.logbook.asReadonly();
  private _availLogbooks: Logbooks[] = [];
  private requestId = 0;

  constructor(
    private dataService: LogbookDataService,
    private views: ViewsService,
  ) {}

  async getLogbookInfo(id: string) {
    const requestId = ++this.requestId;
    const logbook = await this.dataService._getLogbookInfo(id);
    if (requestId === this.requestId) this.logbookInfo = logbook;
  }

  async getAvailLogbooks() {
    this.availLogbooks = await this.dataService._getAvailLogbooks();
  }

  public get availLogbooks(): Logbooks[] {
    if (this._availLogbooks.length == 0) {
      this.getAvailLogbooks();
    }
    return this._availLogbooks;
  }
  public set availLogbooks(value: Logbooks[]) {
    this._availLogbooks = value;
    console.log('updating logbook');
  }

  get logbookInfo() {
    return this.logbook();
  }

  set logbookInfo(logbook: Logbooks) {
    this.requestId++;
    const previousId = this.logbook()?.id;
    this.logbook.set(logbook);
    if (!logbook || previousId !== logbook.id) this.updateViews();
  }

  updateViews() {
    this.views.getLogbookViews(this.logbook());
  }
}

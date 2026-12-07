import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

/** Lets any part of a logbook page ask for the search to open with something to look for. */
@Injectable({ providedIn: 'root' })
export class SearchRequestService {
  private readonly asked = new Subject<string>();
  readonly requests = this.asked.asObservable();

  open(query: string) {
    this.asked.next(query);
  }
}

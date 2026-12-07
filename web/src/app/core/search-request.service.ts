import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class SearchRequestService {
  private readonly asked = new Subject<string>();
  readonly requests = this.asked.asObservable();

  open(query: string) {
    this.asked.next(query);
  }
}

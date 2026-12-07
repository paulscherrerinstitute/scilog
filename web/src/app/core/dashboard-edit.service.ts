import { Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';

/** Lets the app bar rearrange the dashboard: it holds the button, the dashboard does the work. */
@Injectable({ providedIn: 'root' })
export class DashboardEditService {
  private readonly asked = new Subject<void>();
  /** Someone wants to start or stop rearranging. */
  readonly toggles = this.asked.asObservable();
  /** A dashboard is on the page, with the room to rearrange it. */
  readonly available = signal(false);
  readonly editing = signal(false);

  toggle() {
    this.asked.next();
  }
}

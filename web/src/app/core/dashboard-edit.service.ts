import { Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class DashboardEditService {
  private readonly asked = new Subject<void>();
  readonly toggles = this.asked.asObservable();
  readonly available = signal(false);
  readonly editing = signal(false);

  toggle() {
    this.asked.next();
  }
}

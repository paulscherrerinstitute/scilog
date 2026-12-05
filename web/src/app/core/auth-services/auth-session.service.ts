import { Injectable, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { filter, fromEvent, map, merge, Subject, tap, share } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class AuthSessionService {
  private readonly document = inject(DOCUMENT);
  private readonly changed = new Subject<void>();
  readonly changes = merge(
    this.changed,
    fromEvent<StorageEvent>(window, 'storage').pipe(
      filter((event) => event.key === 'id_token' || event.key === null),
      map(() => undefined),
      // Rebuild the page identity and its data, not just the socket, after another tab signs in/out.
      tap(() => this.document.location.reload()),
    ),
  ).pipe(share());

  get token(): string | null {
    return localStorage.getItem('id_token');
  }

  start(token: string, sessionId: string) {
    localStorage.setItem('id_token', token);
    localStorage.setItem('id_session', sessionId);
    this.changed.next();
  }

  end() {
    localStorage.removeItem('id_token');
    localStorage.removeItem('id_session');
    this.changed.next();
  }
}

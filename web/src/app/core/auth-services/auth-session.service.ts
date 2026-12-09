import { DestroyRef, Injectable, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Observable, Subject } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class AuthSessionService {
  private readonly document: Document = inject(DOCUMENT);
  private readonly changed: Subject<void> = new Subject<void>();
  readonly changes: Observable<void> = this.changed.asObservable();

  private readonly onStorageChange = (event: StorageEvent): void => {
    if (event.storageArea && event.storageArea !== this.document.defaultView?.localStorage) return;
    if (event.key !== 'id_token' && event.key !== null) return;
    this.changed.next();
    this.document.location.reload();
  };

  constructor() {
    const window: Window | null = this.document.defaultView;
    window?.addEventListener('storage', this.onStorageChange);
    inject(DestroyRef).onDestroy(() => {
      window?.removeEventListener('storage', this.onStorageChange);
      this.changed.complete();
    });
  }

  get token(): string | null {
    return localStorage.getItem('id_token');
  }

  start(token: string, sessionId: string): void {
    localStorage.setItem('id_token', token);
    localStorage.setItem('id_session', sessionId);
    this.changed.next();
  }

  end(): void {
    localStorage.removeItem('id_token');
    localStorage.removeItem('id_session');
    this.changed.next();
  }
}

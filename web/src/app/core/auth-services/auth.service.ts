import { Injectable } from '@angular/core';
import { shareReplay, timeout } from 'rxjs/operators';
import { tap } from 'rxjs/operators';
import { AuthDataService } from '@shared/remote-data.service';
import { ScicatAuthService } from './scicat-auth.service';
import { AuthSessionService } from './auth-session.service';

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  forceReload = false;
  constructor(
    private dataService: AuthDataService,
    private scicatAuth: ScicatAuthService,
    private session: AuthSessionService,
  ) {}

  login(principal: string, password: string) {
    return this.dataService.login(principal, password).pipe(
      timeout(3000),
      tap((res) => {
        this.setSession(res);
      }),
      shareReplay(),
    );
  }

  setSession(authResult: { token: string }) {
    // it would be good to get an expiration date for the token...
    this.session.start(authResult.token, this.getRandomId());
  }

  logout() {
    this.session.end();
    this.scicatAuth.markLoggedOut();
    sessionStorage.removeItem('scilog-auto-selection-logbook');
    this.forceReload = true;
  }

  /** Create a compact identifier stored with entry edits. */
  getRandomId(): string {
    const bytes: Uint8Array = crypto.getRandomValues(new Uint8Array(8));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  getScilogToken(): string | null {
    return localStorage.getItem('id_token');
  }
}

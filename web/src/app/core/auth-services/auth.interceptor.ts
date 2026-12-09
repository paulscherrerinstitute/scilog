import { inject, Injectable } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import {
  HttpRequest,
  HttpHandler,
  HttpEvent,
  HttpInterceptor,
  HttpResponse,
  HttpErrorResponse,
} from '@angular/common/http';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { ServerSettingsService } from '@shared/config/server-settings.service';
import { ScicatAuthService } from './scicat-auth.service';
import { AuthSessionService } from './auth-session.service';
import { isAuthPage, loginUrl } from './return-url';

@Injectable()
export class AuthInterceptor implements HttpInterceptor {
  private serverSettingsService = inject(ServerSettingsService);
  private scicatAuth = inject(ScicatAuthService);
  private session = inject(AuthSessionService);
  private location = inject(DOCUMENT).location;

  private logout() {
    this.session.end();
    this.scicatAuth.markLoggedOut();
    sessionStorage.removeItem('scilog-auto-selection-logbook');
    // a wrong password on the login page also answers 401; stay there so the
    // message and the return address are kept. Also stay on the SciCat
    // callback, so its access token is not copied into a return address.
    const { pathname, search, hash } = this.location;
    if (isAuthPage(pathname)) return;
    this.location.href = loginUrl(pathname + search + hash);
  }

  private isSameOrigin(url: string, base?: string): boolean {
    try {
      return !!base && new URL(url).origin === new URL(base).origin;
    } catch {
      // new URL(...) fails for request to static assets (e.g. /assets/config.json)
      return false;
    }
  }

  private handle_request(handler: HttpHandler, req: HttpRequest<any>) {
    return handler.handle(req).pipe(
      tap({
        next: (event: HttpEvent<any>) => {
          if (event instanceof HttpResponse) {
            // console.log(cloned);
            // console.log("Service Response thr Interceptor");
          }
        },
        error: (err: any) => {
          if (err instanceof HttpErrorResponse) {
            if (err.status === 0 || err.status >= 500) {
              console.error('HTTP request failed', err.status, err.message);
            } else {
              console.warn('HTTP request rejected', err.status, err.message);
            }
            if (err.status === 401) {
              if (
                this.isSameOrigin(err.url, this.serverSettingsService.getSciCatServerAddress()) ||
                this.isSameOrigin(err.url, this.serverSettingsService.getScicatRocrateBaseUrl())
              ) {
                // SciCat rejected our token, directly or via the rocrate service
                // (which authenticates with the same token). Drop the SciCat
                // session so features offer to reconnect; the user signs in again
                // when they choose, without interrupting their SciLog work.
                this.scicatAuth.markLoggedOut();
              } else if (
                this.isSameOrigin(err.url, this.serverSettingsService.getServerAddress())
              ) {
                this.logout();
              }
            }
          }
        },
      }),
    );
  }

  intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
    let idToken = '';
    // Check if request is to scicat or scilog backend and include their respective tokens.
    // Requests to any other origin (e.g. scicat-rocrate service) should include neither token.
    if (this.isSameOrigin(req.url, this.serverSettingsService.getSciCatServerAddress())) {
      idToken = this.scicatAuth.token;
    } else if (this.isSameOrigin(req.url, this.serverSettingsService.getServerAddress())) {
      idToken = localStorage.getItem('id_token');
    }

    if (idToken) {
      const cloned = req.clone({
        headers: req.headers.set('Authorization', 'Bearer ' + idToken),
      });
      return this.handle_request(next, cloned);
    } else {
      return this.handle_request(next, req);
    }
  }
}

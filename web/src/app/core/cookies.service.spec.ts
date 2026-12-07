import { TestBed } from '@angular/core/testing';
import { CookieService } from 'ngx-cookie-service';

import { CookiesService } from './cookies.service';

describe('CookiesService', () => {
  let service: CookiesService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(CookiesService);
  });

  it('sets the token handoff cookie at the root path', () => {
    const set = spyOn(service['cookieService'], 'set');
    service.idToken = 'token';
    expect(set).toHaveBeenCalledOnceWith('id_token', 'token', { path: '/' });
  });

  it('clears the root token cookie', () => {
    const remove = spyOn(service['cookieService'], 'delete');
    service.clearIdToken();
    expect<unknown>(remove.calls.allArgs()).toEqual([['id_token', '/']]);
  });
});

describe('CookiesService browser path handling', () => {
  let service: CookiesService;
  let cookies: CookieService;
  let originalUrl: string;

  beforeEach(() => {
    originalUrl = window.location.href;
    TestBed.configureTestingModule({});
    service = TestBed.inject(CookiesService);
    cookies = TestBed.inject(CookieService);
    window.history.replaceState(null, '', '/logbooks/book/dashboard');
  });

  afterEach(() => {
    cookies.delete('id_token', '/');
    window.history.replaceState(null, '', originalUrl);
  });

  it('makes the handoff token available at the OAuth logout path', () => {
    service.idToken = 'handoff-token';
    window.history.replaceState(null, '', '/auth/oidc/logout');
    expect(cookies.get('id_token')).toBe('handoff-token');
  });

  it('removes the root cookie from a nested route', () => {
    service.idToken = 'handoff-token';
    expect(cookies.check('id_token')).toBeTrue();
    service.clearIdToken();
    expect(cookies.check('id_token')).toBeFalse();
    window.history.replaceState(null, '', '/auth/oidc/logout');
    expect(cookies.check('id_token')).toBeFalse();
  });
});

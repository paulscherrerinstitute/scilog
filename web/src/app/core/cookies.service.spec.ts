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
    const set = vi.spyOn(service['cookieService'], 'set').mockImplementation(() => undefined);
    service.idToken = 'token';
    expect(set).toHaveBeenCalledExactlyOnceWith('id_token', 'token', { path: '/' });
  });

  it('clears the root token cookie', () => {
    const remove = vi.spyOn(service['cookieService'], 'delete').mockImplementation(() => undefined);
    service.clearIdToken();
    expect<unknown>(remove.mock.calls).toEqual([['id_token', '/']]);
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
    expect(cookies.check('id_token')).toBe(true);
    service.clearIdToken();
    expect(cookies.check('id_token')).toBe(false);
    window.history.replaceState(null, '', '/auth/oidc/logout');
    expect(cookies.check('id_token')).toBe(false);
  });
});

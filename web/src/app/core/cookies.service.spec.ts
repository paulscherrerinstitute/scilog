import { TestBed } from '@angular/core/testing';

import { CookiesService } from './cookies.service';

describe('CookiesService', () => {
  let service: CookiesService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(CookiesService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
  it('clears authentication cookies at the current route and root', () => {
    const remove = spyOn(service['cookieService'], 'delete');
    service.clearIdToken();
    expect<unknown>(remove.calls.allArgs()).toEqual([['id_token'], ['id_token', '/']]);
  });
});

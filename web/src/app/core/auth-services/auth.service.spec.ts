import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, inject } from '@angular/core/testing';

import { AuthService } from './auth.service';
import { ServerSettingsService } from '../config/server-settings.service';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

describe('AuthService', () => {
  let service: AuthService;
  let spyServerSettingsService = {
    getServerAddress: vi.fn().mockReturnValue('http://192.168.1.21:3000/'),
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      teardown: { destroyAfterEach: true },
      imports: [],
      providers: [
        AuthService,
        { provide: ServerSettingsService, useValue: spyServerSettingsService },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(AuthService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should be initialized', inject([AuthService], (authService: AuthService) => {
    expect(authService).toBeTruthy();
  }));

  it('should perform login correctly', inject(
    [AuthService, HttpTestingController, ServerSettingsService],
    (authService: AuthService, backend: HttpTestingController) => {
      // Set up
      const responseObject = { token: 'a-token' };
      const principal = 'test@example.com';
      const password = 'testPassword';
      let response = null;
      // End Setup

      authService.login(principal, password).subscribe(
        (receivedResponse: any) => {
          response = receivedResponse;
        },
        (error: any) => {},
      );

      const requestWrapper = backend.expectOne({ url: 'http://192.168.1.21:3000/users/login' });
      requestWrapper.flush(responseObject);

      expect(requestWrapper.request.method).toEqual('POST');
      expect(response).toEqual(responseObject);
      expect(localStorage.getItem('id_token')).toEqual('a-token');
    },
  ));

  it('ignores a pending login after another tab switches accounts', () => {
    const original = localStorage.getItem('id_token');
    try {
      const next = vi.fn();
      service.login('test@example.com', 'password').subscribe(next);
      const request = TestBed.inject(HttpTestingController).expectOne(
        'http://192.168.1.21:3000/users/login',
      );
      localStorage.setItem('id_token', 'replacement');
      request.flush({ token: 'stale' });
      expect(next).not.toHaveBeenCalled();
      expect(localStorage.getItem('id_token')).toBe('replacement');
    } finally {
      if (original === null) localStorage.removeItem('id_token');
      else localStorage.setItem('id_token', original);
    }
  });

  it('generates a 16-character edit-session ID from eight secure random bytes', () => {
    const random = vi
      .spyOn(crypto, 'getRandomValues')
      .mockReturnValue(new Uint8Array([0, 1, 15, 16, 127, 128, 254, 255]));
    expect(service.getRandomId()).toBe('00010f107f80feff');
    expect(random).toHaveBeenCalledExactlyOnceWith(expect.any(Uint8Array));
    expect((random.mock.calls.at(-1)[0] as Uint8Array).length).toBe(8);
  });

  it('does not print the token to the console', () => {
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined);
    service.setSession({ token: 'a-secret-token' });
    expect(JSON.stringify(vi.mocked(log).mock.calls)).not.toContain('a-secret-token');
  });
});

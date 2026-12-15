import { UserPreferencesService } from '../app/core/user-preferences.service';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import { ServerSettingsService } from '@shared/config/server-settings.service';
import { ViewsService } from '@shared/views.service';
import { SnackbarService } from '@shared/snackbar.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { AuthSessionService } from '../app/core/auth-services/auth-session.service';
import { TestSocket } from './test-socket';

export function setupLiveLogbook(): void {
  let token: string | null;
  let session: string | null;
  beforeEach(() => {
    token = localStorage.getItem('id_token');
    session = localStorage.getItem('id_session');
    TestSocket.instances = [];
    vi.stubGlobal('WebSocket', TestSocket);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ServerSettingsService,
          useValue: {
            getServerAddress: () => '/api/',
            getSocketAddress: () => 'ws://test.invalid',
          },
        },
        { provide: UserPreferencesService, useValue: { userInfo: { roles: [] } } },
        { provide: ViewsService, useValue: { setLogbook: vi.fn() } },
        {
          provide: SnackbarService,
          useValue: {
            showServerMessage: vi.fn(),
            hideServerMessage: vi.fn(),
            showSnackbarMessage: vi.fn(),
          },
        },
      ],
    });
    TestBed.inject(AuthSessionService).start('live-token', 'session');
  });
  afterEach(() => {
    try {
      TestBed.inject(HttpTestingController).verify();
    } finally {
      TestBed.resetTestingModule();
      vi.useRealTimers();
      vi.unstubAllGlobals();
      if (token === null) localStorage.removeItem('id_token');
      else localStorage.setItem('id_token', token);
      if (session === null) localStorage.removeItem('id_session');
      else localStorage.setItem('id_session', session);
    }
  });
}

export function selectBook(id: string | null): void {
  TestBed.inject(LogbookInfoService).logbookInfo = id ? { id } : null;
  TestBed.tick();
}

export function expectSnapshot(path: string, id: string): TestRequest {
  return TestBed.inject(HttpTestingController).expectOne(
    (req) =>
      req.method === 'GET' &&
      req.url === '/api/' + path &&
      JSON.parse(req.params.get('filter')).where.parentId === id,
  );
}

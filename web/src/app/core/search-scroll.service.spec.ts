import { TestBed } from '@angular/core/testing';
import { AppConfigService } from '../app-config.service';

import { SearchScrollService } from './search-scroll.service';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

const getConfig = () => ({});

describe('SearchScrollService', () => {
  let service: SearchScrollService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [],
      providers: [
        { provide: AppConfigService, useValue: { getConfig } },
        SearchScrollService,
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(SearchScrollService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('isolates the search term and aborts obsolete ranges', async () => {
    const http = TestBed.inject(HttpTestingController);
    const config = { general: {}, filter: { targetId: 'A', additionalLogbooks: [] }, view: {} };
    service.reset('red');
    await service.initialize(config);
    const read = (): Promise<unknown[]> =>
      (service.datasource.get as (start: number, count: number) => Promise<unknown[]>)(0, 10);
    const old = read();
    await Promise.resolve();
    const red = http.expectOne((req) => req.url.endsWith('search=red'));
    service.reset('blue');
    expect(red.cancelled).toBe(true);
    const current = read();
    await Promise.resolve();
    http.expectOne((req) => req.url.endsWith('search=blue')).flush([{ id: 'blue' }]);
    expect(await old).toEqual([]);
    expect(await current).toEqual([{ id: 'blue' }]);
    http.verify();
  });
});

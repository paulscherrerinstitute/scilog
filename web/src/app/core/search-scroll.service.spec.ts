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
    const read = (index = 0): Promise<unknown[]> =>
      (service.datasource.get as (start: number, count: number) => Promise<unknown[]>)(index, 10);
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
    expect(service.noMatches()).toBe(false);
    const end = read(10);
    await Promise.resolve();
    http.expectOne((req) => req.url.endsWith('search=blue')).flush([]);
    await end;
    expect(service.noMatches()).toBe(false);

    service.reset('absent');
    const missing = read();
    await Promise.resolve();
    http.expectOne((req) => req.url.endsWith('search=absent')).flush([]);
    await missing;
    expect(service.noMatches()).toBe(true);
    service.reset('next');
    expect(service.noMatches()).toBe(false);
    http.verify();
  });
});

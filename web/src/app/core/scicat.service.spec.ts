import { TestBed } from '@angular/core/testing';

import { ScicatService, Dataset } from './scicat.service';
import { ScicatAuthService } from './auth-services/scicat-auth.service';
import { DatasetsService } from '@scicatproject/scicat-sdk-ts-angular';
import { Subject } from 'rxjs';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { AppConfigService } from '../app-config.service';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

describe('ScicatService', () => {
  let service: ScicatService;
  const getConfig = () => ({});
  const getScicatSettings = () => undefined;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [],
      providers: [
        ScicatService,
        { provide: AppConfigService, useValue: { getConfig, getScicatSettings } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(ScicatService);
  });

  it('does not patch a relationship after an account switch during the dataset read', () => {
    const auth = TestBed.inject(ScicatAuthService);
    auth.setToken('first');
    try {
      const dataset = new Subject<Dataset>();
      vi.spyOn(service, 'getDataset').mockReturnValue(dataset);
      const update = vi.spyOn(
        TestBed.inject(DatasetsService),
        'datasetsControllerFindByIdAndUpdateV3',
      );
      service.linkLogbookToDataset('book', 'pid').subscribe();
      expect(dataset.observed).toBe(true);
      auth.setToken('next');
      dataset.next({ pid: 'pid', relationships: [] } as Dataset);
      dataset.complete();
      expect(update).not.toHaveBeenCalled();
    } finally {
      auth.markLoggedOut();
    }
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});

import { deferred } from 'src/testing/deferred';
import { TestBed } from '@angular/core/testing';

import { TagService } from './tag.service';
import { TagDataService } from '@shared/remote-data.service';
import { LogbookInfoService } from '@shared/logbook-info.service';

class LogbookInfoMock {
  logbookInfo = {
    id: '1234',
  };
}

describe('TagService', () => {
  let service: TagService;
  let dataserviceSpy: any;

  beforeEach(() => {
    dataserviceSpy = {
      getTags: vi.fn().mockName('TagDataService.getTags'),
      getLastEntry: vi.fn().mockName('TagDataService.getLastEntry'),
    };

    // dataserviceSpy._getAvailLogbooks.and.returnValue(logbookMock);
    TestBed.configureTestingModule({
      providers: [
        { provide: TagDataService, useValue: dataserviceSpy },
        { provide: LogbookInfoService, useClass: LogbookInfoMock },
      ],
    });
    service = TestBed.inject(TagService);
  });

  it('keeps suggestions scoped to the selected book', async () => {
    const previous = deferred<{ name: string }[]>();
    dataserviceSpy.getTags
      .mockReturnValueOnce(previous.promise)
      .mockResolvedValueOnce([{ name: 'new' }]);
    const old = service.updateTags();
    TestBed.inject(LogbookInfoService).logbookInfo = { id: 'B' };
    await service.updateTags();
    expect(dataserviceSpy.getTags.mock.calls).toEqual([['1234'], ['B']]);
    previous.resolve([{ name: 'old' }]);
    await old;
    expect(await service.getTags()).toEqual(['new']);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});

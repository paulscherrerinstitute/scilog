import { TestBed } from '@angular/core/testing';

import { TagService } from './tag.service';
import { TagDataService } from '@shared/remote-data.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { TagsStat } from '@model/tags';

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

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('offers the tags of the open logbook, also when those of another one come late', async () => {
    const open = TestBed.inject(LogbookInfoService) as unknown as LogbookInfoMock;
    const answers: Record<string, (tags: TagsStat[]) => void> = {};
    dataserviceSpy.getTags.mockImplementation(
      (id: string) => new Promise((resolve) => (answers[id] = resolve)),
    );
    const first = service.updateTags();
    open.logbookInfo = { id: 'B' };
    const second = service.updateTags();
    answers['B']([{ name: 'cryo', count: 1 }]);
    await second;
    answers['1234']([{ name: 'beam', count: 1 }]);
    await first;
    expect(await service.getTags()).toEqual(['cryo']);
  });

  it('asks for no tags while no logbook is open', async () => {
    (TestBed.inject(LogbookInfoService) as unknown as LogbookInfoMock).logbookInfo = null;
    await service.updateTags();
    expect(dataserviceSpy.getTags).not.toHaveBeenCalled();
  });
});

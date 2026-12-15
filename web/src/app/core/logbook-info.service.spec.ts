import { TestBed } from '@angular/core/testing';

import { LogbookInfoService } from './logbook-info.service';
import { ViewsService } from './views.service';
import { of, Subject } from 'rxjs';
import { Logbooks } from '@model/logbooks';
import { LogbookDataService } from '@shared/remote-data.service';

describe('LogbookInfoService', () => {
  let service: LogbookInfoService;
  let logbookMock: Logbooks[] = [
    {
      name: 'LogbookName',
      description: 'I am the one who knocks.',
      location: '12345',
      id: 'abc123',
    },
  ];
  let dataserviceSpy: any;
  let viewsSpy: any;

  beforeEach(() => {
    dataserviceSpy = {
      getAvailableLogbooks$: vi.fn().mockName('LogbookDataService.getAvailableLogbooks$'),
      getLogbookInfo$: vi.fn().mockReturnValue(of(logbookMock[0])),
    };
    dataserviceSpy.getAvailableLogbooks$.mockReturnValue(of(logbookMock));

    viewsSpy = {
      setLogbook: vi.fn().mockName('ViewsService.setLogbook'),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: LogbookDataService, useValue: dataserviceSpy },
        { provide: ViewsService, useValue: viewsSpy },
      ],
    });
    service = TestBed.inject(LogbookInfoService);
  });

  it('keeps a loaded empty list without fetching in the getter', async () => {
    expect(service.availLogbooks).toEqual([]);
    await service.getAvailLogbooks();
    expect(service.availLogbooks).toEqual(logbookMock);
    dataserviceSpy.getAvailableLogbooks$.mockReturnValue(of([]));
    await service.getAvailLogbooks();
    expect(service.availLogbooks).toEqual([]);
    expect(dataserviceSpy.getAvailableLogbooks$).toHaveBeenCalledTimes(2);
  });

  it('cancels both pending routes when the user selects a different logbook', async () => {
    const a = new Subject<Logbooks>();
    const b = new Subject<Logbooks>();
    dataserviceSpy.getLogbookInfo$.mockReturnValueOnce(a).mockReturnValueOnce(b);
    const first = service.getLogbookInfo('a');
    expect(a.observed).toBe(true);
    const second = service.getLogbookInfo('b');
    expect(a.observed).toBe(false);
    expect(b.observed).toBe(true);
    service.logbookInfo = { id: 'c' };
    expect(b.observed).toBe(false);
    a.next({ id: 'a' });
    b.next({ id: 'b' });
    await Promise.all([first, second]);
    expect(service.logbookInfo.id).toBe('c');
    expect(viewsSpy.setLogbook).toHaveBeenCalledExactlyOnceWith({ id: 'c' });
  });

  it('should update logbook info', () => {
    expect(service.logbookInfo).toBeNull();

    service.logbookInfo = logbookMock[0];
    expect(service.logbookInfo.id).toEqual('abc123');
    expect(service.logbookInfo).toEqual(logbookMock[0]);
    expect(service.logbookInfo).not.toBeNull();

    expect(viewsSpy.setLogbook).toHaveBeenCalledExactlyOnceWith(logbookMock[0]);
  });

  it('should get available logbooks', () => {
    service.getAvailLogbooks();
    expect(service['dataService'].getAvailableLogbooks$).toHaveBeenCalled();
  });

  it('publishes the loaded logbook to both the toolbar and views', async () => {
    const current = vi.fn();
    const sub = service.currentLogbookInfo.subscribe(current);
    await service.getLogbookInfo('abc123');
    expect(dataserviceSpy.getLogbookInfo$).toHaveBeenCalledWith('abc123');
    expect(current).toHaveBeenLastCalledWith(logbookMock[0]);
    expect(viewsSpy.setLogbook).toHaveBeenCalledExactlyOnceWith(logbookMock[0]);
    sub.unsubscribe();
  });

  it('refreshes views on a location change but preserves edits across a rename', () => {
    service.logbookInfo = logbookMock[0];
    service.logbookInfo = { ...logbookMock[0], name: 'Renamed' };
    expect(viewsSpy.setLogbook).toHaveBeenCalledTimes(1);
    const moved = { ...logbookMock[0], location: 'another' };
    service.logbookInfo = moved;
    expect(viewsSpy.setLogbook).toHaveBeenCalledTimes(2);
    expect(viewsSpy.setLogbook).toHaveBeenLastCalledWith(moved);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});

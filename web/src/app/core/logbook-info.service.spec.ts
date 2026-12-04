import { TestBed } from '@angular/core/testing';

import { LogbookInfoService } from './logbook-info.service';
import { ViewsService } from './views.service';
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
    // dataServiceMock = new DataServiceMock();
    dataserviceSpy = jasmine.createSpyObj('LogbookDataService', [
      '_getAvailLogbooks',
      '_getLogbookInfo',
    ]);
    dataserviceSpy._getAvailLogbooks.and.returnValue(logbookMock);

    viewsSpy = jasmine.createSpyObj('ViewsService', ['getLogbookViews']);

    TestBed.configureTestingModule({
      providers: [
        { provide: LogbookDataService, useValue: dataserviceSpy },
        { provide: ViewsService, useValue: viewsSpy },
      ],
    });
    service = TestBed.inject(LogbookInfoService);
  });

  it('should update availLogbooks', () => {
    service.availLogbooks = logbookMock;
    expect(service['_availLogbooks']).toEqual(logbookMock);
  });

  it('should return logbook', () => {
    expect(service.currentLogbookInfo()).toBeNull();
  });

  it('should request logbooks if no logbooks are available', () => {
    spyOn(service, 'getAvailLogbooks');

    service.availLogbooks;
    expect(service['_availLogbooks'].length).toEqual(0);
    expect(service.getAvailLogbooks).toHaveBeenCalled();
  });

  it('should update logbook info', () => {
    spyOn(service, 'updateViews');

    expect(service.currentLogbookInfo()).toBeNull();

    service.logbookInfo = logbookMock[0];
    expect(service.currentLogbookInfo()).toEqual(logbookMock[0]);
    expect(service.logbookInfo).toBe(logbookMock[0]);

    expect(service.updateViews).toHaveBeenCalled();
  });

  it('should get available logbooks', () => {
    service.getAvailLogbooks();
    expect(service['dataService']._getAvailLogbooks).toHaveBeenCalled();
  });

  it('should get logbook info', () => {
    service.getLogbookInfo('123');
    expect(service['dataService']._getLogbookInfo).toHaveBeenCalledWith('123');
  });

  it('should update views', () => {
    service.updateViews();
    expect(service['views'].getLogbookViews).toHaveBeenCalledWith(service.currentLogbookInfo());
  });

  it('keeps the latest requested logbook when responses arrive out of order', async () => {
    let resolveFirst: (book: Logbooks) => void;
    let resolveSecond: (book: Logbooks) => void;
    dataserviceSpy._getLogbookInfo.and.returnValues(
      new Promise<Logbooks>((resolve) => (resolveFirst = resolve)),
      new Promise<Logbooks>((resolve) => (resolveSecond = resolve)),
    );
    const first = service.getLogbookInfo('first');
    const second = service.getLogbookInfo('second');
    const selected = { ...logbookMock[0], id: 'second' };
    resolveSecond(selected);
    await second;
    resolveFirst({ ...logbookMock[0], id: 'first' });
    await first;

    expect(service.currentLogbookInfo()).toBe(selected);
    expect(viewsSpy.getLogbookViews).toHaveBeenCalledOnceWith(selected);
  });

  for (const selection of [logbookMock[0], null]) {
    it(`ignores pending responses after ${selection ? 'direct selection' : 'clearing the logbook'}`, async () => {
      let resolveRequest: (book: Logbooks) => void;
      dataserviceSpy._getLogbookInfo.and.returnValue(
        new Promise<Logbooks>((resolve) => (resolveRequest = resolve)),
      );
      const pending = service.getLogbookInfo('old');
      service.logbookInfo = selection;
      resolveRequest({ ...logbookMock[0], id: 'old' });
      await pending;

      expect(service.currentLogbookInfo()).toBe(selection);
      expect(viewsSpy.getLogbookViews).toHaveBeenCalledOnceWith(selection);
    });
  }

  it('publishes same-logbook edits without reloading views', () => {
    service.logbookInfo = logbookMock[0];
    const renamed = { ...logbookMock[0], name: 'Renamed logbook' };
    service.logbookInfo = renamed;

    expect(service.currentLogbookInfo()).toBe(renamed);
    expect(viewsSpy.getLogbookViews).toHaveBeenCalledOnceWith(logbookMock[0]);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});

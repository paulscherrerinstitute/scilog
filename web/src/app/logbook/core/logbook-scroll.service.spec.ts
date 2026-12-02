import { fakeAsync, TestBed, tick } from '@angular/core/testing';

import { IDatasource } from 'ngx-ui-scroll';
import { LogbookScrollService } from './logbook-scroll.service';
import { LogbookItemDataService } from '@shared/remote-data.service';

describe('LogbookScrollService', () => {
  let service: LogbookScrollService;
  let logbookItemDataServiceSpy: any;

  logbookItemDataServiceSpy = jasmine.createSpyObj('LogbookItemDataService', [
    'getDataBuffer',
    'getCount',
  ]);

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        LogbookScrollService,
        { provide: LogbookItemDataService, useValue: logbookItemDataServiceSpy },
      ],
    });
    service = TestBed.inject(LogbookScrollService);
  });

  it('releases completed entry loading records', () => {
    for (let index = 0; index < 1000; index++) {
      service.setItemStatus(String(index), true);
      service.setItemStatus(String(index), false);
    }
    expect(service.itemsLoading()).toBeFalse();
    expect(service['itemsStatus'].size).toBe(0);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('runs one trailing alignment for resize events during an active alignment', fakeAsync(() => {
    const adapter = {
      relax: jasmine.createSpy('relax').and.resolveTo(undefined),
      check: jasmine.createSpy('check').and.resolveTo(undefined),
      fix: jasmine.createSpy('fix').and.resolveTo(undefined),
    };
    service.datasource = { adapter } as unknown as IDatasource;
    service.containerRef = { nativeElement: document.createElement('div') };

    void service.anchorSearchResult('entry-119');
    tick();
    adapter.fix.calls.reset();
    let finishAlignment!: () => void;
    adapter.fix.and.returnValues(
      new Promise<void>((resolve) => (finishAlignment = resolve)),
      Promise.resolve(),
    );

    service.onEntryResized();
    tick();
    service.onEntryResized();
    tick();
    service.onEntryResized();
    tick();
    expect(adapter.fix).toHaveBeenCalledTimes(1);

    finishAlignment();
    tick();
    expect(adapter.fix).toHaveBeenCalledTimes(2);
  }));
});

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
  it('keeps the selected entry positioned after resizes and recovers from an alignment error', fakeAsync(() => {
    const viewport = document.createElement('div');
    Object.defineProperty(viewport, 'scrollTop', { value: 0, writable: true });
    spyOn(viewport, 'getBoundingClientRect').and.returnValue({ top: 100 } as DOMRect);
    let entryTop = 160;
    const element = document.createElement('div');
    spyOn(element, 'getBoundingClientRect').and.callFake(
      () => ({ top: entryTop - viewport.scrollTop }) as DOMRect,
    );
    const adapter = {
      relax: jasmine.createSpy('relax').and.resolveTo(),
      check: jasmine.createSpy('check').and.resolveTo(),
      fix: jasmine.createSpy('fix').and.callFake(async ({ updater }) => {
        updater({ data: { id: 'selected' }, element });
      }),
    };
    service.datasource = { adapter } as unknown as IDatasource;
    service.containerRef = { nativeElement: viewport };
    void service.anchorSearchResult('selected');
    tick();
    expect(viewport.scrollTop).toBe(60);
    entryTop += 200;
    service.onEntryResized();
    tick();
    expect(viewport.scrollTop).toBe(260);
    spyOn(console, 'error');
    adapter.check.and.rejectWith(new Error('alignment interrupted'));
    service.onEntryResized();
    tick();
    adapter.check.and.resolveTo();
    entryTop += 100;
    service.onEntryResized();
    tick();
    expect(viewport.scrollTop).toBe(360);
    expect(console.error).toHaveBeenCalledTimes(1);
    service.clearSearchAnchor();
    entryTop += 100;
    service.onEntryResized();
    tick();
    expect(viewport.scrollTop).toBe(360);
  }));

  it('leaves the reader at the entry they read when one is added on top', async () => {
    const viewport = document.createElement('div');
    Object.defineProperty(viewport, 'scrollTop', { value: 500, writable: true });
    spyOn(viewport, 'getBoundingClientRect').and.returnValue({ top: 100 } as DOMRect);
    const places = { above: 400, read: 580, below: 800 };
    const items = Object.keys(places).map((id) => {
      const element = document.createElement('div');
      spyOn(element, 'getBoundingClientRect').and.callFake(() => {
        const top = 100 + places[id] - viewport.scrollTop;
        return { top, bottom: top + 90 } as DOMRect;
      });
      return { data: { id }, element };
    });
    const adapter = {
      relax: async () => {},
      fix: async ({ updater }) => items.forEach((item) => updater(item)),
      prepend: jasmine.createSpy('prepend').and.callFake(async () => {
        Object.keys(places).forEach((id) => (places[id] += 130));
        viewport.scrollTop -= 50;
      }),
    };
    service.datasource = { adapter } as unknown as IDatasource;
    service.containerRef = { nativeElement: viewport };

    await service.prependInPlace({ id: 'new' } as any);

    expect(adapter.prepend).toHaveBeenCalledTimes(1);
    expect(viewport.scrollTop).toBe(630);
  });
});

import { TestBed } from '@angular/core/testing';

import { IDatasource } from 'ngx-ui-scroll';
import { LogbookScrollService } from './logbook-scroll.service';
import { LogbookItemDataService } from '@shared/remote-data.service';

describe('LogbookScrollService', () => {
  beforeEach(() => {
    vi.useFakeTimers({ advanceTimeDelta: 1, shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  let service: LogbookScrollService;
  let logbookItemDataServiceSpy: any;

  logbookItemDataServiceSpy = {
    getDataBuffer: vi.fn().mockName('LogbookItemDataService.getDataBuffer'),
    getCount: vi.fn().mockName('LogbookItemDataService.getCount'),
  };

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
    expect(service.itemsLoading()).toBe(false);
    expect(service['itemsStatus'].size).toBe(0);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('runs one trailing alignment for resize events during an active alignment', async () => {
    const adapter = {
      relax: vi.fn().mockName('relax').mockResolvedValue(undefined),
      check: vi.fn().mockName('check').mockResolvedValue(undefined),
      fix: vi.fn().mockName('fix').mockResolvedValue(undefined),
    };
    service.datasource = { adapter } as unknown as IDatasource;
    service.containerRef = { nativeElement: document.createElement('div') };

    void service.anchorSearchResult('entry-119');
    await vi.advanceTimersByTimeAsync(0);
    adapter.fix.mockClear();
    let finishAlignment!: () => void;
    adapter.fix
      .mockReturnValueOnce(new Promise<void>((resolve) => (finishAlignment = resolve)))
      .mockReturnValueOnce(Promise.resolve());

    service.onEntryResized();
    await vi.advanceTimersByTimeAsync(0);
    service.onEntryResized();
    await vi.advanceTimersByTimeAsync(0);
    service.onEntryResized();
    await vi.advanceTimersByTimeAsync(0);
    expect(adapter.fix).toHaveBeenCalledTimes(1);

    finishAlignment();
    await vi.advanceTimersByTimeAsync(0);
    expect(adapter.fix).toHaveBeenCalledTimes(2);
  });
  it('keeps the selected entry positioned after resizes and recovers from an alignment error', async () => {
    const viewport = document.createElement('div');
    Object.defineProperty(viewport, 'scrollTop', { value: 0, writable: true });
    vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue({ top: 100 } as DOMRect);
    let entryTop = 160;
    const element = document.createElement('div');
    vi.spyOn(element, 'getBoundingClientRect').mockImplementation(
      () => ({ top: entryTop - viewport.scrollTop }) as DOMRect,
    );
    const adapter = {
      relax: vi.fn().mockName('relax').mockResolvedValue(undefined),
      check: vi.fn().mockName('check').mockResolvedValue(undefined),
      fix: vi
        .fn()
        .mockName('fix')
        .mockImplementation(async ({ updater }) => {
          updater({ data: { id: 'selected' }, element });
        }),
    };
    service.datasource = { adapter } as unknown as IDatasource;
    service.containerRef = { nativeElement: viewport };
    void service.anchorSearchResult('selected');
    await vi.advanceTimersByTimeAsync(0);
    expect(viewport.scrollTop).toBe(60);
    entryTop += 200;
    service.onEntryResized();
    await vi.advanceTimersByTimeAsync(0);
    expect(viewport.scrollTop).toBe(260);
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    adapter.check.mockRejectedValue(new Error('alignment interrupted'));
    service.onEntryResized();
    await vi.advanceTimersByTimeAsync(0);
    adapter.check.mockResolvedValue(undefined);
    entryTop += 100;
    service.onEntryResized();
    await vi.advanceTimersByTimeAsync(0);
    expect(viewport.scrollTop).toBe(360);
    expect(console.error).toHaveBeenCalledTimes(1);
    service.clearSearchAnchor();
    entryTop += 100;
    service.onEntryResized();
    await vi.advanceTimersByTimeAsync(0);
    expect(viewport.scrollTop).toBe(360);
  });
});

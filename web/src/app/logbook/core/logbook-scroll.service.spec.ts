import { TestBed } from '@angular/core/testing';

import { IDatasource } from 'ngx-ui-scroll';
import { LogbookScrollService } from './logbook-scroll.service';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { WidgetItemConfig } from '@model/config';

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
    logbookItemDataServiceSpy = { getDataBuffer: vi.fn(), getCount: vi.fn() };
    TestBed.configureTestingModule({
      teardown: { destroyAfterEach: true },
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
  describe('initialization', () => {
    const firstConfig = {
      filter: { tags: ['first'] },
      view: { order: ['defaultOrder ASC'] },
    } as WidgetItemConfig;
    const nextConfig = {
      filter: { tags: ['next'] },
      view: { order: ['defaultOrder ASC'] },
    } as WidgetItemConfig;
    let reset: ReturnType<typeof vi.fn>;
    let reload: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      reset = vi.fn().mockName('reset');
      reload = vi.fn().mockName('reload').mockResolvedValue(undefined);
      service.datasource = { adapter: { reset, reload } } as unknown as IDatasource;
      service.startIndex = 123;
    });

    it('does not request a count or reload again after a superseded initial reload', async () => {
      let finishReload!: () => void;
      reload
        .mockReturnValueOnce(new Promise<void>((resolve) => (finishReload = resolve)))
        .mockReturnValueOnce(Promise.resolve())
        .mockReturnValueOnce(Promise.resolve());
      let current: WidgetItemConfig = firstConfig;
      const older = service.initialize(firstConfig, () => current === firstConfig);
      current = nextConfig;
      logbookItemDataServiceSpy.getCount.mockResolvedValue({ count: 20 });
      await service.initialize(nextConfig, () => current === nextConfig);
      finishReload();
      await older;
      expect(logbookItemDataServiceSpy.getCount).toHaveBeenCalledExactlyOnceWith(nextConfig);
      expect(reset).toHaveBeenCalledTimes(3);
      expect(reload).toHaveBeenCalledTimes(3);
      expect(service.startIndex).toBe(19);
      expect(service.config).toBe(nextConfig);
    });

    it('keeps the current position when a superseded count completes last', async () => {
      let finishCount!: (value: { count: number }) => void;
      logbookItemDataServiceSpy.getCount
        .mockReturnValueOnce(new Promise((resolve) => (finishCount = resolve)))
        .mockReturnValueOnce(Promise.resolve({ count: 20 }));
      let current: WidgetItemConfig = firstConfig;
      const older = service.initialize(firstConfig, () => current === firstConfig);
      await Promise.resolve();
      expect(logbookItemDataServiceSpy.getCount).toHaveBeenCalledExactlyOnceWith(firstConfig);
      current = nextConfig;
      await service.initialize(nextConfig, () => current === nextConfig);
      finishCount({ count: 10 });
      await older;
      expect(service.startIndex).toBe(19);
      expect(service.config).toBe(nextConfig);
      expect(reset).toHaveBeenCalledTimes(3);
      expect(reload).toHaveBeenCalledTimes(3);
    });

    it('stops before requesting a count when the owning view is destroyed during reload', async () => {
      let finishReload!: () => void;
      reload.mockReturnValue(new Promise<void>((resolve) => (finishReload = resolve)));
      let active = true;
      const initializing = service.initialize(firstConfig, () => active);
      active = false;
      service.ngOnDestroy();
      finishReload();
      await initializing;
      expect(logbookItemDataServiceSpy.getCount).not.toHaveBeenCalled();
      expect(reset).toHaveBeenCalledTimes(1);
      expect(reload).toHaveBeenCalledTimes(1);
      expect(service.startIndex).toBe(123);
    });

    it('does not publish a position when the owning view is destroyed during its count', async () => {
      let finishCount!: (value: { count: number }) => void;
      logbookItemDataServiceSpy.getCount.mockReturnValue(
        new Promise((resolve) => (finishCount = resolve)),
      );
      let active = true;
      const initializing = service.initialize(firstConfig, () => active);
      await Promise.resolve();
      active = false;
      service.ngOnDestroy();
      finishCount({ count: 40 });
      await initializing;
      expect(service.startIndex).toBe(123);
      expect(reset).toHaveBeenCalledTimes(1);
      expect(reload).toHaveBeenCalledTimes(1);
    });
  });
});

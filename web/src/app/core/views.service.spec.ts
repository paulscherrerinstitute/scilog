import { TestBed } from '@angular/core/testing';

import { ViewsService } from './views.service';
import { ViewDataService } from '@shared/remote-data.service';
import { UserPreferencesService } from './user-preferences.service';

describe('ViewsService', () => {
  let service: ViewsService;
  let viewDataServiceSpy: any;
  let userPreferencesServiceSpy: any;

  viewDataServiceSpy = {
    getViews: vi.fn().mockName('ViewDataService.getViews'),
    patchView: vi.fn().mockName('ViewDataService.patchView'),
    postView: vi.fn().mockName('ViewDataService.postView'),
  };
  userPreferencesServiceSpy = {
    userInfo: { username: 'test_username' },
  };

  beforeEach(() => {
    viewDataServiceSpy.getViews.mockReset();
    TestBed.configureTestingModule({
      providers: [
        { provide: ViewDataService, useValue: viewDataServiceSpy },
        { provide: UserPreferencesService, useValue: userPreferencesServiceSpy },
      ],
    });
    service = TestBed.inject(ViewsService);
  });

  it('allows a book-scoped search when the view request fails', async () => {
    const configs = vi.fn();
    const subscription = service.currentWidgetConfigs.subscribe(configs);
    viewDataServiceSpy.getViews.mockRejectedValueOnce(new Error('offline'));
    await expect(service.getLogbookViews({ id: 'a' })).rejects.toThrow('offline');
    expect(configs).toHaveBeenLastCalledWith([]);
    expect(service.view).toBeNull();
    subscription.unsubscribe();
  });

  it('drops a late view pair after leaving the logbook', async () => {
    viewDataServiceSpy.getViews.mockResolvedValue([{ id: 'late' }]);
    const pending = service.getLogbookViews({ id: 'a', location: 'root' });
    await service.getLogbookViews(null);
    await pending;
    expect(viewDataServiceSpy.getViews.mock.calls).toEqual([['a'], ['root']]);
    expect(service.views).toEqual([]);
    expect(service.view).toBeNull();
    expect(service.widgetConfigs).toEqual([]);
  });

  it('selects the local view and includes the shared views', async () => {
    const configuration = { widgetConfig: [], isTemplate: false };
    const local = { id: 'local', name: 'Local', configuration };
    const shared = { id: 'shared', name: 'Shared', configuration };
    viewDataServiceSpy.getViews.mockResolvedValueOnce([local]).mockResolvedValueOnce([shared]);
    await service.getLogbookViews({ id: 'a', location: 'root' });
    expect(viewDataServiceSpy.getViews.mock.calls).toEqual([['a'], ['root']]);
    expect(service.views).toEqual([local, shared]);
    expect(service.view).toBe(local);
  });

  it('ignores a personal view created after switching logbooks', async () => {
    viewDataServiceSpy.getViews.mockResolvedValue([]);
    await service.getLogbookViews({ id: 'a' });
    let finish!: (view: { id: string }) => void;
    viewDataServiceSpy.postView.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    service.updateAllWidgets([]);
    expect(viewDataServiceSpy.postView).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ parentId: 'a' }),
    );
    await service.getLogbookViews({ id: 'b' });
    finish({ id: 'late' });
    await Promise.resolve();
    expect(service.views[0].parentId).toBe('b');
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});

import { TestBed } from '@angular/core/testing';

import { ViewsService } from './views.service';
import { ViewDataService } from '@shared/remote-data.service';
import { UserPreferencesService } from './user-preferences.service';

describe('ViewsService', () => {
  let service: ViewsService;
  let viewDataServiceSpy: any;
  let userPreferencesServiceSpy: any;

  viewDataServiceSpy = jasmine.createSpyObj('ViewDataService', [
    'getViews',
    'patchView',
    'postView',
  ]);
  userPreferencesServiceSpy = jasmine.createSpyObj('UserPreferencesService', ['userInfo']);
  userPreferencesServiceSpy.userInfo.and.returnValue({ username: 'test_username' });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: ViewDataService, useValue: viewDataServiceSpy },
        { provide: UserPreferencesService, useValue: userPreferencesServiceSpy },
      ],
    });
    service = TestBed.inject(ViewsService);
  });

  it('publishes a widget edit without mutating the previous configuration', async () => {
    const widget = {
      widgetId: 'one',
      x: 0,
      y: 0,
      cols: 1,
      rows: 1,
      config: { general: {}, filter: {}, view: {} },
    };
    const sibling = { ...widget, widgetId: 'two' };
    viewDataServiceSpy.getViews.and.returnValues(
      Promise.resolve([
        {
          id: 'view',
          name: 'admin_personal',
          ownerGroup: 'admin',
          configuration: { widgetConfig: [widget, sibling] },
        },
      ]),
      Promise.resolve([]),
    );
    viewDataServiceSpy.patchView.and.resolveTo(undefined);
    await service.getLogbookViews({ id: 'book' });
    const previous = service.widgets();
    const config = { ...widget.config, filter: { targetId: 'entry' } };

    service.updateWidgetConfig(config, 0);

    expect(service.widgets()).not.toBe(previous);
    expect(previous[0].config).toBe(widget.config);
    expect(service.widgets()[0]).toEqual({ ...widget, config });
    expect(service.widgets()[1]).toBe(sibling);
  });

  it('does not publish views from a logbook cleared during loading', async () => {
    let resolveViews: (views: any[]) => void;
    viewDataServiceSpy.getViews.and.returnValue(
      new Promise<any[]>((resolve) => (resolveViews = resolve)),
    );
    const pending = service.getLogbookViews({ id: 'old' });
    await service.getLogbookViews(null);
    resolveViews([]);
    await pending;
    expect(service.widgets()).toBeNull();
    expect(service.views).toEqual([]);
    expect(service.view).toBeNull();
  });

  it('keeps widget identifiers unique and stable through layout edits', async () => {
    const widgets = [0, 1].map((x) => ({
      x,
      y: 0,
      rows: 1,
      cols: 1,
      config: { general: {}, filter: {}, view: {} },
    }));
    viewDataServiceSpy.getViews.and.returnValues(
      Promise.resolve([
        {
          id: 'view',
          name: 'admin_personal',
          ownerGroup: 'admin',
          configuration: { widgetConfig: widgets },
        },
      ]),
      Promise.resolve([]),
    );
    viewDataServiceSpy.patchView.and.resolveTo(undefined);
    await service.getLogbookViews({ id: 'book' });
    const ids = service.widgets().map((widget) => widget.widgetId);
    expect(new Set(ids).size).toBe(2);
    expect(ids.every(Boolean)).toBeTrue();
    service.updateAllWidgets(service.widgets().map((widget) => ({ ...widget, y: 1 })));
    expect(service.widgets().map((widget) => widget.widgetId)).toEqual(ids);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});

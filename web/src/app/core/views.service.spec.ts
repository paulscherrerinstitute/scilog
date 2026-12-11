import { TestBed } from '@angular/core/testing';

import { ViewsService } from './views.service';
import { ViewDataService } from '@shared/remote-data.service';
import { UserPreferencesService } from './user-preferences.service';
import { viewConfig } from '@model/views';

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
    userInfo: vi.fn().mockName('UserPreferencesService.userInfo'),
  };
  userPreferencesServiceSpy.userInfo.mockReturnValue({ username: 'test_username' });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: ViewDataService, useValue: viewDataServiceSpy },
        { provide: UserPreferencesService, useValue: userPreferencesServiceSpy },
      ],
    });
    service = TestBed.inject(ViewsService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('keeping saved views in step', () => {
    const tile = (cols: number) => ({
      cols,
      rows: 1,
      x: 0,
      y: 0,
      config: { general: {}, filter: {}, view: {} },
    });
    const layout = (cols = 1): viewConfig => ({ widgetConfig: [tile(cols)], isTemplate: false });

    beforeEach(() => {
      service.views = [
        { id: 'open', name: 'Open', configuration: layout() },
        { id: 'a', name: 'Shift', accessGroups: [], configuration: layout() },
      ];
      service.setView(0);
    });

    it('takes the saved name, sharing and layout of a view', () => {
      const saved = layout(2);
      service.updateSavedView('a', {
        name: 'Night shift',
        accessGroups: ['p1'],
        configuration: saved,
      });
      expect(service.views[1]).toMatchObject({ name: 'Night shift', accessGroups: ['p1'] });
      expect(service.views[1].configuration).toEqual(saved);
      expect(service.views[1].configuration).not.toBe(saved);
    });

    it('leaves the layout of the open view to the dashboard', () => {
      const open = service.view.configuration;
      service.updateSavedView('open', { name: 'Renamed', configuration: layout() });
      expect(service.view.name).toBe('Renamed');
      expect(service.view.configuration).toBe(open);
    });

    it('adds a new view once', () => {
      service.addSavedView({ id: 'new', name: 'Test A', configuration: layout() });
      service.addSavedView({ id: 'new', name: 'Test A', configuration: layout() });
      expect(service.views.map((view) => view.id)).toEqual(['open', 'a', 'new']);
    });
  });
});

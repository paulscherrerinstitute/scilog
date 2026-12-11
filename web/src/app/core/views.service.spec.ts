import { TestBed } from '@angular/core/testing';

import { ViewsService } from './views.service';
import { ViewDataService } from '@shared/remote-data.service';
import { UserPreferencesService } from './user-preferences.service';
import { viewConfig } from '@model/views';
import { SnackbarService } from './snackbar.service';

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

  describe('saving the layout', () => {
    beforeEach(() => {
      viewDataServiceSpy.patchView.mockReset();
      service.views = [
        {
          id: 'p',
          name: 'me_personal',
          ownerGroup: 'me',
          configuration: { widgetConfig: [], isTemplate: false },
        },
      ];
      service.setView(0);
    });

    it('counts as unsaved until the server has it', async () => {
      let stored: () => void;
      viewDataServiceSpy.patchView.mockReturnValueOnce(new Promise<void>((r) => (stored = r)));
      service.updateAllWidgets([]);
      expect(service.layoutUnsaved).toBe(true);
      stored();
      await vi.waitFor(() => expect(service.layoutUnsaved).toBe(false));
    });

    it('saves one layout after the other, so a later failure stays', async () => {
      vi.spyOn(console, 'error').mockReturnValue(undefined);
      const warning = vi
        .spyOn(TestBed.inject(SnackbarService), 'showSnackbarMessage')
        .mockReturnValue(undefined);
      let first: () => void;
      viewDataServiceSpy.patchView
        .mockReturnValueOnce(new Promise<void>((r) => (first = r)))
        .mockRejectedValueOnce(new Error('offline'));
      service.updateAllWidgets([]);
      service.updateAllWidgets([]);
      await vi.waitFor(() => expect(viewDataServiceSpy.patchView).toHaveBeenCalledTimes(1));
      await new Promise((r) => setTimeout(r));
      expect(viewDataServiceSpy.patchView).toHaveBeenCalledTimes(1);

      first();
      await vi.waitFor(() => expect(warning).toHaveBeenCalledTimes(1));
      expect(viewDataServiceSpy.patchView).toHaveBeenCalledTimes(2);
      expect(service.layoutUnsaved).toBe(true);
    });

    it('forgets the layout saves of a logbook that was left', async () => {
      vi.spyOn(console, 'error').mockReturnValue(undefined);
      vi.spyOn(TestBed.inject(SnackbarService), 'showSnackbarMessage').mockReturnValue(undefined);
      viewDataServiceSpy.patchView.mockRejectedValueOnce(new Error('offline'));
      service.updateAllWidgets([]);
      await vi.waitFor(() => expect(service['layoutSaves']).toBe(0));
      expect(service.layoutUnsaved).toBe(true);
      await service.getLogbookViews(null);
      expect(service.layoutUnsaved).toBe(false);

      service.views = [
        {
          id: 'p',
          name: 'me_personal',
          ownerGroup: 'me',
          configuration: { widgetConfig: [], isTemplate: false },
        },
      ];
      service.setView(0);
      let stored: () => void;
      viewDataServiceSpy.patchView.mockReturnValueOnce(new Promise<void>((r) => (stored = r)));
      service.updateAllWidgets([]);
      await vi.waitFor(() => expect(stored).toBeDefined());
      await service.getLogbookViews(null);
      stored();
      await new Promise((r) => setTimeout(r));
      expect(service.layoutUnsaved).toBe(false);
    });

    it('stays unsaved after a failed save until a later one works', async () => {
      vi.spyOn(console, 'error').mockReturnValue(undefined);
      const warning = vi
        .spyOn(TestBed.inject(SnackbarService), 'showSnackbarMessage')
        .mockReturnValue(undefined);
      viewDataServiceSpy.patchView.mockRejectedValueOnce(new Error('offline'));
      service.updateAllWidgets([]);
      await vi.waitFor(() => expect(warning).toHaveBeenCalledTimes(1));
      expect(service.layoutUnsaved).toBe(true);

      viewDataServiceSpy.patchView.mockResolvedValueOnce({});
      service.updateAllWidgets([]);
      await vi.waitFor(() => expect(service.layoutUnsaved).toBe(false));
    });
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

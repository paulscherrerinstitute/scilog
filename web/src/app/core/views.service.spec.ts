import { TestBed } from '@angular/core/testing';

import { ViewsService } from './views.service';
import { ViewDataService } from '@shared/remote-data.service';
import { UserPreferencesService } from './user-preferences.service';
import { Logbooks } from '@model/logbooks';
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

    beforeEach(async () => {
      viewDataServiceSpy.getViews.mockResolvedValueOnce([
        { id: 'open', name: 'Open', configuration: layout() },
        { id: 'a', name: 'Shift', accessGroups: [], configuration: layout() },
      ]);
      viewDataServiceSpy.getViews.mockResolvedValueOnce([]);
      await service.getLogbookViews({ id: 'book', location: 'beamline' } as Logbooks);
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
      const saved = { id: 'new', name: 'Test A', parentId: 'book', configuration: layout() };
      service.addSavedView(saved);
      service.addSavedView(saved);
      expect(service.views.map((view) => view.id)).toEqual(['open', 'a', 'new']);
    });

    it('adds a new view only where it belongs, also when it is saved late', () => {
      service.addSavedView({ id: 'x', name: 'X', parentId: 'other', configuration: layout() });
      service.addSavedView({ id: 'y', name: 'Y', parentId: 'beamline', configuration: layout() });
      expect(service.views.map((view) => view.id)).toEqual(['open', 'a', 'y']);
    });
  });

  describe('opening one logbook after the other', () => {
    const book = (id: string) => ({ id, location: 'beamline' }) as Logbooks;
    const view = (id: string) => ({
      id,
      name: id,
      configuration: { widgetConfig: [], isTemplate: false },
    });
    const shown = () => service.views.map(({ id }) => id);
    let answers: Record<string, (views: unknown[]) => void>;

    beforeEach(() => {
      answers = {};
      viewDataServiceSpy.getViews.mockImplementation((id: string) =>
        id === 'beamline'
          ? Promise.resolve([view('shared')])
          : new Promise((resolve) => (answers[id] = resolve)),
      );
    });

    it('drops the views of a logbook that was left before they came', async () => {
      const first = service.getLogbookViews(book('A'));
      const late = answers['A'];
      await service.getLogbookViews(null);
      const second = service.getLogbookViews(book('B'));
      answers['B']([view('b')]);
      await second;
      late([view('a')]);
      await first;
      expect(shown()).toEqual(['b', 'shared']);
      expect(service.view.id).toBe('b');
    });

    it('lists the views once when a logbook is opened again', async () => {
      const first = service.getLogbookViews(book('A'));
      const late = answers['A'];
      const between = service.getLogbookViews(book('B'));
      const again = service.getLogbookViews(book('A'));
      answers['A']([view('a')]);
      await again;
      late([view('a')]);
      answers['B']([view('b')]);
      await Promise.all([first, between]);
      expect(shown()).toEqual(['a', 'shared']);
    });
  });
});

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

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('a view that a link asks for', () => {
    const view = (id: string) => ({ id, name: id, configuration: { widgetConfig: [] } });

    beforeEach(() => {
      viewDataServiceSpy.getViews.and.callFake(async (parent: string) =>
        parent === 'book' ? [view('first'), view('second')] : [view('shared')],
      );
    });

    const load = () => service.getLogbookViews({ id: 'book', location: 'beamline' } as any);

    it('is shown instead of the first one', async () => {
      service.openView('shared');
      await load();
      expect(service.view.id).toBe('shared');
    });

    it('is shown when the views are there already', async () => {
      await load();
      expect(service.view.id).toBe('first');
      service.openView('second');
      expect(service.view.id).toBe('second');
    });

    it('gives way to the first one when the reader does not have it', async () => {
      service.openView('of somebody else');
      await load();
      expect(service.view.id).toBe('first');
    });

    it('is asked for once', async () => {
      service.openView('second');
      await load();
      await service.getLogbookViews(null);
      await load();
      expect(service.view.id).toBe('first');
    });
  });
});

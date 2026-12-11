import type { MockInstance } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { ViewsService } from './views.service';
import { ViewDataService } from '@shared/remote-data.service';
import { UserPreferencesService } from './user-preferences.service';
import { Logbooks } from '@model/logbooks';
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
  userPreferencesServiceSpy = { userInfo: { username: 'me' } };

  const book = (id: string) => ({ id, location: 'beamline' }) as Logbooks;
  const tile = (cols: number) => ({
    cols,
    rows: 1,
    x: 0,
    y: 0,
    config: { general: {}, filter: {}, view: {} },
  });
  const layout = (cols = 1): viewConfig => ({ widgetConfig: [tile(cols)], isTemplate: false });

  beforeEach(() => {
    Object.values<any>(viewDataServiceSpy).forEach((method) => method.mockReset());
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
    const personal = (id: string, cols = 1) => ({
      id,
      name: 'me_personal',
      ownerGroup: 'me',
      configuration: layout(cols),
    });
    const shared = (cols = 9) => ({
      id: 'shared',
      name: 'Shared',
      ownerGroup: 'beamline',
      configuration: layout(cols),
    });
    const held = () => {
      let finish: (saved?: unknown) => void;
      let fail: (error: Error) => void;
      const answer = new Promise<unknown>((resolve, reject) => {
        finish = resolve;
        fail = reject;
      });
      return { answer, finish, fail };
    };
    const patched = () =>
      viewDataServiceSpy.patchView.mock.calls.map(([payload, id]) => [
        id,
        payload.configuration.widgetConfig[0].cols,
      ]);
    const created = () =>
      viewDataServiceSpy.postView.mock.calls.map(([payload]) => [
        payload.parentId,
        payload.configuration.widgetConfig[0].cols,
      ]);
    const shown = () => service.views.map(({ id }) => id);
    const settled = () => new Promise((resolve) => setTimeout(resolve));

    let stored: Record<string, unknown[]>;
    let warning: MockInstance;

    beforeEach(async () => {
      vi.spyOn(console, 'error').mockReturnValue(undefined);
      warning = vi
        .spyOn(TestBed.inject(SnackbarService), 'showSnackbarMessage')
        .mockReturnValue(undefined);
      stored = { A: [personal('a')], B: [personal('b')] };
      viewDataServiceSpy.getViews.mockImplementation(async (id: string) =>
        structuredClone(stored[id] ?? []),
      );
      await service.getLogbookViews(book('A'));
    });

    it('counts as unsaved until the server has it', async () => {
      const save = held();
      viewDataServiceSpy.patchView.mockReturnValueOnce(save.answer);
      service.updateAllWidgets([tile(2)]);
      expect(service.layoutUnsaved).toBe(true);
      await settled();
      expect(patched()).toEqual([['a', 2]]);
      expect(service.layoutUnsaved).toBe(true);
      save.finish();
      await settled();
      expect(service.layoutUnsaved).toBe(false);
    });

    it('sends each layout as it was when it was changed, whatever view is open by then', async () => {
      stored['A'].push(shared());
      await service.getLogbookViews(book('A'));
      const first = held();
      viewDataServiceSpy.patchView.mockReturnValueOnce(first.answer);
      service.updateAllWidgets([tile(2)]);
      service.updateAllWidgets([tile(3)]);
      await settled();
      service.setView(1);
      first.finish();
      await settled();
      expect(patched()).toEqual([
        ['a', 2],
        ['a', 3],
      ]);
    });

    it('sends a widget as it was when its preferences were saved', async () => {
      const first = held();
      viewDataServiceSpy.patchView.mockReturnValueOnce(first.answer);
      const titled = (title: string) => ({ general: { title }, filter: {}, view: {} });
      service.updateWidgetConfig(titled('Shift'), 0);
      service.updateWidgetConfig(titled('Night shift'), 0);
      service.widgetConfigs[0].config.general.title = 'Not saved';
      first.finish();
      await settled();
      const titles = viewDataServiceSpy.patchView.mock.calls.map(
        ([payload]) => payload.configuration.widgetConfig[0].config.general.title,
      );
      expect(titles).toEqual(['Shift', 'Night shift']);
    });

    it('saves one layout after the other, so a later failure stays', async () => {
      const first = held();
      viewDataServiceSpy.patchView
        .mockReturnValueOnce(first.answer)
        .mockRejectedValueOnce(new Error('offline'));
      service.updateAllWidgets([tile(2)]);
      service.updateAllWidgets([tile(3)]);
      await settled();
      expect(patched()).toEqual([['a', 2]]);

      first.finish();
      await settled();
      expect(patched()).toEqual([
        ['a', 2],
        ['a', 3],
      ]);
      expect(warning).toHaveBeenCalledTimes(1);
      expect(service.layoutUnsaved).toBe(true);
    });

    it('stays unsaved after a failed save until a later one works', async () => {
      viewDataServiceSpy.patchView.mockRejectedValueOnce(new Error('offline'));
      service.updateAllWidgets([tile(2)]);
      await settled();
      expect(warning).toHaveBeenCalledTimes(1);
      expect(service.layoutUnsaved).toBe(true);

      service.updateAllWidgets([tile(3)]);
      await settled();
      expect(service.layoutUnsaved).toBe(false);
    });

    it('shows the new layout to everybody who follows the open view', () => {
      const seen = vi.fn();
      service.currentWidgetConfigs.subscribe(seen);
      const changed = [tile(2), tile(3)];
      service.updateAllWidgets(changed);
      expect(seen).toHaveBeenLastCalledWith(changed);
      expect(service.widgetConfigs).toBe(changed);
      expect(service.view.configuration.widgetConfig).toBe(changed);
    });

    describe('when the logbook is left', () => {
      it('still sends what was waiting, to the logbook it was made in', async () => {
        const first = held();
        viewDataServiceSpy.patchView.mockReturnValueOnce(first.answer);
        service.updateAllWidgets([tile(2)]);
        service.updateAllWidgets([tile(3)]);
        await settled();
        await service.getLogbookViews(null);
        expect(service.layoutUnsaved).toBe(false);
        await service.getLogbookViews(book('B'));
        first.finish();
        await settled();
        expect(patched()).toEqual([
          ['a', 2],
          ['a', 3],
        ]);
      });

      it('does not let the next logbook wait, or answer for a save that fails', async () => {
        const first = held();
        viewDataServiceSpy.patchView.mockReturnValueOnce(first.answer);
        service.updateAllWidgets([tile(2)]);
        await settled();
        await service.getLogbookViews(book('B'));
        service.updateAllWidgets([tile(4)]);
        await settled();
        expect(patched()).toEqual([
          ['a', 2],
          ['b', 4],
        ]);
        expect(service.layoutUnsaved).toBe(false);

        first.fail(new Error('offline'));
        await settled();
        expect(service.layoutUnsaved).toBe(false);
        expect(warning).not.toHaveBeenCalled();
      });

      it('reads its views only after its own saves when it is opened again', async () => {
        const save = held();
        viewDataServiceSpy.patchView.mockReturnValueOnce(save.answer);
        service.updateAllWidgets([tile(2)]);
        await settled();
        await service.getLogbookViews(book('B'));
        const again = service.getLogbookViews(book('A'));
        await settled();
        expect(shown()).toEqual(['b']);

        stored['A'] = [personal('a', 2)];
        save.finish();
        await again;
        expect(shown()).toEqual(['a']);
        expect(service.widgetConfigs[0].cols).toBe(2);
      });

      it('opens it again also when that save fails', async () => {
        const save = held();
        viewDataServiceSpy.patchView.mockReturnValueOnce(save.answer);
        service.updateAllWidgets([tile(2)]);
        await settled();
        await service.getLogbookViews(null);
        const again = service.getLogbookViews(book('A'));
        save.fail(new Error('offline'));
        await again;
        expect(shown()).toEqual(['a']);
        expect(service.layoutUnsaved).toBe(false);
      });
    });

    describe('without a personal view', () => {
      const saved = () => personal('new');

      it('creates it once, and the open view becomes it', async () => {
        stored['A'] = [];
        await service.getLogbookViews(book('A'));
        const open = service.view;
        const creation = held();
        viewDataServiceSpy.postView.mockReturnValueOnce(creation.answer);
        service.updateAllWidgets([tile(2)]);
        service.updateAllWidgets([tile(3)]);
        await settled();
        creation.finish(saved());
        await settled();
        expect(created()).toEqual([['A', 2]]);
        expect(patched()).toEqual([['new', 3]]);
        expect(shown()).toEqual(['new']);
        expect(service.view).toBe(open);
        expect(service.view.configuration).toEqual(layout(3));
      });

      it('creates it next to a shared view', async () => {
        stored['A'] = [];
        stored['beamline'] = [shared()];
        await service.getLogbookViews(book('A'));
        viewDataServiceSpy.postView.mockResolvedValueOnce(saved());
        service.updateAllWidgets([tile(2)]);
        await settled();
        service.updateAllWidgets([tile(3)]);
        await settled();
        expect(created()).toEqual([['A', 2]]);
        expect(patched()).toEqual([['new', 3]]);
        expect(shown()).toEqual(['shared', 'new']);
      });

      it('leaves the one of another person alone', async () => {
        stored['A'] = [{ ...personal('theirs'), name: 'you_personal', ownerGroup: 'you' }];
        await service.getLogbookViews(book('A'));
        viewDataServiceSpy.postView.mockResolvedValueOnce(saved());
        service.updateAllWidgets([tile(2)]);
        await settled();
        expect(created()).toEqual([['A', 2]]);
        expect(patched()).toEqual([]);
      });

      it('creates it in the logbook it was made in, also at a second try from another one', async () => {
        stored['A'] = [];
        await service.getLogbookViews(book('A'));
        const creation = held();
        viewDataServiceSpy.postView.mockReturnValueOnce(creation.answer);
        viewDataServiceSpy.postView.mockResolvedValueOnce(saved());
        service.updateAllWidgets([tile(2)]);
        service.updateAllWidgets([tile(3)]);
        await settled();
        await service.getLogbookViews(book('B'));
        creation.fail(new Error('offline'));
        await settled();
        expect(created()).toEqual([
          ['A', 2],
          ['A', 3],
        ]);
        expect(shown()).toEqual(['b']);
      });

      it.each([
        ['its own personal view', () => [personal('b')], ['b']],
        ['no view yet', () => [], [undefined]],
      ])('keeps it out of a logbook opened meanwhile, with %s', async (_, ofB, expected) => {
        stored['A'] = [];
        stored['B'] = ofB();
        await service.getLogbookViews(book('A'));
        const creation = held();
        viewDataServiceSpy.postView.mockReturnValueOnce(creation.answer);
        service.updateAllWidgets([tile(2)]);
        service.updateAllWidgets([tile(3)]);
        await settled();
        await service.getLogbookViews(book('B'));
        creation.finish(saved());
        await settled();
        expect(shown()).toEqual(expected);
        expect(service.view.id).toBe(expected[0]);
        expect(patched()).toEqual([['new', 3]]);
      });
    });
  });

  describe('changing the view', () => {
    beforeEach(async () => {
      viewDataServiceSpy.getViews.mockResolvedValueOnce([
        { id: 'one', name: 'One', configuration: layout() },
        { id: 'two', name: 'Two', configuration: layout(2) },
      ]);
      viewDataServiceSpy.getViews.mockResolvedValueOnce([]);
      await service.getLogbookViews(book('A'));
    });

    it('asks the open page first', () => {
      const allows = vi.fn().mockReturnValue(false);
      const page = service.guardViewChange(allows);
      service.openView(1);
      expect(allows).toHaveBeenCalledExactlyOnceWith(service.views[1]);
      expect(service.view.id).toBe('one');

      allows.mockReturnValue(true);
      service.openView(1);
      expect(service.view.id).toBe('two');

      page.unsubscribe();
      allows.mockClear();
      service.openView(0);
      expect(allows).not.toHaveBeenCalled();
      expect(service.view.id).toBe('one');
    });

    it('asks nothing for the view that is open already', () => {
      const allows = vi.fn().mockReturnValue(false);
      service.guardViewChange(allows);
      service.openView(0);
      expect(allows).not.toHaveBeenCalled();
    });
  });

  describe('keeping saved views in step', () => {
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

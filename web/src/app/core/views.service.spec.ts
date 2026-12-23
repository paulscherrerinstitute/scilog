import { AuthSessionService } from './auth-services/auth-session.service';
import { Subject, from, of, throwError } from 'rxjs';
import { provideHttpClient } from '@angular/common/http';
import {
  provideHttpClientTesting,
  HttpTestingController,
  TestRequest,
} from '@angular/common/http/testing';
import { ServerSettingsService } from './config/server-settings.service';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Views } from '@model/views';
import { ViewDataService } from '@shared/remote-data.service';
import { deferred } from 'src/testing/deferred';
import { SnackbarService } from './snackbar.service';
import { UserPreferencesService } from './user-preferences.service';
import { ViewsService } from './views.service';

const widgets = (widgetId: number) => [
  {
    id: String(widgetId),
    config: { general: { title: 'Tasks' }, filter: {}, view: {} },
  },
];
const personal = (parentId: string, widgetId = 1): Views => ({
  id: 'personal-' + parentId,
  name: 'alice_personal',
  parentId,
  ownerGroup: 'alice',
  configuration: { isTemplate: false, widgetConfig: widgets(widgetId) },
});
const shared = { ...personal('beam'), id: 'shared', name: 'Shared', ownerGroup: 'staff' };
const book = (id: string) => ({ id, location: 'beam' });

describe('ViewsService', () => {
  let service: ViewsService;
  const showSnackbarMessage = vi.fn();
  const session = new Subject<void>();
  const api = { getViews$: vi.fn(), patchView: vi.fn(), postView: vi.fn() };
  function open(logbook: ReturnType<typeof book> | null) {
    service.setLogbook(logbook);
    TestBed.tick();
    return TestBed.inject(ApplicationRef).whenStable();
  }

  beforeEach(() => {
    api.getViews$
      .mockReset()
      .mockImplementation((id: string) => of(id === 'beam' ? [shared] : [personal(id)]));
    api.patchView.mockReset().mockResolvedValue(null);
    api.postView.mockReset();
    showSnackbarMessage.mockClear();
    TestBed.configureTestingModule({
      providers: [
        { provide: SnackbarService, useValue: { showSnackbarMessage } },
        { provide: AuthSessionService, useValue: { changes: session } },
        {
          provide: ViewDataService,
          useValue: api,
        },
        { provide: UserPreferencesService, useValue: { userInfo: { username: 'alice' } } },
      ],
    });
    service = TestBed.inject(ViewsService);
  });

  it('keeps the built-in Tasks panel separate from saved widgets across edits', async () => {
    const view = personal('A');
    view.configuration.dockviewLayout = {
      grid: {
        width: 900,
        height: 700,
        orientation: 'HORIZONTAL',
        root: { type: 'branch', size: 700, data: [] },
      },
      panels: { sidebar: { id: 'sidebar', title: 'Shift tasks', contentComponent: 'widget' } },
      edgeGroups: { left: { size: 320, visible: false, group: { activeView: 'sidebar' } } },
    } as Views['configuration']['dockviewLayout'];
    api.getViews$.mockReturnValue(of([view]));
    await open(book('A'));
    const [logbook, tasks] = service.dashboardPanels();
    expect(tasks.id).toBe('sidebar');
    expect(tasks.config.general).toEqual({ type: 'tasks', title: 'Shift tasks' });
    service.updateWidgetConfig({ ...logbook.config, general: { title: 'Edited' } }, logbook.id);
    expect(service.dashboardPanels()[1]).toBe(tasks);
    expect(service.view().configuration.widgetConfig).toEqual([logbook]);
    service.setView(0);
    expect(service.dashboardPanels()[1].id).toBe('sidebar');
  });

  it('offers Tasks even in a view with no widgets or layout', async () => {
    const view = personal('A');
    view.configuration.widgetConfig = [];
    api.getViews$.mockReturnValue(of([view]));
    await open(book('A'));
    expect(service.dashboardPanels().map((item) => item.config.general.type)).toEqual(['tasks']);
    expect(service.widgetConfigs()).toEqual([]);
  });

  it('repairs duplicate widget IDs and discards ambiguous panel placement', async () => {
    const view = personal('A');
    const original = view.configuration.widgetConfig[0];
    view.configuration.widgetConfig.push(structuredClone(original));
    view.configuration.dockviewLayout = { activeGroup: 'old' } as NonNullable<
      Views['configuration']['dockviewLayout']
    >;
    api.getViews$.mockReturnValue(of([view]));
    await open(book('A'));
    const [first, second] = service.widgetConfigs();
    expect(first.id).toBe(original.id);
    expect(second.id).toBeTruthy();
    expect(second.id).not.toBe(first.id);
    expect(service.view().configuration.dockviewLayout).toBeUndefined();
    expect(view.configuration.dockviewLayout.activeGroup).toBe('old');
  });

  it('scopes legacy read-only widgets without a primary source', async () => {
    const view = personal('A');
    const tile = view.configuration.widgetConfig[0];
    view.configuration.widgetConfig = [[], ['B', 'C']].map((additionalLogbooks) => ({
      ...tile,
      config: {
        general: { type: 'logbook', readonly: false },
        filter: { additionalLogbooks },
        view: {},
      },
    }));
    const original = structuredClone(view);
    api.getViews$.mockImplementation((id: string) => of(id === 'A' ? [view] : []));
    await open(book('A'));
    expect(service.widgetConfigs().map((widget) => widget.config.general.readonly)).toEqual([
      true,
      true,
    ]);
    expect(service.widgetConfigs().map((widget) => widget.config.filter)).toEqual([
      { targetId: 'A', additionalLogbooks: [] },
      { additionalLogbooks: ['B', 'C'] },
    ]);
    expect(view).toEqual(original);
  });

  it('clears a failed layout cached on departure even when Alice signs back in', async () => {
    const error = new Error('offline');
    api.patchView.mockRejectedValueOnce(error);
    await open(book('A'));
    service.updateAllWidgets(widgets(7));
    await vi.waitFor(() => expect(service.error()).toBe(error));
    await open(book('B'));
    session.next();
    await open(book('A'));
    expect(service.view().configuration.widgetConfig).toEqual(widgets(1));
    expect(service.error()).toBeNull();
    expect(service.dirty()).toBe(false);
    service.retryLayout();
    expect(api.patchView).toHaveBeenCalledTimes(1);
  });

  it('drops queued layouts and unfinished drafts on session change', async () => {
    const pending = deferred();
    api.patchView.mockReturnValueOnce(pending.promise);
    await open(book('A'));
    service.updateAllWidgets(widgets(2));
    service.updateAllWidgets(widgets(3));
    session.next();
    pending.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(service.view()).toBeNull();
    expect(api.patchView).toHaveBeenCalledTimes(1);
    await open(book('A'));
    expect(service.view().configuration.widgetConfig).toEqual(widgets(1));
  });
  it('saves only the latest waiting layout, independently of the selected view and mutable widgets', async () => {
    const first = deferred();
    api.patchView.mockReturnValueOnce(first.promise);
    await open(book('A'));
    service.updateAllWidgets(widgets(2));
    service.updateAllWidgets(widgets(3));
    const last = widgets(4);
    service.updateAllWidgets(last);
    last[0].id = '9';
    service.setView(1);
    expect(api.patchView).toHaveBeenCalledTimes(1);
    expect(service.saving()).toBe(true);
    first.resolve();
    await vi.waitFor(() => expect(service.dirty()).toBe(false));
    expect(
      api.patchView.mock.calls.map(([p, id]) => [id, Number(p.configuration.widgetConfig[0].id)]),
    ).toEqual([
      ['personal-A', 2],
      ['personal-A', 4],
    ]);
    expect(service.view().id).toBe('shared');
    service.setView(0);
    expect(service.view().configuration.widgetConfig).toEqual(widgets(4));
  });

  it('creates independent logbook widgets targeting the current book in a shared view', async () => {
    api.getViews$.mockImplementation((id: string) => of(id === 'beam' ? [shared] : []));
    await open(book('A'));
    expect(service.view().parentId).toBe('beam');
    const first = service.newWidget('logbook', 'One');
    const second = service.newWidget('logbook', 'Two');
    first.config.filter.tagConditions.push({ mode: 'any', tags: ['only-one'] });
    expect(second.id).not.toBe(first.id);
    expect(second.config.filter).toEqual({
      targetId: 'A',
      additionalLogbooks: [],
      tagConditions: [],
    });
  });

  it('creates a personal view only once and uses its ID for the next snapshot', async () => {
    api.getViews$.mockReturnValue(of([]));
    const created = deferred<Views>();
    api.postView.mockReturnValueOnce(created.promise);
    await open(book('A'));
    expect(service.view().configuration.widgetConfig[0].config.filter.targetId).toBe('A');
    service.updateAllWidgets(widgets(2));
    service.updateWidgetConfig(widgets(1)[0].config, '2');
    service.updateAllWidgets(widgets(4));
    expect(api.postView).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        parentId: 'A',
        ownerGroup: 'alice',
        name: 'alice_personal',
        configuration: { isTemplate: false, widgetConfig: widgets(2) },
      }),
    );
    created.resolve(personal('A', 2));
    await vi.waitFor(() => expect(service.saving()).toBe(false));
    expect(api.patchView).toHaveBeenCalledExactlyOnceWith(
      { configuration: { isTemplate: false, widgetConfig: widgets(4) } },
      'personal-A',
    );
    expect(service.view().id).toBe('personal-A');
    expect(service.views()).toHaveLength(1);
    expect(service.view().configuration.widgetConfig).toEqual(widgets(4));
  });

  it('publishes same-turn settings synchronously without replacing the mounted tile', async () => {
    await open(book('A'));
    const tile = service.widgetConfigs()[0];
    for (const title of ['One', 'Two']) {
      const config = { ...tile.config, general: { title } };
      const before = service.widgetConfigs();
      service.updateWidgetConfig(config, tile.id);
      expect(service.widgetConfigs()).not.toBe(before);
      expect(service.widgetConfigs()[0]).toBe(tile);
      expect(service.widgetConfigs()[0].config).toBe(config);
    }
    const edited = tile.config;
    edited.general.title = 'Three';
    service.updateWidgetConfig(edited, tile.id);
    expect(tile.config).not.toBe(edited);
    expect(tile.config.general.title).toBe('Three');
    await vi.waitFor(() => expect(service.saving()).toBe(false));
  });

  it('never overwrites a shared layout with personal widget settings', async () => {
    api.getViews$.mockReturnValueOnce(of([])).mockReturnValueOnce(of([shared]));
    api.postView.mockResolvedValue(personal('A'));
    await open(book('A'));
    const changed = { ...widgets(1)[0].config, general: { title: 'Changed' } };
    const shown = service.widgetConfigs();
    service.updateWidgetConfig(changed, shown[0].id);
    expect(service.widgetConfigs()).not.toBe(shown);
    expect(service.widgetConfigs()[0].config).toBe(changed);
    await vi.waitFor(() => expect(service.saving()).toBe(false));
    expect(api.patchView).not.toHaveBeenCalled();
    expect(api.postView).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        parentId: 'A',
        ownerGroup: 'alice',
        name: 'alice_personal',
        configuration: { isTemplate: false, widgetConfig: [{ ...widgets(1)[0], config: changed }] },
      }),
    );
    expect(service.views().map((view) => view.id)).toEqual(['shared', 'personal-A']);
    expect(service.view().id).toBe('shared');
    service.setView(0);
    expect(service.view().configuration.widgetConfig[0].config.general.title).toBe('Tasks');
    service.setView(1);
    expect(service.view().configuration.widgetConfig[0].config.general.title).toBe('Changed');
  });

  it('lets B save while A is pending and waits for A before reading it again', async () => {
    const save = deferred();
    api.patchView.mockReturnValueOnce(save.promise);
    await open(book('A'));
    service.updateAllWidgets(widgets(2));
    service.updateAllWidgets(widgets(3));
    await open(null);
    await open(book('B'));
    expect(service.dirty()).toBe(false);
    service.updateAllWidgets(widgets(4));
    expect(api.patchView.mock.lastCall[1]).toBe('personal-B');
    api.getViews$.mockClear();
    const again = open(book('A'));
    await Promise.resolve();
    expect(api.getViews$).not.toHaveBeenCalled();
    save.resolve();
    await again;
    await vi.waitFor(() => expect(service.view()?.id).toBe('personal-A'));
    expect(api.patchView.mock.calls.map(([, id]) => id)).toEqual([
      'personal-A',
      'personal-B',
      'personal-A',
    ]);
    expect(api.patchView.mock.invocationCallOrder.at(-1)).toBeLessThan(
      api.getViews$.mock.invocationCallOrder[0],
    );
  });

  it('warns when the current layout fails to save and saves the next change normally', async () => {
    await open(book('A'));
    api.patchView.mockRejectedValueOnce(new Error('offline'));
    service.updateAllWidgets(widgets(2));
    await vi.waitFor(() => expect(service.error()).toBeTruthy());
    TestBed.tick();
    expect(showSnackbarMessage).toHaveBeenCalledExactlyOnceWith('Layout not saved.', 'warning');

    service.updateAllWidgets(widgets(3));
    await vi.waitFor(() => expect(service.dirty()).toBe(false));
    TestBed.tick();
    expect(api.patchView).toHaveBeenCalledTimes(2);
    expect(showSnackbarMessage).toHaveBeenCalledTimes(1);
  });

  it('keeps a failed layout for retry across navigation without affecting B', async () => {
    const error = new Error('offline');
    const save = deferred();
    api.patchView.mockReturnValueOnce(save.promise);
    await open(book('A'));
    service.updateAllWidgets(widgets(7));
    await open(book('B'));
    save.reject(error);
    await save.promise.catch(() => undefined);
    TestBed.tick();
    expect(showSnackbarMessage).not.toHaveBeenCalled();
    expect(service.error()).toBeNull();
    await open(book('A'));
    expect(service.error()).toBe(error);
    expect(service.dirty()).toBe(true);
    expect(service.view().configuration.widgetConfig).toEqual(widgets(7));
    service.retryLayout();
    await vi.waitFor(() => expect(service.dirty()).toBe(false));
    expect(api.patchView.mock.calls[1]).toEqual(api.patchView.mock.calls[0]);
    expect(service.error()).toBeNull();
  });

  it('discards stale responses even after A → B → A', async () => {
    const stale = deferred<Views[]>();
    api.getViews$.mockReturnValueOnce(from(stale.promise));
    service.setLogbook(book('A'));
    TestBed.tick();
    expect(api.getViews$).toHaveBeenCalledWith('A');
    await open(book('B'));
    await open(book('A'));
    service.setView(1);
    const shown = service.widgetConfigs();
    stale.resolve([personal('A', 9)]);
    await stale.promise;
    await new Promise((resolve) => setTimeout(resolve, 0));
    TestBed.tick();
    expect(service.views()).toEqual([personal('A'), shared]);
    expect(service.view().id).toBe('shared');
    expect(service.widgetConfigs()).toBe(shown);
  });

  it('guards overlapping form saves and snapshots the layout at submission', async () => {
    await open(book('A'));
    const request = deferred();
    api.patchView.mockReturnValueOnce(request.promise);
    const configuration = { isTemplate: false, widgetConfig: widgets(7) };
    const saving = service.updateView('shared', { name: 'Night', configuration });
    configuration.widgetConfig[0].id = '5';
    expect(await service.updateView('shared', { name: 'Other' })).toBeNull();
    expect(api.patchView).toHaveBeenCalledTimes(1);
    request.resolve();
    expect(await saving).toMatchObject({ id: 'shared', name: 'Night' });
    expect(service.editableViews()[0].name).toBe('Night');
    service.setView(1);
    expect(service.view().configuration.widgetConfig).toEqual(widgets(7));
    expect(service.savingView()).toBe(false);
  });

  it('keeps a late first creation in A and applies the last change to the newly created ID', async () => {
    const created = deferred<Views>();
    api.getViews$.mockReturnValueOnce(of([])).mockReturnValueOnce(of([]));
    api.postView.mockReturnValueOnce(created.promise);
    await open(book('A'));
    service.updateAllWidgets(widgets(2));
    service.updateAllWidgets(widgets(6));
    await open(book('B'));
    created.resolve(personal('A', 2));
    await vi.waitFor(() =>
      expect(api.patchView).toHaveBeenCalledExactlyOnceWith(
        {
          configuration: { isTemplate: false, widgetConfig: widgets(6) },
        },
        'personal-A',
      ),
    );
    expect(service.views()).toEqual([personal('B'), shared]);
    expect(service.view().id).toBe('personal-B');
  });

  it('waits for a change of sharing before loading views of the same location', async () => {
    await open(book('A'));
    const request = deferred();
    api.patchView.mockReturnValueOnce(request.promise);
    const saving = service.updateView('shared', { parentId: 'A' });
    api.getViews$
      .mockClear()
      .mockReturnValueOnce(of([personal('B')]))
      .mockReturnValueOnce(of([]));
    const opening = open(book('B'));
    expect(api.getViews$).not.toHaveBeenCalled();
    request.resolve();
    await Promise.all([saving, opening]);
    await vi.waitFor(() => expect(service.views()).toEqual([personal('B')]));
    expect(api.getViews$.mock.calls).toEqual([['B'], ['beam']]);
  });

  it('does not block a different book or append late creates to it', async () => {
    await open(book('A'));
    const request = deferred<Views>();
    const view = { ...shared, parentId: 'A', name: 'Day', id: undefined };
    api.postView.mockReturnValueOnce(request.promise);
    const saving = service.createView(view);
    await open(book('B'));
    request.resolve({ ...view, id: 'new' });
    await saving;
    expect(service.views()).toEqual([personal('B'), shared]);
  });

  it('keeps failed named creations out of the menu', async () => {
    await open(book('A'));
    const request = deferred<Views>();
    api.postView.mockReturnValueOnce(request.promise);
    const saving = service.createView({ ...shared, id: undefined, name: 'Lost' });
    expect(service.views()).toEqual([personal('A'), shared]);
    request.reject(new Error('offline'));
    await expect(saving).rejects.toThrow('offline');
    expect(service.savingView()).toBe(false);
    expect(service.views()).toEqual([personal('A'), shared]);
  });

  it('reconciles a lost move and rename before another view takes the name', async () => {
    const other = { ...shared, id: 'other', name: 'Day' };
    api.getViews$.mockReturnValueOnce(of([personal('A')])).mockReturnValueOnce(of([shared, other]));
    await open(book('A'));
    service.setView(1);
    const working = service.view().configuration;
    const moved = { ...shared, name: 'Night', parentId: 'A', ownerGroup: 'alice' };
    api.patchView.mockRejectedValueOnce(new Error('lost'));
    await expect(service.updateView(shared.id, moved)).rejects.toThrow('lost');
    api.getViews$
      .mockClear()
      .mockImplementation((parent) => of(parent === 'beam' ? [other] : [personal('A'), moved]));
    expect(await service.updateView(other.id, { name: 'Night' })).toBeNull();
    expect(api.getViews$.mock.calls).toEqual([['beam'], ['A']]);
    expect(service.editableViews()).toEqual([moved, other]);
    expect(service.view().configuration).toBe(working);
    expect(api.patchView).toHaveBeenCalledTimes(1);
    expect(await service.createView({ ...shared, id: undefined, name: 'Night' })).toBeNull();
    expect(api.postView).not.toHaveBeenCalled();
  });

  it('checks a lost rename before creation and preserves recovered metadata on partial edits', async () => {
    await open(book('A'));
    api.patchView.mockRejectedValueOnce(new Error('lost'));
    const changes = { name: 'Late', accessGroups: ['beam'] };
    await expect(service.updateView(shared.id, changes)).rejects.toThrow('lost');
    api.getViews$.mockReturnValueOnce(throwError(() => new Error('offline')));
    const create = { ...shared, id: undefined, name: 'Late' };
    await expect(service.createView(create)).rejects.toThrow('offline');
    api.getViews$.mockReturnValueOnce(of([{ ...shared, ...changes }]));
    expect(await service.createView(create)).toBeNull();
    expect(api.postView).not.toHaveBeenCalled();
    const edited = await service.updateView(shared.id, { name: 'New' });
    expect(edited).toEqual({ ...shared, ...changes, name: 'New' });
  });

  it('does not retry an inaccessible edit or block other names after checking both parents', async () => {
    await open(book('A'));
    api.patchView.mockRejectedValueOnce(new Error('lost'));
    await expect(service.updateView(shared.id, { parentId: 'A' })).rejects.toThrow('lost');
    api.getViews$.mockReturnValueOnce(of([])).mockReturnValueOnce(of([personal('A')]));
    expect(await service.updateView(shared.id, { name: 'Moved' })).toBeNull();
    expect(api.patchView).toHaveBeenCalledTimes(1);
    expect(service.editableViews()).toEqual([]);
    const other = { ...shared, id: 'other', name: 'New' };
    api.postView.mockResolvedValueOnce(other);
    expect(await service.createView({ ...other, id: undefined })).toEqual(other);
  });

  it('checks a lost creation before renaming another view to the same name', async () => {
    await open(book('A'));
    const view = { ...shared, id: undefined, name: 'Late' };
    api.postView.mockRejectedValueOnce(new Error('response lost'));
    await expect(service.createView(view)).rejects.toThrow('response lost');
    const stored = { ...view, id: 'server' };
    api.getViews$.mockReturnValueOnce(of([shared, stored]));
    expect(await service.updateView(shared.id, { name: 'Late' })).toBeNull();
    expect(api.patchView).not.toHaveBeenCalled();
    expect(service.editableViews()).toEqual([shared, stored]);
  });

  it('checks an unconfirmed creation before retrying, even if sharing changes', async () => {
    await open(book('A'));
    const view = { ...shared, id: undefined, name: 'Late' };
    api.postView.mockRejectedValueOnce(new Error('response lost'));
    await expect(service.createView(view)).rejects.toThrow('response lost');
    api.getViews$.mockReturnValueOnce(throwError(() => new Error('offline')));
    await expect(service.createView(view)).rejects.toThrow('offline');
    const stored = { ...view, id: 'server' };
    api.getViews$.mockReturnValueOnce(of([shared, stored]));
    expect(await service.createView({ ...view, parentId: 'A' })).toBeNull();
    expect(api.getViews$).toHaveBeenLastCalledWith('beam');
    expect(service.editableViews()).toEqual([shared, stored]);
    expect(service.view()).toEqual(personal('A'));
    expect(await service.createView(view)).toBeNull();
    expect(api.postView).toHaveBeenCalledTimes(1);
  });

  it('retries an absent named creation only while its visit is current', async () => {
    await open(book('A'));
    const view = { ...shared, id: undefined, parentId: 'A', name: 'Absent' };
    api.postView.mockRejectedValue(new Error('offline'));
    await expect(service.createView(view)).rejects.toThrow('offline');
    await expect(service.createView(view)).rejects.toThrow('offline');
    expect(api.postView).toHaveBeenCalledTimes(2);
    const check = deferred<Views[]>();
    api.getViews$.mockReturnValueOnce(from(check.promise));
    const retry = service.createView(view);
    await open(book('B'));
    check.resolve([]);
    expect(await retry).toBeNull();
    expect(api.postView).toHaveBeenCalledTimes(2);
  });

  it('only publishes successful creates and edits', async () => {
    await open(book('A'));
    api.postView.mockResolvedValueOnce({ ...shared, id: 'new', name: 'New' });
    await service.createView({ ...shared, id: undefined, name: 'New' });
    api.patchView.mockRejectedValueOnce(new Error('offline'));
    await expect(service.updateView('new', { name: 'Lost' })).rejects.toThrow('offline');
    expect(service.savingView()).toBe(false);
    expect(service.editableViews().map((v) => v.name)).toEqual(['Shared', 'New']);
  });

  it('resolves a lost creation acknowledgement before sending a superseding layout', async () => {
    api.getViews$.mockReturnValueOnce(of([])).mockReturnValueOnce(of([]));
    const first = deferred<Views>();
    api.postView.mockReturnValueOnce(first.promise);
    await open(book('A'));
    service.updateAllWidgets(widgets(2));
    service.updateAllWidgets(widgets(8));
    first.reject(new Error('response lost'));
    await vi.waitFor(() => expect(service.dirty()).toBe(false));
    expect(api.postView).toHaveBeenCalledTimes(1);
    expect(api.patchView).toHaveBeenCalledExactlyOnceWith(
      { configuration: { isTemplate: false, widgetConfig: widgets(8) } },
      'personal-A',
    );
    expect(service.views()).toHaveLength(1);
    expect(service.view().id).toBe('personal-A');
  });

  it('does not issue another POST while reconciliation fails and retries when absence is confirmed', async () => {
    api.getViews$.mockReturnValue(of([]));
    api.postView
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(personal('A', 4));
    await open(book('A'));
    service.updateAllWidgets(widgets(4));
    await vi.waitFor(() => expect(service.saving()).toBe(false));
    api.getViews$.mockReturnValueOnce(throwError(() => new Error('read failed')));
    service.retryLayout();
    await vi.waitFor(() => expect(service.saving()).toBe(false));
    expect(service.dirty()).toBe(true);
    expect(api.postView).toHaveBeenCalledTimes(1);
    service.retryLayout();
    await vi.waitFor(() => expect(service.dirty()).toBe(false));
    expect(api.postView).toHaveBeenCalledTimes(2);
    expect(service.view().id).toBe('personal-A');
  });

  it('reconciles a failed creation on return without listing the same personal view twice', async () => {
    api.getViews$.mockReturnValueOnce(of([])).mockReturnValueOnce(of([]));
    api.postView.mockRejectedValueOnce(new Error('response lost'));
    await open(book('A'));
    service.updateAllWidgets(widgets(4));
    await open(null);
    await open(book('A'));
    expect(service.views().map((v) => v.id)).toEqual(['personal-A', 'shared']);
    api.getViews$.mockClear();
    service.retryLayout();
    expect(api.getViews$).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(service.dirty()).toBe(false));
    expect(api.postView).toHaveBeenCalledTimes(1);
    expect(api.patchView.mock.lastCall[1]).toBe('personal-A');
  });

  it('can resolve the owner on retry after a failed profile request', async () => {
    const preferences = TestBed.inject(UserPreferencesService);
    preferences.userInfo = {};
    preferences.ensureUserInfo = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementationOnce(async () => {
        preferences.userInfo = { username: 'alice' };
      });
    await open(book('A'));
    service.updateAllWidgets(widgets(6));
    await vi.waitFor(() => expect(service.saving()).toBe(false));
    expect(service.dirty()).toBe(true);
    await open(null);
    await open(book('A'));
    expect(service.view().configuration.widgetConfig).toEqual(widgets(6));
    expect(service.views().map((v) => v.id)).toEqual(['personal-A', 'shared']);
    service.retryLayout();
    await vi.waitFor(() => expect(service.dirty()).toBe(false));
    expect(api.patchView).toHaveBeenCalledExactlyOnceWith(
      { configuration: { isTemplate: false, widgetConfig: widgets(6) } },
      'personal-A',
    );
    expect(api.postView).not.toHaveBeenCalled();
    expect(service.views().map((v) => v.id)).toEqual(['personal-A', 'shared']);
    expect(service.view().id).toBe('personal-A');
  });

  it('rejects reserved names even when a caller bypasses form validation', async () => {
    await open(book('A'));
    expect(await service.updateView('shared', { name: 'alice_PERSONAL' })).toBeNull();
    expect(await service.createView(personal('A'))).toBeNull();
    expect(api.patchView).not.toHaveBeenCalled();
    expect(api.postView).not.toHaveBeenCalled();
  });

  it('clears the dashboard immediately and retries only the failed read', async () => {
    await open(book('A'));
    expect(service.widgetConfigs()).toEqual(widgets(1));
    const error = new Error('offline');
    api.getViews$.mockReturnValueOnce(throwError(() => error));
    const opening = open(book('B'));
    expect(service.view()).toBeNull();
    expect(service.views()).toEqual([]);
    expect(service.widgetConfigs()).toEqual([]);
    await opening;
    expect(service.loadError()).toBe(error);
    expect(service.error()).toBeNull();
    api.getViews$.mockClear().mockReturnValueOnce(of([personal('B', 8)]));
    service.retryLoad();
    service.retryLoad();
    TestBed.tick();
    await TestBed.inject(ApplicationRef).whenStable();
    expect(api.getViews$.mock.calls).toEqual([['B'], ['beam']]);
    expect(service.loadError()).toBeUndefined();
    expect(service.view().id).toBe('personal-B');
    expect(service.widgetConfigs()).toEqual(widgets(8));
    await open(null);
    expect(service.view()).toBeNull();
    expect(service.views()).toEqual([]);
    expect(service.widgetConfigs()).toEqual([]);
  });

  it('skips an obsolete read after waiting for a pending write', async () => {
    const save = deferred();
    api.patchView.mockReturnValueOnce(save.promise);
    await open(book('A'));
    service.updateAllWidgets(widgets(3));
    api.getViews$.mockClear();
    service.setLogbook(book('A'));
    TestBed.tick();
    expect(service.view()).toBeNull();
    await open(book('B'));
    save.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    TestBed.tick();
    expect(api.getViews$.mock.calls).toEqual([['B'], ['beam']]);
    expect(service.view().id).toBe('personal-B');
  });

  it('saves panel placement without replacing mounted widgets', async () => {
    await open(book('A'));
    const widgets = service.widgetConfigs();
    const layout = { activeGroup: 'tasks' };
    service.updateLayout(layout as Parameters<ViewsService['updateLayout']>[0]);
    expect(service.widgetConfigs()).toBe(widgets);
    expect(api.patchView).toHaveBeenCalledWith(
      { configuration: { widgetConfig: widgets, isTemplate: false, dockviewLayout: layout } },
      service.view().id,
    );
  });

  it('overlays the latest snapshot without reloading or replacing the selected dashboard', async () => {
    await open(book('A'));
    service.setView(1);
    const save = deferred();
    api.patchView.mockReturnValueOnce(save.promise);
    api.getViews$.mockClear();
    service.updateAllWidgets(widgets(3));
    expect(service.widgetConfigs()).toEqual(widgets(3));
    const last = widgets(7);
    service.updateAllWidgets(last);
    const shown = service.widgetConfigs();
    expect(shown).toEqual(last);
    TestBed.tick();
    expect(service.views()[0].configuration.widgetConfig).toEqual(widgets(7));
    expect(service.views()[1]).toEqual(shared);
    expect(service.view().id).toBe('shared');
    last[0].id = '9';
    save.resolve();
    await vi.waitFor(() => expect(service.dirty()).toBe(false));
    TestBed.tick();
    expect(api.getViews$).not.toHaveBeenCalled();
    expect(service.widgetConfigs()).toBe(shown);
    expect(service.view().configuration.widgetConfig).toBe(last);
    expect(service.views()[0].configuration.widgetConfig).toEqual(widgets(7));
  });

  it('keeps shared template targets relative after a widget edit', async () => {
    api.getViews$.mockReturnValue(of([]));
    await open(book('A'));
    const grid = service.view().configuration.widgetConfig;

    grid.unshift(service.newWidget('snippetViewer', 'Pinned'));
    grid[0].config.filter.targetId = 'pin';
    const external = structuredClone(grid[1]);
    external.config.general.readonly = true;
    external.config.filter = { additionalLogbooks: ['C'] };
    grid.push(external);
    api.postView.mockImplementation(async (payload) => ({ ...payload, id: payload.name }));
    service.updateAllWidgets(grid);
    await service.createView({
      ...shared,
      id: undefined,
      configuration: service.view().configuration,
    });
    const saved = api.postView.mock.calls.find(([payload]) => payload.name === shared.name)[0];
    expect(saved.configuration.isTemplate).toBe(true);
    api.getViews$.mockImplementation((id) => of(id === 'beam' ? [saved] : []));
    await open(book('B'));
    expect(service.view().configuration.widgetConfig[1].config.filter.targetId).toBe('B');
    expect(service.view().configuration.widgetConfig[0].config.filter.targetId).toBe('pin');
    expect(service.widgetConfigs()[2].config.filter).toEqual({ additionalLogbooks: ['C'] });
    expect(service.widgetConfigs()[2].config.general.readonly).toBe(true);
    expect(saved.configuration.widgetConfig[1].config.filter.targetId).toBe('A');
  });

  it('keeps an unsaved template and its widget references when a named view is created', async () => {
    api.getViews$.mockReturnValue(of([]));
    await open(book('A'));
    const widgets = service.view().configuration.widgetConfig;
    api.postView.mockResolvedValueOnce(shared);
    api.getViews$.mockClear();
    await service.createView({ ...shared, id: undefined });
    TestBed.tick();
    expect(api.getViews$).not.toHaveBeenCalled();
    expect(service.views().map((v) => v.name)).toEqual(['alice_personal', 'Shared']);
    expect(service.view().configuration.widgetConfig).toBe(widgets);
    expect(service.view().id).toBeUndefined();
  });

  it('does not invalidate the current visit when retrying a restored layout', async () => {
    await open(book('A'));
    api.patchView.mockRejectedValueOnce(new Error('offline'));
    service.updateAllWidgets(widgets(6));
    await vi.waitFor(() => expect(service.error()).toBeTruthy());
    await open(null);
    await open(book('A'));
    const retry = deferred();
    api.patchView.mockReturnValueOnce(retry.promise);
    api.getViews$.mockClear();
    service.retryLayout();
    TestBed.tick();
    expect(service.view().configuration.widgetConfig).toEqual(widgets(6));
    expect(service.saving()).toBe(true);
    retry.resolve();
    await vi.waitFor(() => expect(service.dirty()).toBe(false));
    TestBed.tick();
    expect(service.view().configuration.widgetConfig).toEqual(widgets(6));
    expect(api.getViews$).not.toHaveBeenCalled();
  });

  it('does not add an anonymous duplicate or reload while resolving the personal view owner', async () => {
    const preferences = TestBed.inject(UserPreferencesService);
    preferences.userInfo = {};
    const profile = deferred();
    preferences.ensureUserInfo = async () => {
      await profile.promise;
      preferences.userInfo = { username: 'alice' };
    };
    await open(book('A'));
    api.getViews$.mockClear();
    service.updateAllWidgets(widgets(7));
    TestBed.tick();
    expect(service.views().map((v) => v.name)).toEqual(['alice_personal', 'Shared']);
    expect(service.view().configuration.widgetConfig).toEqual(widgets(7));
    expect(api.patchView).not.toHaveBeenCalled();
    expect(service.canSelectView(service.views()[0])).toBe(false);
    expect(service.canSelectView(service.views()[1])).toBe(true);
    service.setView(0);
    expect(service.view().configuration.widgetConfig).toEqual(widgets(7));
    profile.resolve();
    await vi.waitFor(() => expect(service.dirty()).toBe(false));
    expect(api.getViews$).not.toHaveBeenCalled();
    expect(api.patchView).toHaveBeenCalledExactlyOnceWith(
      { configuration: { isTemplate: false, widgetConfig: widgets(7) } },
      'personal-A',
    );
    expect(service.views().map((v) => v.name)).toEqual(['alice_personal', 'Shared']);
    expect(service.views()[0].configuration.widgetConfig).toEqual(widgets(7));
    expect(service.canSelectView(service.views()[0])).toBe(true);
    expect(service.view().configuration.widgetConfig).toEqual(widgets(7));
  });
});

describe('View requests during navigation', () => {
  let http: HttpTestingController;
  let service: ViewsService;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ServerSettingsService, useValue: { getServerAddress: () => '/api/' } },
        { provide: UserPreferencesService, useValue: { userInfo: { username: 'alice' } } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(ViewsService);
  });
  afterEach(() => http.verify());
  function request(parent: string): TestRequest {
    return http.expectOne(
      (req) =>
        req.url === '/api/views' && JSON.parse(req.params.get('filter')).where.parentId === parent,
    );
  }
  it('cancels both obsolete reads and publishes only a complete pair, even on return to A', async () => {
    service.setLogbook(book('A'));
    TestBed.tick();
    const a = request('A'),
      beam = request('beam');
    service.setLogbook(book('B'));
    TestBed.tick();
    expect(a.cancelled).toBe(true);
    expect(beam.cancelled).toBe(true);
    request('beam').flush([shared]);
    const b = request('B');
    service.setLogbook({ id: 'A', location: 'new' });
    TestBed.tick();
    expect(b.cancelled).toBe(true);
    request('A').flush([personal('A')]);
    TestBed.tick();
    expect(service.views()).toEqual([]);
    expect(service.view()).toBeNull();
    request('new').flush([]);
    await TestBed.inject(ApplicationRef).whenStable();
    expect(service.views()).toEqual([personal('A')]);
    expect(await service.createView({ ...shared, parentId: 'B' })).toBeNull();
  });
  it('cancels the other read on failure and never displays a partial or default layout', async () => {
    service.setLogbook(book('A'));
    TestBed.tick();
    const local = request('A');
    request('beam').flush(null, { status: 503, statusText: 'Unavailable' });
    await TestBed.inject(ApplicationRef).whenStable();
    expect(local.cancelled).toBe(true);
    expect(service.loadError()).toBeTruthy();
    expect(service.view()).toBeNull();
  });
});

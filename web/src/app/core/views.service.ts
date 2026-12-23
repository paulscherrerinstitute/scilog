import { v4 as uuid } from 'uuid';
import {
  computed,
  effect,
  inject,
  Injectable,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { AuthSessionService } from './auth-services/auth-session.service';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, forkJoin, map, of } from 'rxjs';
import { WidgetConfig, WidgetItemConfig, WidgetType } from '@model/config';
import { Logbooks } from '@model/logbooks';
import { reservedViewName, Views, viewConfig } from '@model/views';
import { SnackbarService } from './snackbar.service';
import { UserPreferencesService } from './user-preferences.service';
import { ViewDataService } from '@shared/remote-data.service';
import { PersonalLayout } from './personal-layout';

interface Visit {
  id: string;
  location?: string;
  previous?: PersonalLayout;
  unconfirmed?: { id?: string; name?: string; parents: string[] };
}

@Injectable({ providedIn: 'root' })
export class ViewsService {
  private session = 0;
  private readonly unfinished = new Map<string, PersonalLayout>();
  private readonly submission = signal<{ visit: Visit; parents: string[] } | null>(null);
  readonly savingView = computed(() => !!this.submission());

  // Only writes from a prior visit can delay a read. Editing an open dashboard
  // never changes its resource parameters.
  private readonly visit = signal<Visit | null>(null);
  private readonly loaded = rxResource({
    params: () => {
      const visit = this.visit();
      if (!visit || visit.previous?.writer.saving()) return undefined;
      const pending = this.submission();
      if (
        pending &&
        pending.visit !== visit &&
        pending.parents.some((id) => id === visit.id || id === visit.location)
      )
        return undefined;
      return visit;
    },
    stream: ({ params: book }) =>
      forkJoin({
        local: this.dataService.getViews$(book.id),
        shared:
          book.location && book.location !== book.id
            ? this.dataService.getViews$(book.location)
            : of<Views[]>([]),
      }).pipe(
        map(({ local, shared }) => {
          const session = this.session;
          const layout = new PersonalLayout(
            book.id,
            this.dataService,
            this.userPreferences,
            local,
            book.previous,
            () => session === this.session,
          );
          const views = [...local, ...shared];
          if (!views.length) {
            views.push(layout.template([this.newWidget('logbook', 'Logbook view')]));
          }
          return { views, layout };
        }),
      ),
  });
  readonly loadError = this.loaded.error;
  private readonly layout = computed(() =>
    this.loaded.hasValue() ? this.loaded.value().layout : null,
  );
  readonly views = computed<Views[]>(() => {
    const layout = this.layout();
    if (!layout) return [];
    const { views } = this.loaded.value();
    if (!layout.writer.snapshot()) return views;
    const personal = layout.view();
    // An unidentified draft may already be present under its server ID.
    if (!personal || (!personal.ownerGroup && views[0]?.id)) return views;
    const index = views.findIndex((v) => v.id === personal.id || !v.id);
    if (index < 0) return layout.restored ? [personal, ...views] : [...views, personal];
    return views.map((v, i) => (i === index ? personal : v));
  });

  // Dockview owns this mutable copy until the user changes view or logbook.
  private readonly selected = linkedSignal(() => {
    const layout = this.layout();
    if (!layout) return null;
    return untracked(() => this.workingCopy(layout.restored ? layout.view() : this.views()[0]));
  });
  private readonly active = linkedSignal(this.selected);
  /** Changes only when opening a different working copy, never for an edit or save. */
  readonly selection = this.selected.asReadonly();
  readonly view = computed(() => {
    const active = this.active();
    if (!active) return null;
    const metadata = active.id
      ? this.views().find((v) => v.id === active.id)
      : this.layout().view();
    return metadata ? { ...metadata, configuration: active.configuration } : active;
  });
  readonly editableViews = computed(() =>
    this.views().filter((v) => v.id && v.name !== v.ownerGroup + '_personal'),
  );

  /** Current Dockview working items, available synchronously even between edits. */
  readonly widgetConfigs = computed<WidgetConfig[]>(() => [
    ...(this.active()?.configuration.widgetConfig ?? []),
  ]);

  // Tasks reads the active logbook. Only its Dockview placement is saved.
  // Keep the panel stable across edits and saves within this selection.
  private readonly tasksPanel = computed<WidgetConfig | null>(() => {
    const view = this.selection();
    if (!view) return null;
    const { dockviewLayout, widgetConfig } = view.configuration;
    const group = dockviewLayout?.edgeGroups?.left?.group as { activeView?: string } | undefined;
    let id = group?.activeView ?? (view.id ? `tasks-${view.id}` : uuid());
    if (widgetConfig.some((widget) => widget.id === id)) id = uuid();
    const title = dockviewLayout?.panels?.[id]?.title || 'Tasks';
    return { id, config: { general: { type: 'tasks', title }, filter: {}, view: {} } };
  });
  readonly dashboardPanels = computed(() => {
    const tasks = this.tasksPanel();
    return tasks ? [...this.widgetConfigs(), tasks] : [];
  });

  readonly saving = computed(() => this.layout()?.writer.saving() ?? false);
  readonly dirty = computed(() => this.layout()?.writer.dirty() ?? false);
  readonly error = computed(() => this.layout()?.writer.error() ?? null);

  constructor(
    private dataService: ViewDataService,
    private userPreferences: UserPreferencesService,
  ) {
    const snackbar = inject(SnackbarService);
    effect(() => {
      if (this.error() != null)
        untracked(() => snackbar.showSnackbarMessage('Layout not saved.', 'warning'));
    });
    inject(AuthSessionService)
      .changes.pipe(takeUntilDestroyed())
      .subscribe(() => {
        ++this.session;
        this.unfinished.clear();
        this.visit.set(null);
        this.submission.set(null);
      });
    effect(() => {
      const layout = this.layout();
      if (!layout) return;
      this.unfinished.delete(layout.parentId);
    });
  }

  /** Each widget owns its filters, including when opened from a shared view. */
  newWidget(type: WidgetType, title: string): WidgetConfig {
    const config: WidgetItemConfig = { general: { type, title }, filter: {}, view: {} };
    if (type === 'logbook') {
      config.filter.targetId = this.visit().id;
      config.filter.additionalLogbooks = [];
      config.filter.tagConditions = [];
      config.view = { order: ['defaultOrder ASC'], hideMetadata: false, showSnippetHeader: false };
    }
    return { id: uuid(), config };
  }

  /** Switch visits immediately and retain any unsaved personal layout. */
  setLogbook(book: Logbooks | null): void {
    const leaving = this.layout();
    if (leaving?.writer.dirty()) this.keepUntilSaved(leaving);
    this.visit.set(
      book
        ? {
            id: book.id,
            location: book.location,
            previous: this.unfinished.get(book.id),
          }
        : null,
    );
  }

  /** Retry a failed read without initializing a default layout. */
  retryLoad(): void {
    if (this.loadError()) this.loaded.reload();
  }

  /** A personal menu entry can still contain the pre-save layout until the profile arrives. */
  canSelectView(view: Views): boolean {
    return (
      view.name !== view.ownerGroup + '_personal' ||
      !this.dirty() ||
      !!this.layout()?.view()?.ownerGroup
    );
  }

  /** Open an independent working copy of a saved view. */
  setView(index = 0): void {
    const selected = this.views()[index];
    if (!selected || !this.canSelectView(selected)) return;
    const working = this.workingCopy(selected);
    if (!working) return;
    this.selected.set(working);
  }

  private workingCopy(selected?: Views): Views | null {
    if (!selected) return null;
    // Dockview mutates its input. Keep the working dashboard separate from saved layouts.
    const working = structuredClone(selected);
    const config = working.configuration;
    const ids = new Set<string>();
    for (const item of config.widgetConfig) {
      if (!item.id?.trim() || ids.has(item.id)) {
        item.id = uuid();
        delete config.dockviewLayout;
      }
      ids.add(item.id);
    }
    for (const { config: widget } of config.widgetConfig) {
      if (!widget?.filter || widget.general?.type === 'snippetViewer') continue;
      const missingPrimary = widget.general?.type === 'logbook' && !widget.filter.targetId;
      if (missingPrimary && widget.filter.additionalLogbooks?.length) {
        widget.general.readonly = true;
      } else if (config.isTemplate || missingPrimary) {
        widget.filter.targetId = this.layout().parentId;
        // Recover a legacy read source without enabling writes.
        if (!config.isTemplate) widget.general.readonly = true;
      }
    }
    return working;
  }

  /** Apply settings to a widget in the current layout. */
  updateWidgetConfig(config: WidgetItemConfig, id: string): void {
    const widgets = this.widgetConfigs();
    const widget = widgets.find((item) => item.id === id);
    if (!widget) return;
    widget.config = config === widget.config ? { ...config } : config;
    this.updateAllWidgets(widgets);
  }

  /** Queue the complete dashboard for the personal view only. */
  updateLayout(layout: viewConfig['dockviewLayout']): void {
    const current = this.active();
    if (!current) return;
    current.configuration.dockviewLayout = layout;
    this.layout().writer.save({ ...current.configuration, isTemplate: false });
  }

  updateAllWidgets(
    widgets: WidgetConfig[],
    layout = this.active()?.configuration.dockviewLayout,
  ): void {
    const current = this.view();
    if (!current) return;
    const configuration = { ...current.configuration, widgetConfig: widgets };
    if (layout) configuration.dockviewLayout = layout;
    this.active.set({ ...current, configuration });
    this.layout().writer.save({ ...configuration, isTemplate: false });
  }

  /** Retry the last failed personal layout save. */
  retryLayout(): void {
    this.layout()?.writer.retry();
  }

  private keepUntilSaved(layout: PersonalLayout): void {
    const id = layout.parentId;
    this.unfinished.set(id, layout);
    void layout.writer.whenIdle().then(() => {
      if (!layout.writer.dirty() && this.unfinished.get(id) === layout) {
        this.unfinished.delete(id);
      }
    });
  }

  // Explicit form submissions can contain partial edits. Never coalesce them.
  /** Create a named view for this visit. Return null for a rejected submission. */
  createView(payload: Views): Promise<Views | null> {
    const visit = this.visit();
    if (
      !payload.parentId ||
      (payload.parentId !== visit?.id && payload.parentId !== visit?.location)
    )
      return Promise.resolve(null);
    return this.submit(payload);
  }

  /** Patch only the supplied fields of a named view in the current visit. */
  updateView(id: string, changes: Partial<Views>): Promise<Views | null> {
    const original = this.editableViews().find((view) => view.id === id);
    if (!original) return Promise.resolve(null);
    return this.submit(changes, original);
  }

  private async submit(payload: Partial<Views>, original?: Views): Promise<Views | null> {
    if (this.savingView() || !this.view() || reservedViewName.test(payload.name ?? '')) return null;
    const id = original?.id;
    const session = this.session;
    const snapshot = structuredClone(payload);
    const visit = this.visit();
    try {
      const previous = visit.unconfirmed;
      this.submission.set({
        visit,
        parents: [original?.parentId, snapshot.parentId, ...(previous?.parents ?? [])].filter(
          Boolean,
        ),
      });
      // At most one named write can be outstanding. A lost PATCH can move the view.
      if (previous) {
        const lists = await firstValueFrom(
          forkJoin(previous.parents.map((parent) => this.dataService.getViews$(parent))),
        );
        if (visit !== this.visit()) return null;
        const recovered = lists
          .flat()
          .find((view) => (previous.id ? view.id === previous.id : view.name === previous.name));
        if (recovered) this.publishNamed(recovered);
        else if (previous.id) {
          this.loaded.update(({ views, layout }) => ({
            layout,
            views: views.filter((view) => view.id !== previous.id),
          }));
        }
        visit.unconfirmed = undefined;
        if (id && previous.id === id) {
          if (!recovered) return null;
          original = recovered;
        }
      }
      if (this.editableViews().some((view) => view.id !== id && view.name === snapshot.name))
        return null;
      const parents = [...new Set([original?.parentId, snapshot.parentId].filter(Boolean))];
      visit.unconfirmed = { id, name: snapshot.name, parents };
      let saved: Views;
      if (id) {
        await this.dataService.patchView(snapshot, id);
        saved = { ...original, ...snapshot, id };
      } else {
        saved = await this.dataService.postView(snapshot as Views);
      }
      if (!saved?.id) throw new Error('Missing saved view ID');
      visit.unconfirmed = undefined;
      if (visit === this.visit()) this.publishNamed(saved);
      return saved;
    } finally {
      if (session === this.session) this.submission.set(null);
    }
  }

  private publishNamed(saved: Views): void {
    this.loaded.update(({ views, layout }) => ({
      layout,
      views: views.some((view) => view.id === saved.id)
        ? views.map((view) => (view.id === saved.id ? saved : view))
        : [...views, saved],
    }));
  }
}

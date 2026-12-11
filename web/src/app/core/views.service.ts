import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Subscription } from 'rxjs';
import { WidgetConfig, WidgetItemConfig } from '@model/config';
import { Logbooks } from '@model/logbooks';
import { Views } from '@model/views';
import { UserPreferencesService } from './user-preferences.service';
import { ViewDataService } from '@shared/remote-data.service';
import { SnackbarService } from './snackbar.service';

class LayoutSaves {
  queue: Promise<void> = Promise.resolve();
  waiting = 0;
  failed = false;
  personalId?: string;

  constructor(readonly logbookId?: string) {}
}

@Injectable({
  providedIn: 'root',
})
export class ViewsService implements OnDestroy {
  widgetConfigs: WidgetConfig[] = [];
  private widgetConfigSource = new BehaviorSubject(this.widgetConfigs);
  public currentWidgetConfigs = this.widgetConfigSource.asObservable();
  public views: Views[] = [];
  private _currentView: Views = null;
  subscriptions: Subscription[] = [];
  private currentLogbook: Logbooks = null;
  private layoutSaves = new LayoutSaves();
  private readonly unfinishedSaves = new Map<string, Promise<void>>();
  private readonly viewGuards = new Set<(next: Views) => boolean>();

  defaultConfig: WidgetConfig[];

  constructor(
    private dataService: ViewDataService,
    private userPreferences: UserPreferencesService,
    private snackbar: SnackbarService,
  ) {
    // default config
    this.defaultConfig = [
      {
        cols: 1,
        rows: 4,
        y: 0,
        x: 0,
        config: {
          general: {
            type: 'tasks',
            title: 'Tasks',
          },
          filter: {},
          view: {},
        },
      },
      {
        cols: 2,
        rows: 4,
        y: 0,
        x: 1,
        config: {
          general: {
            type: 'logbook',
            title: 'Logbook view',
          },
          filter: {
            targetId: null,
            additionalLogbooks: [],
            tags: [],
          },
          view: {
            order: ['defaultOrder ASC'],
            hideMetadata: false,
            showSnippetHeader: false,
          },
        },
      },
    ];
  }

  // get all views for a specific logbook
  async getLogbookViews(logbook: Logbooks) {
    this.currentLogbook = logbook;
    const saves = new LayoutSaves(logbook?.id);
    this.layoutSaves = saves;

    if (logbook != null) {
      const unfinished = this.unfinishedSaves.get(logbook.id);
      if (unfinished) await unfinished;
      const logbookViews = await this.dataService.getViews(logbook.id);
      const locationViews = await this.dataService.getViews(logbook.location);
      if (saves !== this.layoutSaves) return;
      this.views = [...logbookViews, ...locationViews];

      // create default view if all of the above are not defined
      if (this.views.length == 0) {
        this.views.push({
          name: this.userPreferences.userInfo.username + '_personal',
          ownerGroup: this.userPreferences.userInfo.username,
          snippetType: 'view',
          parentId: this.currentLogbook.id,
          configuration: {
            widgetConfig: JSON.parse(JSON.stringify(this.defaultConfig)),
            isTemplate: true,
          },
        });
      }
      saves.personalId = this.ownPersonalView()?.id;
      this.setView();
    } else {
      // unset views
      this.views = [];
      this._currentView = null;
      this.widgetConfigSource.next(null);
    }
  }

  public get view(): Views {
    return this._currentView;
  }

  public updateWidgetConfig(config: WidgetItemConfig, index: number) {
    this.widgetConfigs[index].config = config;
    this.widgetConfigSource.next(this.widgetConfigs);
    console.log('new config: ', this.widgetConfigs);
    this.updateView(this.widgetConfigs);
    this.saveLayout(this.widgetConfigs);
  }

  public updateAllWidgets(config: WidgetConfig[]) {
    this.widgetConfigs = config;
    this.widgetConfigSource.next(config);
    this.updateView(config);
    this.saveLayout(config);
  }

  public guardViewChange(allows: (next: Views) => boolean): Subscription {
    this.viewGuards.add(allows);
    return new Subscription(() => this.viewGuards.delete(allows));
  }

  public openView(index: number) {
    const next = this.views[index];
    if (next === this._currentView || [...this.viewGuards].every((allows) => allows(next))) {
      this.setView(index);
    }
  }

  public setView(index: number = null) {
    if (index != null) {
      if (this.views.length > index) {
        this._currentView = this.views[index];
      }
    } else {
      // TODO get last entry from user prefs; for now just take the first one
      this._currentView = this.views[0];
    }

    // update widget settings if it is a template
    if (this._currentView.configuration.isTemplate) {
      this.updateWidgetConfigTemplate();
    }
    // broadcast new widgetConfig
    console.log(this.views);
    this.widgetConfigs = this._currentView.configuration.widgetConfig;
    this.widgetConfigSource.next(this.widgetConfigs);
  }

  public addSavedView(saved: Views) {
    const here = [this.currentLogbook?.id, this.currentLogbook?.location];
    if (!saved?.parentId || !here.includes(saved.parentId)) return;
    if (!this.views.some((view) => view.id === saved.id)) this.views.push(structuredClone(saved));
  }

  public updateSavedView(id: string, changes: Partial<Views>) {
    const cached = this.views.find((view) => view.id === id);
    if (!cached) return;
    const { configuration, ...rest } = structuredClone(changes);
    Object.assign(cached, rest);
    if (configuration && cached !== this._currentView) {
      cached.configuration = configuration;
    }
  }

  private updateView(config: WidgetConfig[]) {
    this._currentView.configuration.widgetConfig = config;
  }

  public get layoutUnsaved(): boolean {
    return this.layoutSaves.waiting > 0 || this.layoutSaves.failed;
  }

  private saveLayout(config: WidgetConfig[]) {
    const saves = this.layoutSaves;
    const layout = structuredClone(config);
    saves.waiting++;
    saves.queue = saves.queue.then(async () => {
      try {
        await this.storeLayout(saves, layout);
        saves.failed = false;
      } catch (error) {
        console.error('The dashboard layout could not be saved', error);
        saves.failed = true;
        if (saves === this.layoutSaves) {
          this.snackbar.showSnackbarMessage('The dashboard layout was not saved.', 'warning', null);
        }
      } finally {
        if (--saves.waiting === 0) this.unfinishedSaves.delete(saves.logbookId);
      }
    });
    this.unfinishedSaves.set(saves.logbookId, saves.queue);
  }

  private async storeLayout(saves: LayoutSaves, widgetConfig: WidgetConfig[]) {
    const { username } = this.userPreferences.userInfo;
    const payload: Views = {
      name: username + '_personal',
      snippetType: 'view',
      configuration: { widgetConfig, isTemplate: false },
    };
    if (saves.personalId) {
      await this.dataService.patchView(payload, saves.personalId);
      return;
    }
    const created = await this.dataService.postView({
      ...payload,
      ownerGroup: username,
      parentId: saves.logbookId,
    });
    saves.personalId = created.id;
    if (saves !== this.layoutSaves) return;
    const template = this.views.find((view) => !view.id);
    if (template) {
      const { configuration, ...rest } = created;
      Object.assign(template, rest);
      template.configuration.isTemplate = false;
    } else {
      this.views.push(created);
    }
  }

  private updateWidgetConfigTemplate() {
    this._currentView.configuration.widgetConfig.forEach((configs: WidgetConfig) => {
      if (configs.config?.filter) {
        configs.config.filter.targetId = this.currentLogbook.id;
      }
    });
  }

  private ownPersonalView(): Views | undefined {
    const { username } = this.userPreferences.userInfo;
    return this.views
      .filter((view) => view.ownerGroup === username && view.name === username + '_personal')
      .at(-1);
  }

  ngOnDestroy(): void {
    //Called once, before the instance is destroyed.
    //Add 'implements OnDestroy' to the class.
    this.subscriptions.forEach((sub) => {
      sub.unsubscribe();
    });
  }
}

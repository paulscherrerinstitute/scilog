import { BehaviorSubject, Observable, Subscription, of } from 'rxjs';
import { ParamMap } from '@angular/router';
import { WidgetConfig } from '@model/config';
import { Views } from '@model/views';
import { Logbooks } from '@model/logbooks';

export class ViewsServiceMock {
  widgetConfigs: WidgetConfig[] = [];
  private widgetConfigSource = new BehaviorSubject(this.widgetConfigs);
  public currentWidgetConfigs: Observable<WidgetConfig[]>;
  public views: Views[] = [];
  private _currentView: Views = null;
  private currentLogbook: Logbooks = null;

  defaultConfig: WidgetConfig[];
  constructor() {
    console.log('using mocking class');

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
    this.currentWidgetConfigs = of(this.defaultConfig);
    this.widgetConfigSource.next(this.defaultConfig);
  }

  guardViewChange() {
    return new Subscription();
  }
}

export class QueryParams implements ParamMap {
  readonly keys: string[] = [];
  private params = new Map();

  set(name: string, value: string) {
    this.keys.push(name);
    this.params.set(name, value);
  }

  get(name: string): string | null {
    return this.has(name) ? this.params.get(name) : null;
  }

  has(name: string): boolean {
    return this.params.has(name);
  }

  getAll(name: string): string[] {
    return this.params.has(name) ? [this.params.get(name)] : [];
  }
}

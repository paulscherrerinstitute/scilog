import { signal } from '@angular/core';
import { WidgetConfig } from '@model/config';
import { Views } from '@model/views';
import { Logbooks } from '@model/logbooks';

export class ViewsServiceMock {
  readonly dashboardPanels = signal<WidgetConfig[]>([]);
  public views: Views[] = [];
  private _currentView: Views = null;
  personalViewIndex: number = null;
  private currentLogbook: Logbooks = null;

  defaultConfig: WidgetConfig[];
  constructor() {
    console.log('using mocking class');

    this.defaultConfig = [
      {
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
        config: {
          general: {
            type: 'logbook',
            title: 'Logbook view',
          },
          filter: {
            targetId: null,
            additionalLogbooks: [],
            tagConditions: [],
          },
          view: {
            order: ['defaultOrder ASC'],
            hideMetadata: false,
            showSnippetHeader: false,
          },
        },
      },
    ];
    this.dashboardPanels.set(this.defaultConfig);
  }
}

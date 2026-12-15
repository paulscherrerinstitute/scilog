import {
  Component,
  Input,
  OnInit,
  QueryList,
  ViewChildren,
  OnDestroy,
  ChangeDetectionStrategy,
} from '@angular/core';
import { catchError, concatMap, EMPTY, from, map, Observable, of, Subscription } from 'rxjs';
import { ChangeStreamService } from '@shared/change-stream.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ViewsService } from '@shared/views.service';
import { Basesnippets } from '@model/basesnippets';
import { SnippetComponent } from '@shared/snippet/snippet.component';
import { SnippetViewerDataService } from '@shared/remote-data.service';
import { WidgetItemConfig, WidgetConfig } from '@model/config';
import { SnippetComponent as SnippetComponent_1 } from '../../core/snippet/snippet.component';
import { MatIcon } from '@angular/material/icon';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-snippet-viewer',
  templateUrl: './snippet-viewer.component.html',
  styleUrls: ['./snippet-viewer.component.scss'],
  imports: [SnippetComponent_1, MatIcon],
})
export class SnippetViewerComponent implements OnInit, OnDestroy {
  @Input()
  configIndex: number;

  snippetId: string;

  config: WidgetItemConfig;
  subscriptions: Subscription[] = [];
  snippetViewerContent: Observable<Basesnippets[]>;
  notificationSubscription: any = null;
  snippetSubscription: Subscription = null;
  snippetData: Basesnippets[] = [];

  @ViewChildren(SnippetComponent) childSnippets: QueryList<SnippetComponent>;

  constructor(
    private views: ViewsService,
    private dataService: SnippetViewerDataService,
    private logbookInfo: LogbookInfoService,
    private notificationService: ChangeStreamService,
  ) {}

  ngOnInit(): void {
    this.subscriptions.push(
      this.views.currentWidgetConfigs.subscribe((config) => {
        this.config = config?.[this.configIndex]?.config;
        if (!this.config || this.config.filter?.targetId !== this.snippetId) this.snippetData = [];
        if (!this.config) {
          this.notificationSubscription?.unsubscribe();
          this.snippetId = null;
          return;
        }
        this.getSnippetData(config);
        this.startNotificationManager();
      }),
    );
  }

  startNotificationManager() {
    if (this.notificationSubscription != null) {
      this.notificationSubscription.unsubscribe();
    }
    this.notificationSubscription = this.notificationService
      .getNotification(this.logbookInfo.logbookInfo.id, this.config)
      .pipe(
        concatMap((data) => {
          if (data.operationType !== 'replace') return of({ data, snapshot: null });
          return from(this.dataService.getSnippetViewerData(this.snippetId)).pipe(
            map((snapshot) => ({ data, snapshot })),
            catchError((error) => {
              console.error('Failed to reload replaced snippet', error);
              return EMPTY;
            }),
          );
        }),
        catchError((error) => {
          console.error('Snippet viewer notification stream failed', error);
          return EMPTY;
        }),
      )
      .subscribe(({ data, snapshot }) => {
        if (snapshot !== null) {
          this.snippetData = snapshot;
          return;
        }
        this.snippetData.forEach((snippet) => {
          if (data.id == snippet.id) {
            for (const key in data.content) {
              snippet[key] = data.content[key];
            }
          }
          this.childSnippets.toArray()[0].updateContent();
        });
      });
  }

  async getSnippetData(config: WidgetConfig[]) {
    if (
      config != null &&
      typeof this.configIndex != 'undefined' &&
      this.configIndex < config.length
    ) {
      this.snippetId = config[this.configIndex].config.filter.targetId;
      const current = this.config;
      const rows = await this.dataService.getSnippetViewerData(this.snippetId);
      if (this.config === current) this.snippetData = rows;
    }
  }

  ngOnDestroy(): void {
    //Called once, before the instance is destroyed.
    //Add 'implements OnDestroy' to the class.
    this.subscriptions.forEach((sub) => {
      sub.unsubscribe();
    });
    if (this.snippetSubscription != null) {
      this.snippetSubscription.unsubscribe();
    }
    if (this.notificationSubscription != null) {
      this.notificationSubscription.unsubscribe();
    }
  }
}

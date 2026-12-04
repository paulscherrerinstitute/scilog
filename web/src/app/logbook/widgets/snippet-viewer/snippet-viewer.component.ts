import {
  Component,
  effect,
  signal,
  input,
  untracked,
  QueryList,
  ViewChildren,
  ChangeDetectionStrategy,
} from '@angular/core';
import { Subscription, catchError, EMPTY } from 'rxjs';
import { ChangeStreamService } from '@shared/change-stream.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ViewsService } from '@shared/views.service';
import { Basesnippets } from '@model/basesnippets';
import { SnippetComponent } from '@shared/snippet/snippet.component';
import { SnippetViewerDataService } from '@shared/remote-data.service';
import { WidgetItemConfig } from '@model/config';

import { SnippetComponent as SnippetComponent_1 } from '../../core/snippet/snippet.component';

@Component({
  selector: 'app-snippet-viewer',
  templateUrl: './snippet-viewer.component.html',
  styleUrls: ['./snippet-viewer.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [SnippetComponent_1],
})
export class SnippetViewerComponent {
  readonly configIndex = input<number>();

  readonly snippetData = signal<Basesnippets[]>([]);

  @ViewChildren(SnippetComponent) childSnippets: QueryList<SnippetComponent>;

  constructor(
    private views: ViewsService,
    private dataService: SnippetViewerDataService,
    private logbookInfo: LogbookInfoService,
    private notificationService: ChangeStreamService,
  ) {
    effect((onCleanup) => {
      const config = this.views.widgets()?.[this.configIndex()]?.config;
      const logbookId = this.logbookInfo.currentLogbookInfo()?.id;
      if (!config || !logbookId) return;
      let active = true;
      const subscription = untracked(() => this.subscribeToSnippet(logbookId, config));
      onCleanup(() => {
        active = false;
        subscription.unsubscribe();
      });
      this.snippetData.set([]);
      const targetId = config.filter.targetId;
      if (targetId) {
        void this.dataService
          .getSnippetViewerData(targetId)
          .then((snippets) => {
            if (active) this.snippetData.set(snippets);
          })
          .catch((error) => {
            if (active) console.error('Could not load snippet', error);
          });
      }
    });
  }

  private subscribeToSnippet(logbookId: string, config: WidgetItemConfig): Subscription {
    return this.notificationService
      .getNotification(logbookId, config)
      .pipe(
        catchError((error) => {
          console.error('Snippet viewer notification stream failed', error);
          return EMPTY;
        }),
      )
      .subscribe((event) => {
        const snippet = this.snippetData().find(({ id }) => id === event.id);
        if (!snippet || !event.content) return;
        Object.assign(snippet, event.content);
        this.childSnippets?.first?.updateContent();
      });
  }
}

import { Component, Input, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { Subscription } from 'rxjs';
import { SnippetComponent } from '../../core/snippet/snippet.component';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-chat',
  templateUrl: './chat.component.html',
  styleUrls: ['./chat.component.scss'],
  imports: [SnippetComponent, MatIconButton, MatIcon],
})
export class ChatComponent implements OnDestroy {
  @Input()
  configIndex: number;

  protected draft = '';

  /** Whether leaving would discard an unsent message. */
  hasDraft(): boolean {
    return !!this.draft.trim();
  }

  array: any;

  subscriptions: Subscription[] = [];

  constructor() {}

  // ngOnInit(): void {

  // let params = new HttpParams();
  // params = params.set('filter', JSON.stringify({ "order": ["creationTime ASC"], "where": { "or": [{ "snippetType": "paragraph" }, { "snippetType": "image" }], "parentId": "5f5631c73f870c539a9549ad" }, "include": [{ "relation": "subsnippets" }] }));
  // console.log(params);
  // let headers = new HttpHeaders();
  // headers = headers.set('Content-Type', 'application/json; charset=utf-8');
  // this.subscriptions.push(this.http.get(this.serverSettings.getServerAddress() + 'basesnippets', { headers: headers, params: params }).subscribe(data => {
  //   console.log(data);
  //   this.array = JSON.parse(JSON.stringify(data));

  // }));
  // }

  ngOnDestroy(): void {
    this.subscriptions.forEach((subscription) => subscription.unsubscribe());
  }
}

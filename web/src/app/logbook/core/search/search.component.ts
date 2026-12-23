import {
  Component,
  Input,
  OnInit,
  Output,
  EventEmitter,
  ChangeDetectionStrategy,
  Injector,
  afterNextRender,
  inject,
  viewChild,
} from '@angular/core';
import { SearchScrollService } from 'src/app/core/search-scroll.service';
import { ScrollToElementService } from '../scroll-to-element.service';
import { WidgetItemConfig } from 'src/app/core/model/config';
import { animate, style, transition, trigger } from '@angular/animations';
import { Listbox, Option } from '@angular/aria/listbox';
import { Basesnippets } from '@model/basesnippets';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MatIcon } from '@angular/material/icon';
import { UiScrollModule } from 'ngx-ui-scroll';
import { SnippetComponent } from '../snippet/snippet.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-search',
  templateUrl: './search.component.html',
  styleUrls: ['./search.component.css'],
  animations: [
    trigger('spinner', [
      transition(':enter', [
        style({ opacity: 0 }),
        animate('1ms 0.2s ease-out', style({ opacity: 1 })),
      ]),
    ]),
  ],
  imports: [Listbox, Option, MatProgressSpinner, MatIcon, UiScrollModule, SnippetComponent],
})
export class SearchComponent implements OnInit {
  @Input()
  config: WidgetItemConfig;

  @Output() closed = new EventEmitter<void>();

  private readonly list = viewChild.required<Listbox<Basesnippets>>('list');
  private readonly injector = inject(Injector);
  private isPicked = false;

  constructor(
    public searchScrollService: SearchScrollService,
    private scrollToElementService: ScrollToElementService,
  ) {}

  async ngOnInit(): Promise<void> {
    this.searchScrollService.initialize(this.config);
  }

  /** Takes the keyboard to the results. */
  focus() {
    this.list().element.focus();
  }

  protected onKey() {
    afterNextRender(
      { read: () => this.list().scrollActiveItemIntoView() },
      { injector: this.injector },
    );
  }

  /** A click picks an entry twice, as an entry and as an item of the list. */
  protected pick(snippet?: Basesnippets) {
    if (snippet && !this.isPicked) this.selectedSnippet(snippet);
  }

  selectedSnippet($event) {
    this.isPicked = true;
    this.scrollToElementService.selectedItem = {
      event: $event,
      config: this.config,
    };
    this.closed.emit();
  }
}

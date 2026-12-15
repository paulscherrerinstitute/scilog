import { DashboardState } from '@shared/dashboard-state';
import { Optional, Component, Input, OnInit, Output, EventEmitter } from '@angular/core';
import { SearchScrollService } from 'src/app/core/search-scroll.service';
import { ScrollToElementService } from '../scroll-to-element.service';
import { WidgetItemConfig } from 'src/app/core/model/config';
import { animate, style, transition, trigger } from '@angular/animations';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MatIcon } from '@angular/material/icon';
import { UiScrollModule } from 'ngx-ui-scroll';
import { SnippetComponent } from '../snippet/snippet.component';

@Component({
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
  imports: [MatProgressSpinner, MatIcon, UiScrollModule, SnippetComponent],
})
export class SearchComponent implements OnInit {
  @Input() widgetId?: string;
  @Input()
  config: WidgetItemConfig;

  @Output() closed = new EventEmitter<void>();

  constructor(
    @Optional() private dashboard: DashboardState,
    public searchScrollService: SearchScrollService,
    private scrollToElementService: ScrollToElementService,
  ) {}

  async ngOnInit(): Promise<void> {
    this.searchScrollService.initialize(this.config);
  }

  protected get canJump(): boolean {
    return !this.dashboard || (this.dashboard.mounted() && !!this.widgetId);
  }

  selectedSnippet(event: { id?: string }): void {
    if (!this.canJump) return;
    const { config, widgetId } = this;
    if (widgetId && this.dashboard?.mounted()) {
      this.dashboard.selection.set({ id: widgetId, snippetId: event.id });
    } else this.scrollToElementService.select({ event, config });
    this.closed.emit();
  }
}

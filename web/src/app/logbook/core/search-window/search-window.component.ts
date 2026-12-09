import { tagConditions, tagModeLabels } from '@shared/tag-filter';
import {
  computed,
  model,
  Component,
  OnInit,
  Output,
  EventEmitter,
  Input,
  ElementRef,
  ViewChild,
  afterNextRender,
  OnDestroy,
} from '@angular/core';
import { WidgetConfig, WidgetItemConfig } from '@model/config';
import { Subscription } from 'rxjs';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { TagService } from '@shared/tag.service';
import { Hotkeys } from '@shared/hotkeys.service';
import { SearchScrollService } from 'src/app/core/search-scroll.service';
import { FormsModule } from '@angular/forms';
import { MatTooltip } from '@angular/material/tooltip';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { SearchComponent } from '../search/search.component';

@Component({
  selector: 'app-search-window',
  providers: [SearchScrollService],
  templateUrl: './search-window.component.html',
  styleUrls: ['./search-window.component.css'],
  imports: [FormsModule, MatTooltip, MatButton, MatIconButton, MatIcon, SearchComponent],
})
export class SearchWindowComponent implements OnInit, OnDestroy {
  @Input()
  configsArray: WidgetConfig[];

  /** The submitted term controls whether the results viewport is mounted. */
  readonly searched = model('');

  /** A search asked for from elsewhere, such as a tag on an entry. */
  @Input()
  query = '';

  /** The feed the request came from; its filter limits the results. */
  @Input()
  feed?: WidgetItemConfig;

  config: WidgetItemConfig;

  @Output() closed = new EventEmitter<void>();
  @Output() overviewSearch = new EventEmitter<string>();

  @ViewChild('searchSnippets') searchSnippets: ElementRef;

  _searchString: string = '';
  searchSnippetIndex: string = '';
  readonly tags = computed(() => {
    if (!this.logbookId) return [];
    const names = this.tagService.tags();
    return this._prepareTags(this._extractConfig() ?? {}, names.length ? names : ['alignment']);
  });
  _sample_user: string = '';
  subscriptions: Subscription[] = [];
  logbookId?: string;
  searchStringFromConfig = '';

  constructor(
    public userPreferences: UserPreferencesService,
    private logbookInfo: LogbookInfoService,
    private tagService: TagService,
    private hotkeys: Hotkeys,
    private searchScrollService: SearchScrollService,
  ) {
    afterNextRender({ read: () => this.searchSnippets.nativeElement.focus() });
  }

  ngOnInit(): void {
    this.searchString = this.searched();
    this.logbookId = this.logbookInfo?.logbookInfo?.id;
    if (this.logbookId && this.tagService.error()) this.tagService.retry();
    this._initialize_help();
    this.config = this._prepareConfig();

    this.subscriptions.push(
      this.hotkeys
        .addShortcut({ keys: 'esc', description: { label: 'Close search', group: 'General' } })
        .subscribe(() => {
          this.closeSearch();
        }),
    );
    this.subscriptions.push(
      this.hotkeys
        .addShortcut({ keys: 'enter', description: { label: 'Run the search', group: 'General' } })
        .subscribe(() => {
          this.submitSearch();
        }),
    );

    if (this.query) {
      this.searchString = this.query;
      this.submitSearch();
    }
  }

  /** Run the current query from the toolbar or keyboard shortcut. */
  submitSearch(): void {
    this.searched.set(this.searchString);
    if (this.logbookId) {
      this.searchScrollService.reset(this.searchString.trim());
      return;
    }
    this.overviewSearch.emit(this.searchString);
    this.closeSearch();
  }

  private _initialize_help(): void {
    this._sample_user = this.userPreferences.userInfo.username;
    if (typeof this._sample_user == 'undefined') {
      this._sample_user = 'p12345';
    }
  }

  reset() {
    this.searchString = '';
  }

  addToSearch(val: string) {
    let _stringParts = val.split(' ');
    _stringParts.forEach((subVal) => {
      if (!this.searchString?.split(/\s+/).includes(subVal)) {
        this.searchString = `${subVal} ${this.searchString ?? ''}`;
      }
    });
  }

  closeSearch() {
    this.reset();
    this.closed.emit();
  }

  set searchString(searchString: string) {
    this._searchString = searchString;
    if (!searchString) this.searched.set(searchString);
  }

  get searchString() {
    return this._searchString;
  }

  get defaultConfig(): WidgetItemConfig {
    return {
      filter: {
        targetId: this.logbookId,
      },
      general: {
        type: 'logbook',
        readonly: true,
      },
      view: {
        order: ['defaultOrder DESC'],
        hideMetadata: false,
        showSnippetHeader: false,
      },
    };
  }

  private _prepareConfig() {
    // Preserve widget constraints in the query, independent of user-entered #tags.
    const config = structuredClone(this._extractConfig() ?? this.defaultConfig);
    this.searchStringFromConfig = tagConditions(config.filter)
      .map(({ mode, tags }) => tagModeLabels[mode] + ' #' + tags.join(' #'))
      .join(' · ');
    return config;
  }

  private _prepareTags(config: Partial<WidgetItemConfig>, names: string[]): string[] {
    // A suggestion can be part of a match even when it cannot satisfy a whole group alone.
    const conditions = tagConditions(config.filter);
    const included = conditions.filter((rule) => rule.mode !== 'none').flatMap((rule) => rule.tags);
    const excluded = conditions.filter((rule) => rule.mode === 'none').flatMap((rule) => rule.tags);
    return names.filter(
      (name) => (!included.length || included.includes(name)) && !excluded.includes(name),
    );
  }

  protected get targetWidget() {
    const candidates = this.configsArray?.filter(
      ({ config }) =>
        config?.general?.type === 'logbook' && config.filter?.targetId === this.logbookId,
    );
    return (
      this.configsArray?.find(({ config }) => config === this.feed) ??
      candidates?.find((item) => item.config.general.title === 'Logbook view') ??
      candidates?.[0]
    );
  }

  private _extractConfig() {
    return this.targetWidget?.config;
  }

  ngOnDestroy(): void {
    //Called once, before the instance is destroyed.
    //Add 'implements OnDestroy' to the class.
    this.subscriptions.forEach((sub) => {
      sub.unsubscribe();
    });
  }
}

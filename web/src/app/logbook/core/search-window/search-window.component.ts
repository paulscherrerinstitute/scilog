import {
  Component,
  OnInit,
  Output,
  EventEmitter,
  Input,
  ElementRef,
  ViewChild,
  afterNextRender,
  OnDestroy,
  ChangeDetectionStrategy,
  computed,
  effect,
  signal,
  viewChild,
} from '@angular/core';
import { WidgetConfig, WidgetItemConfig } from '@model/config';
import { Subscription } from 'rxjs';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { TagService } from '@shared/tag.service';
import { Hotkeys } from '@shared/hotkeys.service';
import { SearchScrollService } from 'src/app/core/search-scroll.service';
import { Combobox, ComboboxPopup, ComboboxWidget } from '@angular/aria/combobox';
import { Listbox, Option } from '@angular/aria/listbox';
import { MatTooltip } from '@angular/material/tooltip';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { SearchComponent } from '../search/search.component';

/** A tag or an author at the end of what is typed, with or without a minus in front. */
const UNFINISHED = /(?:^|\s)(-?)([#@])(\S*)$/;
const MOST_SUGGESTIONS = 6;

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-search-window',
  templateUrl: './search-window.component.html',
  styleUrls: ['./search-window.component.css'],
  imports: [
    Combobox,
    ComboboxPopup,
    ComboboxWidget,
    Listbox,
    Option,
    MatTooltip,
    MatButton,
    MatIconButton,
    MatIcon,
    SearchComponent,
  ],
})
export class SearchWindowComponent implements OnInit, OnDestroy {
  @Input()
  configsArray: WidgetConfig[];

  @Input()
  searched: string;

  /** Something to look for right away, handed over by whoever asked for the search. */
  @Input()
  query = '';

  config: WidgetItemConfig;

  @Output() closed = new EventEmitter<void>();
  @Output() overviewSearch = new EventEmitter<string>();

  @ViewChild('searchSnippets') searchSnippets: ElementRef;
  @ViewChild(SearchComponent) private results?: SearchComponent;
  private readonly box = viewChild.required(Combobox);

  /** What is in front of the caret. */
  private readonly typed = signal('');
  protected readonly suggestions = computed(() => this.suggestionsFor(this.typed()));
  /** The key that is down was meant for the suggestions; the search does not act on it as well. */
  private keyTaken = false;

  _searchString: string = '';
  searchSnippetIndex: string = '';
  tags: string[] = [];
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
    // The field opens its list on every key; there is one only if there is something to suggest.
    effect(() => {
      const { expanded } = this.box();
      if (expanded() && !this.suggestions().length) expanded.set(false);
    });
  }

  async ngOnInit(): Promise<void> {
    this.searchString = this.searched;
    this.logbookId = this.logbookInfo?.logbookInfo?.id;
    await this._initialize_help();
    this.config = this._prepareConfig();

    this.subscriptions.push(
      this.hotkeys
        .addShortcut({ keys: 'esc', description: { label: 'Close search', group: 'General' } })
        .subscribe(() => {
          if (this.isKeyTaken()) return;
          this.closeSearch();
        }),
    );
    this.subscriptions.push(
      this.hotkeys
        .addShortcut({ keys: 'enter', description: { label: 'Run the search', group: 'General' } })
        .subscribe(() => {
          if (this.isKeyTaken()) return;
          this.submitSearch();
        }),
    );

    if (this.query) {
      this.searchString = this.query;
      this.submitSearch();
    }
  }

  protected onType(text: string) {
    this.searchString = text;
    this.typed.set(text.slice(0, this.searchSnippets.nativeElement.selectionStart ?? text.length));
  }

  protected onKey(event: KeyboardEvent) {
    const suggesting = this.suggestions().length > 0;
    this.keyTaken = suggesting && (event.key === 'Enter' || event.key === 'Escape');
    if (suggesting) {
      if (event.key === 'Escape') this.typed.set('');
    } else if (event.key === 'ArrowDown' && this.results) {
      event.preventDefault();
      this.results.focus();
    }
  }

  /** Shortcuts come when a key goes up again. */
  private isKeyTaken() {
    const taken = this.keyTaken;
    this.keyTaken = false;
    return taken;
  }

  /** Completes the tag or the author being typed. */
  protected pick(suggestion?: string) {
    if (!suggestion) return;
    const before = this.typed();
    const start = before.replace(UNFINISHED, (found) => (/^\s/.test(found) ? found[0] : ''));
    const rest = (this.searchString ?? '').slice(before.length).trimStart();
    const completed = `${start}${suggestion} `;
    this.searchString = completed + rest;
    this.typed.set('');
    const input: HTMLInputElement = this.searchSnippets.nativeElement;
    input.value = this.searchString;
    input.setSelectionRange(completed.length, completed.length);
    input.focus();
  }

  private suggestionsFor(text: string): string[] {
    const [, minus, sign, start] = UNFINISHED.exec(text) ?? [];
    if (!sign || !this.logbookId) return [];
    const names = sign === '#' ? (this.tags ?? []) : [this._sample_user];
    const wanted = start.toLowerCase();
    if (names.some((name) => name.toLowerCase() === wanted)) return [];
    return names
      .filter((name) => name.toLowerCase().includes(wanted))
      .sort(
        (a, b) =>
          Number(b.toLowerCase().startsWith(wanted)) - Number(a.toLowerCase().startsWith(wanted)),
      )
      .slice(0, MOST_SUGGESTIONS)
      .map((name) => minus + sign + name);
  }

  submitSearch() {
    this.searched = this.searchString;
    if (this.logbookId) {
      this.searchScrollService.reset(this.concatSearchStrings());
      return;
    }
    this.overviewSearch.emit(this.searchString);
    this.closeSearch();
  }

  private concatSearchStrings(): string {
    return `${this.searchString} ${this.searchStringFromConfig}`.trim();
  }

  private async _initialize_help() {
    this._sample_user = this.userPreferences.userInfo.username;
    if (typeof this._sample_user == 'undefined') {
      this._sample_user = 'p12345';
    }
    if (!this.logbookId) return;
    this.tags = await this.tagService?.getTags();
    if (this.tags?.length === 0) {
      this.tags = ['alignment'];
    }
  }

  reset() {
    this.searchString = '';
  }

  addToSearch(val: string) {
    let _stringParts = val.split(' ');
    _stringParts.forEach((subVal) => {
      if (!this.searchString?.includes(subVal)) {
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
    if (!searchString) this.searched = searchString;
  }

  get searchString() {
    return this._searchString;
  }

  get defaultConfig() {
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
    const config = JSON.parse(JSON.stringify(this._extractConfig() ?? this.defaultConfig));
    if (!config?.filter?.tags && !config?.filter?.excludeTags) return config;
    this._prepareTags(config);
    this.searchStringFromConfig = this.composeSearchString(config.filter);
    return config;
  }

  private _prepareTags(config: Partial<WidgetItemConfig>) {
    if (config.filter?.tags?.length > 0)
      this.tags = this.tags.filter((tag) => config.filter.tags.includes(tag));
    if (config.filter?.excludeTags?.length > 0)
      this.tags = this.tags.filter((tag) => !config.filter.excludeTags.includes(tag));
  }

  private _extractConfig() {
    return this.configsArray?.filter?.(
      (configItem) =>
        configItem?.config?.filter?.targetId === this.logbookId &&
        configItem?.config?.general?.type === 'logbook' &&
        configItem?.config?.general?.title === 'Logbook view',
    )?.[0]?.config;
  }

  private tagsToString(configFilter: WidgetItemConfig['filter'], tagKey: string, prefix: string) {
    const tagsString = `${configFilter?.[tagKey]?.length > 0 ? `${prefix}` + configFilter?.[tagKey].join(` ${prefix}`) : ''}`;
    delete configFilter[tagKey];
    return tagsString;
  }

  private composeSearchString(configFilter: WidgetItemConfig['filter']) {
    return `${this.tagsToString(configFilter, 'excludeTags', '-#')} ${this.tagsToString(configFilter, 'tags', '#')}`.trim();
  }

  ngOnDestroy(): void {
    //Called once, before the instance is destroyed.
    //Add 'implements OnDestroy' to the class.
    this.subscriptions.forEach((sub) => {
      sub.unsubscribe();
    });
  }
}

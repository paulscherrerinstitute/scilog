import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  MatAutocomplete,
  MatAutocompleteOrigin,
  MatAutocompleteSelectedEvent,
  MatAutocompleteTrigger,
} from '@angular/material/autocomplete';
import { MatOptgroup, MatOption } from '@angular/material/core';
import { MatIcon } from '@angular/material/icon';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { TagService } from '@shared/tag.service';
import { localPart } from '../format/people';
import { FeedFilterService } from './feed-filter.service';

type Suggestion = { kind: 'tag' | 'author'; value: string; label: string };

const TYPING_PAUSE_MS = 300;
const OFFERED = 6;

@Component({
  selector: 'app-feed-filter-field',
  templateUrl: './feed-filter-field.component.html',
  styleUrl: './feed-filter-field.component.scss',
  imports: [
    MatAutocomplete,
    MatAutocompleteOrigin,
    MatAutocompleteTrigger,
    MatOptgroup,
    MatOption,
    MatIcon,
  ],
})
export class FeedFilterFieldComponent {
  readonly logbookId = input<string | null>(null);
  readonly compact = input(false);
  readonly left = output<void>();

  private readonly feedFilter = inject(FeedFilterService);
  private readonly tagService = inject(TagService);
  private readonly dataService = inject(LogbookItemDataService);
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private typingTimer?: ReturnType<typeof setTimeout>;
  private offeredFor: string | null = null;

  protected readonly written = signal('');
  private readonly tags = signal<string[]>([]);
  private readonly authors = signal<string[]>([]);
  private readonly lastWord = computed(() => /\S*$/.exec(this.written())[0]);
  protected readonly picking = computed(() => /^[#@]/.test(this.lastWord()));

  protected readonly offeredTags = computed(() =>
    this.offer('#', this.tags(), this.feedFilter.filter().tags).map((value): Suggestion => ({
      kind: 'tag',
      value,
      label: value,
    })),
  );
  protected readonly offeredAuthors = computed(() =>
    this.offer('@', this.authors(), this.feedFilter.filter().authors).map((value): Suggestion => ({
      kind: 'author',
      value,
      label: localPart(value),
    })),
  );

  constructor() {
    effect(() => {
      const { text } = this.feedFilter.filter();
      untracked(() => {
        if (!text && this.wordsIn(this.written())) this.write('');
      });
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.typingTimer));
  }

  focus() {
    this.field().nativeElement.focus();
    this.field().nativeElement.select();
  }

  protected onFocus() {
    void this.loadOffers();
  }

  protected onBlur() {
    if (!this.written()) this.left.emit();
  }

  protected onInput(text: string) {
    this.written.set(text);
    clearTimeout(this.typingTimer);
    this.typingTimer = setTimeout(() => this.apply(), TYPING_PAUSE_MS);
  }

  protected onEnter() {
    this.apply();
  }

  protected pick(event: MatAutocompleteSelectedEvent) {
    const { kind, value } = event.option.value as Suggestion;
    this.write(this.written().replace(/\S*$/, ''));
    this.apply();
    if (kind === 'tag') this.feedFilter.addTag(value);
    else this.feedFilter.addAuthor(value);
  }

  protected empty() {
    this.write('');
    this.apply();
  }

  protected readonly keepWritten = () => this.written();

  private write(text: string) {
    this.written.set(text);
    this.field().nativeElement.value = text;
  }

  private apply() {
    clearTimeout(this.typingTimer);
    this.feedFilter.setText(this.wordsIn(this.written()));
  }

  private wordsIn(text: string): string {
    return text
      .split(/\s+/)
      .filter((word) => word && !/^[#@]/.test(word))
      .join(' ');
  }

  private offer(sign: '#' | '@', all: string[], taken: string[]): string[] {
    const word = this.lastWord();
    if (/^[#@]/.test(word) && word[0] !== sign) return [];
    const wanted = word.replace(/^[#@]/, '').toLowerCase();
    return all
      .filter((value) => !taken.includes(value) && value.toLowerCase().includes(wanted))
      .slice(0, OFFERED);
  }

  private async loadOffers() {
    const id = this.logbookId();
    if (!id || id === this.offeredFor) return;
    this.offeredFor = id;
    try {
      const [, authors] = await Promise.all([
        this.tagService.updateTags(),
        this.dataService.getAuthors(id),
      ]);
      const tags = await this.tagService.getTags();
      if (this.offeredFor !== id) return;
      this.tags.set([...tags]);
      this.authors.set(authors);
    } catch (error) {
      this.offeredFor = null;
      console.error('Failed to load what the filter offers', error);
    }
  }
}

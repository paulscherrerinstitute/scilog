import { computed, Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';

export interface FeedFilter {
  tags: string[];
  authors: string[];
  text: string;
}

const NO_FILTER: FeedFilter = { tags: [], authors: [], text: '' };

export function filterWords(text: string | null | undefined): string[] {
  return (text ?? '').split(/\s+/).filter(Boolean);
}

@Injectable({ providedIn: 'root' })
export class FeedFilterService {
  private readonly state = signal<FeedFilter>(NO_FILTER);
  private readonly changes = new Subject<void>();
  private logbookId: string | null = null;

  readonly filter = this.state.asReadonly();
  readonly active = computed(() => {
    const { tags, authors, text } = this.state();
    return tags.length > 0 || authors.length > 0 || filterWords(text).length > 0;
  });
  readonly changed$ = this.changes.asObservable();

  openLogbook(id: string | null) {
    if (id === this.logbookId) return;
    this.logbookId = id;
    this.clear();
  }

  addTag(tag: string) {
    const { tags } = this.state();
    if (!tags.includes(tag)) this.set({ tags: [...tags, tag] });
  }

  removeTag(tag: string) {
    this.set({ tags: this.state().tags.filter((kept) => kept !== tag) });
  }

  addAuthor(author: string) {
    const { authors } = this.state();
    if (!authors.includes(author)) this.set({ authors: [...authors, author] });
  }

  removeAuthor(author: string) {
    this.set({ authors: this.state().authors.filter((kept) => kept !== author) });
  }

  setText(text: string) {
    if (text.trim() !== this.state().text) this.set({ text: text.trim() });
  }

  clear() {
    if (this.active()) this.set(NO_FILTER);
  }

  private set(change: Partial<FeedFilter>) {
    this.state.set({ ...this.state(), ...change });
    this.changes.next();
  }
}

import { computed, Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { WidgetItemConfig } from '@model/config';

@Injectable()
export class FeedTagFilter {
  private readonly picked = signal<readonly string[]>([]);
  readonly tags = this.picked.asReadonly();
  readonly active = computed(() => this.picked().length > 0);
  /** Emits after each change, with the entry whose tag was picked. */
  readonly changed = new Subject<string | undefined>();

  add(tag: string, entryId?: string): void {
    if (!this.picked().includes(tag)) this.set([...this.picked(), tag], entryId);
  }

  remove(tag: string): void {
    if (this.picked().includes(tag)) this.set(this.picked().filter((kept) => kept !== tag));
  }

  clear(): void {
    if (this.active()) this.set([]);
  }

  reset(): void {
    this.picked.set([]);
  }

  private set(tags: readonly string[], entryId?: string): void {
    this.picked.set(tags);
    this.changed.next(entryId);
  }
}

/** The view narrowed to the entries with every picked tag. Each entry keeps its comments. */
export function withTags(config: WidgetItemConfig, tags: readonly string[]): WidgetItemConfig {
  if (!config || !tags.length) return config;
  return { ...config, filter: { ...config.filter, entryTags: [...tags] } };
}

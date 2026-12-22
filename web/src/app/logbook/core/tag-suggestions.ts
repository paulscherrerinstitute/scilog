import { computed, inject, Injectable } from '@angular/core';
import { TagService } from './tag.service';
import { TasksService } from './tasks.service';

/** "#beamline" and "beamline" name the same tag. Tags are stored without the "#". */
export function tagName(typed: string): string {
  return (typed ?? '').replace(/^[\s#]+/, '').trimEnd();
}

/** Tags starting with the typed text, an exact match first and otherwise in the given order. */
export function matchingTags(names: readonly string[], typed: string): string[] {
  const query = tagName(typed);
  const prefix = query.toLocaleLowerCase();
  const rank = (name: string) => {
    if (name === query) return 0;
    return name.toLocaleLowerCase() === prefix ? 1 : 2;
  };
  return names
    .filter((name) => tagName(name).toLocaleLowerCase().startsWith(prefix))
    .sort((a, b) => rank(a) - rank(b));
}

/** The tags of the current logbook, suggested for both entries and tasks. */
@Injectable({ providedIn: 'root' })
export class TagSuggestions {
  private readonly entries = inject(TagService);
  private readonly tasks = inject(TasksService);

  /** Most used first. TagService does not see subtasks or tasks in a section, so add them last. */
  readonly names = computed(() => [...new Set([...this.entries.tags(), ...this.tasks.tags()])]);
}

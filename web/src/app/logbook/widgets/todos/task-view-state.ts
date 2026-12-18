import { Injectable, WritableSignal, computed, signal } from '@angular/core';
import { TaskIndex } from '../../core/task/task-index';
import {
  TaskDisplay,
  defaultTaskDisplay,
  restoreTaskDisplay,
  hasTaskCriteria,
} from '../../core/task/task-display';

function savedIds(value: unknown): Set<string> {
  return new Set(Array.isArray(value) ? value.filter((id) => typeof id === 'string') : []);
}

@Injectable()
export class TaskViewState {
  private storageKey?: string;
  readonly display = signal(defaultTaskDisplay());
  readonly showCompleted = signal(true);
  readonly expanded = signal(new Set<string>());
  readonly collapsedSections = signal(new Set<string>());
  readonly filteredCollapsed = signal(new Set<string>());
  readonly hasCriteria = computed(() => hasTaskCriteria(this.display()));
  readonly computedGroups = computed(() => this.display().groupBy !== 'section');
  readonly manualOrder = computed(
    () => !this.computedGroups() && this.display().sortBy === 'manual',
  );
  readonly customDisplay = computed(() => this.hasCriteria() || !this.manualOrder());

  changeDisplay(patch: Partial<TaskDisplay>) {
    this.display.update((current) => restoreTaskDisplay({ ...current, ...patch }));
    this.saveView();
  }

  resetDisplay() {
    this.display.set(defaultTaskDisplay());
    this.saveView();
  }

  manualView() {
    this.changeDisplay({ groupBy: 'section', sortBy: 'manual', direction: 'asc' });
  }

  selectTag(tag: string) {
    const tags = this.display().tags;
    this.changeDisplay({
      tags: tags.includes(tag) ? tags.filter((item) => item !== tag) : [...tags, tag],
    });
  }

  toggleSection(id: string) {
    this.setMembership(this.collapsedSections, id, !this.collapsedSections().has(id));
    this.saveView();
  }

  toggleCompleted() {
    this.showCompleted.update((value) => !value);
    this.filteredCollapsed.set(new Set());
    this.saveView();
  }

  setExpanded(id: string, expanded: boolean) {
    this.setMembership(this.expanded, id, expanded);
    this.setMembership(this.filteredCollapsed, id, !expanded);
    this.saveView();
  }

  revealParent(id: string) {
    this.setMembership(this.expanded, id, true);
    this.setMembership(this.collapsedSections, id, false);
    this.saveView();
  }

  forgetTask(id: string) {
    this.setMembership(this.expanded, id, false);
    this.setMembership(this.filteredCollapsed, id, false);
    this.setMembership(this.collapsedSections, id, false);
    this.saveView();
  }

  expandAncestors(id: string, { byId }: TaskIndex) {
    let parent = byId.get(id)?.parentId;
    const seen = new Set<string>();
    while (parent && byId.has(parent) && !seen.has(parent)) {
      seen.add(parent);
      this.setMembership(this.collapsedSections, parent, false);
      this.setMembership(this.filteredCollapsed, parent, false);
      this.setMembership(this.expanded, parent, true);
      parent = byId.get(parent).parentId;
    }

    this.saveView();
  }

  private setMembership(ids: WritableSignal<Set<string>>, id: string, include: boolean) {
    if (ids().has(id) === include) return;
    const next = new Set(ids());
    if (include) next.add(id);
    else next.delete(id);
    ids.set(next);
  }

  restore(bookId: string | undefined, widgetId: string) {
    this.storageKey = bookId ? `scilog.tasks.${bookId}.${widgetId}` : undefined;
    let saved:
      | {
          expanded?: unknown;
          collapsedSections?: unknown;
          showCompleted?: unknown;
          display?: unknown;
        }
      | undefined;
    try {
      if (this.storageKey) saved = JSON.parse(localStorage.getItem(this.storageKey) ?? '{}');
    } catch {
      // Invalid or unavailable storage falls back to the default view.
    }

    this.expanded.set(savedIds(saved?.expanded));
    this.collapsedSections.set(savedIds(saved?.collapsedSections));
    this.filteredCollapsed.set(new Set());
    this.showCompleted.set(saved?.showCompleted !== false);
    this.display.set(restoreTaskDisplay(saved?.display));
  }

  private saveView() {
    if (!this.storageKey) return;
    try {
      localStorage.setItem(
        this.storageKey,
        JSON.stringify({
          expanded: [...this.expanded()],
          collapsedSections: [...this.collapsedSections()],
          showCompleted: this.showCompleted(),
          display: this.display(),
        }),
      );
    } catch {
      /* Storage may be disabled; the widget still works for this visit. */
    }
  }
}

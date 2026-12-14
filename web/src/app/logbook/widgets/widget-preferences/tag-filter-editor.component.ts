import { Component, computed, inject, input, model } from '@angular/core';
import { DatePipe } from '@angular/common';
import { rxResource } from '@angular/core/rxjs-interop';
import { COMMA, ENTER, SPACE } from '@angular/cdk/keycodes';
import { MatButton, MatIconButton } from '@angular/material/button';
import {
  MatChipGrid,
  MatChipInput,
  MatChipInputEvent,
  MatChipRemove,
  MatChipRow,
} from '@angular/material/chips';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatSelect, MatOption } from '@angular/material/select';
import { switchMap, timer } from 'rxjs';
import { TagCondition } from '@model/config';
import { Logbooks } from '@model/logbooks';
import { tagConditions, tagModeLabels } from '@shared/tag-filter';
import { WidgetPreferencesDataService } from '@shared/remote-data.service';

@Component({
  selector: 'app-tag-filter-editor',
  templateUrl: './tag-filter-editor.component.html',
  styleUrl: './tag-filter-editor.component.scss',
  imports: [
    DatePipe,
    MatButton,
    MatIconButton,
    MatChipGrid,
    MatChipInput,
    MatChipRemove,
    MatChipRow,
    MatFormField,
    MatLabel,
    MatIcon,
    MatSelect,
    MatOption,
  ],
})
export class TagFilterEditorComponent {
  readonly rules = model.required<TagCondition[]>();
  readonly targetId = input.required<string>();
  readonly additional = input.required<Logbooks[]>();
  readonly descending = input.required<boolean>();
  protected readonly modes = Object.entries(tagModeLabels);
  protected readonly separators = [ENTER, COMMA, SPACE];
  private readonly data = inject(WidgetPreferencesDataService);

  // The existing logbook picker mutates its array. Only refresh for changed IDs.
  private readonly additionalIds = computed(() => this.additional().map((book) => book.id), {
    equal: (a, b) => a.length === b.length && a.every((id, i) => id === b[i]),
  });

  protected readonly preview = rxResource({
    params: () => {
      const targetId = this.targetId();
      if (!targetId) return undefined;
      return {
        general: { type: 'logbook' },
        filter: {
          targetId,
          additionalLogbooks: this.additionalIds(),
          tagConditions: tagConditions({ tagConditions: this.rules() }),
        },
        view: { order: [this.descending() ? 'defaultOrder DESC' : 'defaultOrder ASC'] },
      };
    },
    stream: ({ params }) => timer(250).pipe(switchMap(() => this.data.previewEntries$(params))),
  });

  protected addRule(): void {
    this.rules.update((rows) => [...rows, { mode: 'any', tags: [] }]);
  }

  protected removeRule(index: number): void {
    this.rules.update((rows) => rows.filter((_, i) => i !== index));
  }

  protected update(index: number, patch: Partial<TagCondition>): void {
    this.rules.update((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  protected addTags(index: number, event: MatChipInputEvent): void {
    const names = event.value.split(/[\s,]+/).filter(Boolean);
    if (names.length)
      this.update(index, { tags: [...new Set([...this.rules()[index].tags, ...names])] });
    event.chipInput.clear();
  }

  protected removeTag(index: number, name: string): void {
    this.update(index, { tags: this.rules()[index].tags.filter((tag) => tag !== name) });
  }
}

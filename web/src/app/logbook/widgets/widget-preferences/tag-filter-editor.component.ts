import { Component, model } from '@angular/core';
import { COMMA, ENTER, SPACE } from '@angular/cdk/keycodes';
import { MatButton, MatIconButton } from '@angular/material/button';
import {
  MatChipGrid,
  MatChipInput,
  MatChipInputEvent,
  MatChipRemove,
  MatChipRow,
} from '@angular/material/chips';
import { MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatSelect, MatOption } from '@angular/material/select';
import { TagCondition } from '@model/config';
import { MAX_EXACTLY_ONE_TAGS, tagModeLabels } from '@shared/tag-filter';

@Component({
  selector: 'app-tag-filter-editor',
  templateUrl: './tag-filter-editor.component.html',
  styleUrl: './tag-filter-editor.component.scss',
  imports: [
    MatButton,
    MatIconButton,
    MatChipGrid,
    MatChipInput,
    MatChipRemove,
    MatChipRow,
    MatFormField,
    MatHint,
    MatLabel,
    MatIcon,
    MatSelect,
    MatOption,
  ],
})
export class TagFilterEditorComponent {
  readonly rules = model.required<TagCondition[]>();
  protected readonly maxExactlyOneTags = MAX_EXACTLY_ONE_TAGS;
  protected readonly modes = Object.entries(tagModeLabels);
  protected readonly separators = [ENTER, COMMA, SPACE];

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

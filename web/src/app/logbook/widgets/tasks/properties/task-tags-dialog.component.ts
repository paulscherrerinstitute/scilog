import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { tagName } from '@shared/tag-suggestions';

export interface TaskTagChoices {
  selected: string[];
  available: string[];
}

@Component({
  selector: 'app-task-tags-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    MatDialogModule,
    MatButtonModule,
    MatCheckbox,
    MatFormFieldModule,
    MatInputModule,
  ],
  template: `
    <h2 mat-dialog-title>Tags</h2>
    <mat-dialog-content>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Find or create a tag</mat-label>
        <input matInput [(ngModel)]="search" (keydown.enter)="add()" />
        <mat-hint>Type # in the task title to add a tag.</mat-hint>
      </mat-form-field>
      @if (canAdd()) {
        <button mat-button (click)="add()">Add “{{ name() }}”</button>
      }
      @for (tag of choices(); track tag) {
        <mat-checkbox [checked]="selected().includes(tag)" (change)="toggle(tag, $event.checked)">
          {{ tag }}
        </mat-checkbox>
      }
    </mat-dialog-content>
    <mat-dialog-actions>
      <button mat-button [mat-dialog-close]="undefined">Cancel</button>
      <button mat-flat-button [mat-dialog-close]="selected()">Apply</button>
    </mat-dialog-actions>
  `,
  styles: `
    mat-form-field {
      display: block;
      margin: 6px 0;
    }
    mat-checkbox {
      display: flex;
      overflow-wrap: anywhere;
    }
    mat-dialog-content button {
      height: auto;
      min-height: 36px;
      overflow-wrap: anywhere;
    }
  `,
})
export class TaskTagsDialogComponent {
  private readonly data = inject<TaskTagChoices>(MAT_DIALOG_DATA);
  readonly selected = signal(this.data.selected);
  readonly search = signal('');
  protected readonly name = computed(() => tagName(this.search()));
  private readonly available = signal([
    ...new Set([...this.data.selected, ...this.data.available]),
  ]);
  readonly choices = computed(() =>
    this.available().filter((tag) =>
      tag.toLocaleLowerCase().includes(this.name().toLocaleLowerCase()),
    ),
  );
  readonly canAdd = computed(() => this.name() && !this.available().includes(this.name()));

  toggle(tag: string, checked: boolean) {
    this.selected.update((tags) =>
      checked ? [...tags, tag] : tags.filter((value) => value !== tag),
    );
  }

  add() {
    const tag = this.name();
    if (!tag) return;
    if (this.canAdd()) this.available.update((tags) => [tag, ...tags]);
    if (!this.selected().includes(tag)) this.toggle(tag, true);
    this.search.set('');
  }
}

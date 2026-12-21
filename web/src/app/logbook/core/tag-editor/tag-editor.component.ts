import {
  ChangeDetectorRef,
  inject,
  computed,
  Component,
  EventEmitter,
  Input,
  input,
  effect,
  signal,
  Output,
  ViewChild,
  ElementRef,
  SimpleChange,
  OnChanges,
} from '@angular/core';
import {
  MatChipEditedEvent,
  MatChipInputEvent,
  MatChipGrid,
  MatChipRow,
  MatChipRemove,
  MatChipInput,
} from '@angular/material/chips';
import { Tags } from '@model/metadata';
import { COMMA, ENTER, SPACE } from '@angular/cdk/keycodes';
import { TagService } from '../tag.service';
import { UntypedFormControl, ReactiveFormsModule } from '@angular/forms';
import {
  MatAutocompleteSelectedEvent,
  MatAutocompleteTrigger,
  MatAutocomplete,
} from '@angular/material/autocomplete';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { WidgetItemConfig } from '@model/config';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';

import { MatOption } from '@angular/material/select';

@Component({
  selector: 'app-tag-editor',
  templateUrl: './tag-editor.component.html',
  styleUrls: ['./tag-editor.component.scss'],
  imports: [
    MatTooltip,
    MatIcon,
    MatChipGrid,
    MatChipRow,
    MatChipRemove,
    MatAutocompleteTrigger,
    MatChipInput,
    ReactiveFormsModule,
    MatAutocomplete,
    MatOption,
  ],
})
export class TagEditorComponent implements OnChanges {
  @Input()
  tagIn: string[] = [];

  readonly config = input<WidgetItemConfig>();
  readonly allowAutoReuse = input(true);
  protected readonly syncing = computed(() => this.allowAutoReuse() && this.tagService.autoReuse());
  protected readonly reuseHint = computed(() => {
    if (!this.allowAutoReuse()) return 'Use the tags of the last entry';
    return this.syncing()
      ? 'Automatic tag reuse is on. Click to turn it off.'
      : 'Click to reuse the last entry’s tags. Double-click or press Shift+Enter to keep reusing tags.';
  });

  tag: Tags[] = [];
  readonly separatorKeysCodes: number[] = [ENTER, COMMA, SPACE];
  tagsCtrl = new UntypedFormControl();
  private readonly query = toSignal(this.tagsCtrl.valueChanges);
  readonly filteredTags = computed(() => {
    const query = this.query();
    const prefix = (typeof query === 'string' ? query : (query?.name ?? '')).toLowerCase();
    return this.stringsToTags(
      this.tagService.tags().filter((name) => name.toLowerCase().startsWith(prefix)),
    );
  });
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly requested = signal<WidgetItemConfig | undefined>(undefined);
  protected readonly lastTags = rxResource({
    params: this.requested,
    stream: ({ params }) => this.tagService.getLastTags$(params),
  });

  @ViewChild('tagInput') tagInput: ElementRef<HTMLInputElement>;

  @Output() tagsUpdate = new EventEmitter<string[]>();

  constructor(protected readonly tagService: TagService) {
    effect(() => {
      if (!this.lastTags.hasValue()) return;
      this.tag = this.stringsToTags(this.lastTags.value());
      this.changeDetector.markForCheck();
      this.publishTags(false);
    });
  }

  private publishTags(edited = true): void {
    if (edited) this.tagsCtrl.markAsDirty();
    // A draft change supersedes a pending suggestion from the last entry.
    this.requested.set(undefined);
    this.tagsUpdate.emit(this.tagsToStrings(this.tag));
  }

  protected touch = false;
  private lastTap = -Infinity;

  protected reuse(event: MouseEvent | KeyboardEvent): void {
    if (event instanceof KeyboardEvent) {
      event.preventDefault();
      if (event.repeat) return;
    }
    // Some touch browsers send two single clicks for a double tap.
    const tap = this.touch && event.detail > 0;
    const twice = event.detail === 2 || (tap && event.timeStamp - this.lastTap < 400);
    this.lastTap = tap && !twice && !this.syncing() ? event.timeStamp : -Infinity;
    if (this.syncing()) {
      this.tagService.autoReuse.set(false);
      this.requested.set(undefined);
      return;
    }
    if (this.allowAutoReuse() && (twice || event instanceof KeyboardEvent)) {
      this.tagService.autoReuse.set(true);
    }
    // The first click of a double-click already requested the tags.
    if (!twice) this.syncWithLastEntry();
  }

  protected cancelPendingReuse(): void {
    this.requested.set(undefined);
  }

  startNextEntry(): void {
    this.requested.set(undefined);
    this.lastTap = -Infinity;
    this.tagsCtrl.markAsPristine();
    if (!this.syncing()) this.tag = [];
    this.changeDetector.markForCheck();
  }

  syncWithLastEntry(): void {
    if (this.lastTags.error()) this.lastTags.reload();
    else this.requested.set(this.config());
  }

  private sanitizeTag(value: string): string {
    return (value ?? '').replace(/[\s,]+/g, '');
  }

  addTag(event: MatChipInputEvent): void {
    const name = this.sanitizeTag(event.value);

    if (name && !this.tag.some((tag) => tag.name === name)) {
      this.tag.push({ name });
      this.publishTags();
    }

    if (event.input) {
      event.input.value = '';
    }
    this.tagsCtrl.setValue(null);
  }

  edit(tagItem: Tags, event: MatChipEditedEvent): void {
    const name = this.sanitizeTag(event.value);

    if (!name) {
      this.remove(tagItem);
      return;
    }

    if (this.tag.some((tag) => tag !== tagItem && tag.name === name)) {
      return;
    }

    if (tagItem.name === name) return;

    tagItem.name = name;
    this.publishTags();
  }

  addTyped(): void {
    const input = this.tagInput?.nativeElement;
    if (input?.value.trim()) this.addTag({ input, value: input.value } as MatChipInputEvent);
  }

  remove(tag: Tags): void {
    const index = this.tag.indexOf(tag);

    if (index >= 0) {
      this.tag.splice(index, 1);
    }
    this.publishTags();
  }

  tagsToStrings(tagsIn: Tags[]): string[] {
    let out: string[] = [];
    tagsIn.forEach((data) => {
      out.push(data.name);
    });
    return out;
  }

  stringsToTags(stringsIn: string[]): Tags[] {
    let tags: Tags[] = [];
    stringsIn.forEach((data) => {
      let newTag: Tags = {
        name: data,
      };
      tags.push(newTag);
    });
    return tags;
  }

  selectedTags(event: MatAutocompleteSelectedEvent): void {
    let tagEntry = this.tag.find((tag: Tags) => {
      return tag.name == event.option.viewValue;
    });
    if (typeof tagEntry == 'undefined') {
      let newTag = this.stringsToTags(Array(event.option.viewValue));
      this.tag.push(newTag[0]);
    }
    this.tagInput.nativeElement.value = '';
    this.tagsCtrl.setValue(null);
    this.publishTags();
  }

  ngOnChanges(changes: { [key: string]: SimpleChange }): void {
    const config = changes.config;
    if (
      config &&
      (config.firstChange ||
        config.previousValue?.filter.targetId !== this.config()?.filter.targetId)
    ) {
      this.lastTap = -Infinity;
      this.tagsCtrl.reset();
      this.tag = [];
      this.requested.set(this.syncing() && !this.tagIn.length ? this.config() : undefined);
    }
    if (!changes.tagIn) return;
    if (!changes.tagIn.firstChange) this.requested.set(undefined);
    this.tag = this.stringsToTags(changes.tagIn.currentValue);
  }
}

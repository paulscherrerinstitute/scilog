import { ChangeDetectorRef, inject } from '@angular/core';
import {
  Component,
  computed,
  effect,
  input,
  untracked,
  EventEmitter,
  Input,
  OnInit,
  Output,
  ViewChild,
  ElementRef,
  SimpleChange,
  OnChanges,
  ChangeDetectionStrategy,
} from '@angular/core';
import {
  MatChipInputEvent,
  MatChipGrid,
  MatChipRow,
  MatChipRemove,
  MatChipInput,
} from '@angular/material/chips';
import { Tags } from '@model/metadata';
import { COMMA, ENTER, SPACE } from '@angular/cdk/keycodes';
import { TagService } from '../tag.service';
import { UntypedFormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import {
  MatAutocompleteSelectedEvent,
  MatAutocompleteTrigger,
  MatAutocomplete,
} from '@angular/material/autocomplete';
import { Observable } from 'rxjs';
import { startWith, map } from 'rxjs/operators';
import { ViewsService } from '@shared/views.service';
import { WidgetItemConfig } from '@model/config';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';
import { MatFormField } from '@angular/material/form-field';
import { AsyncPipe } from '@angular/common';
import { MatInput } from '@angular/material/input';
import { MatOption } from '@angular/material/select';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-tag-editor',
  templateUrl: './tag-editor.component.html',
  styleUrls: ['./tag-editor.component.scss'],
  imports: [
    MatTooltip,
    MatIcon,
    MatFormField,
    MatChipGrid,
    MatChipRow,
    MatChipRemove,
    MatInput,
    FormsModule,
    MatAutocompleteTrigger,
    MatChipInput,
    ReactiveFormsModule,
    MatAutocomplete,
    MatOption,
    AsyncPipe,
  ],
})
export class TagEditorComponent implements OnInit, OnChanges {
  @Input()
  tagIn: string[] = [];

  readonly configIndex = input<number>(null);

  @Input()
  config: WidgetItemConfig;

  @Input()
  syncAtStart = true;

  tag: Tags[] = [];
  lastTags: Tags[] = [];
  removable = true;
  addOnBlur = true;
  readonly separatorKeysCodes: number[] = [ENTER, COMMA, SPACE];
  tagsCtrl = new UntypedFormControl();
  filteredTags: Observable<string[] | Tags[]>;
  tagsAvail: Tags[] = [];

  @ViewChild('tagInput') tagInput: ElementRef<HTMLInputElement>;

  @Output() tagsUpdate = new EventEmitter<string[]>();

  constructor(
    private tagService: TagService,
    private views: ViewsService,
  ) {
    const config = computed(() => {
      const index = this.configIndex();
      return index == null ? undefined : this.views.widgets()?.[index]?.config;
    });
    effect(() => {
      const widgetConfig = config();
      if (widgetConfig) {
        this.config = widgetConfig;
        untracked(() => void this._syncWithTags());
      }
    });
  }

  private readonly cdr = inject(ChangeDetectorRef);

  ngOnInit(): void {
    this.loadData();
    if (this.configIndex() == null && this.config) void this._syncWithTags();
  }

  public async loadData() {
    this.tag = this.stringsToTags(this.tagIn);
    // console.log(this.tagService.getTags());
    this.tagsAvail = this.stringsToTags(await this.tagService.getTags());
    this.cdr.markForCheck();
    console.log(this.tagsAvail);
    this.filteredTags = this.tagsCtrl.valueChanges.pipe(
      startWith(null),
      map((tag: string) => (tag ? this._filter(tag) : this.tagsAvail.slice())),
    );
  }

  private async _syncWithTags() {
    await this._getLastTags();
    if (this.syncAtStart) {
      this.syncWithLastEntry();
    }
  }

  private async _getLastTags() {
    let _lastTags = await this.tagService.getLastTags(this.config);
    this.lastTags = this.stringsToTags(_lastTags);
    this.cdr.markForCheck();
  }

  addTag(event: MatChipInputEvent): void {
    const input = event.input;
    const value = event.value;

    if ((value || '').trim()) {
      this.tag.push({ name: value.trim() });
    }

    if (input) {
      input.value = '';
    }
    this.tagsUpdate.emit(this.tagsToStrings(this.tag));
  }

  remove(tag: Tags): void {
    const index = this.tag.indexOf(tag);

    if (index >= 0) {
      this.tag.splice(index, 1);
    }
    this.tagsUpdate.emit(this.tagsToStrings(this.tag));
  }

  tagsToStrings(tagsIn: Tags[]) {
    let out: string[] = [];
    tagsIn.forEach((data) => {
      out.push(data.name);
    });
    return out;
  }

  stringsToTags(stringsIn: string[]) {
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
    console.log(event.option.viewValue);
    let tagEntry = this.tag.find((tag: Tags) => {
      return tag.name == event.option.viewValue;
    });
    if (typeof tagEntry == 'undefined') {
      console.log(this.tag);
      console.log(tagEntry);
      let newTag = this.stringsToTags(Array(event.option.viewValue));
      this.tag.push(newTag[0]);
    }
    this.tagInput.nativeElement.value = '';
    this.tagsCtrl.setValue(null);
    console.log(this.tag);
    this.tagsUpdate.emit(this.tagsToStrings(this.tag));
  }

  private _filter(value: any) {
    console.log(value);
    if (typeof value != 'string') {
      value = value.name;
    }
    const filterValue = value.toLowerCase();

    return this.tagsAvail.filter((tag: Tags) => {
      return tag.name.toLowerCase().indexOf(filterValue) === 0;
    });
  }

  async syncWithLastEntry() {
    await this._getLastTags();
    this.tag = JSON.parse(JSON.stringify(this.lastTags));
    this.tagsUpdate.emit(this.tagsToStrings(this.tag));
  }

  ngOnChanges(changes: { [key: string]: SimpleChange }) {
    this.tag = this.stringsToTags(changes.tagIn.currentValue);
  }
}

import { rxResource, takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Injector, computed, effect, DestroyRef, inject, signal } from '@angular/core';
import { Component, OnInit, Inject, ViewChild, ElementRef, ChangeDetectorRef } from '@angular/core';
import {
  UntypedFormArray,
  UntypedFormBuilder,
  UntypedFormControl,
  Validators,
  UntypedFormGroup,
  FormsModule,
  ReactiveFormsModule,
} from '@angular/forms';
import {
  MatChipInputEvent,
  MatChipGrid,
  MatChipRow,
  MatChipRemove,
  MatChipInput,
} from '@angular/material/chips';
import { COMMA, ENTER, SPACE } from '@angular/cdk/keycodes';
import {
  MatDialogRef,
  MAT_DIALOG_DATA,
  MatDialogTitle,
  MatDialogContent,
  MatDialogActions,
} from '@angular/material/dialog';
import { Tags } from '@model/metadata';
import { combineLatest, merge, Observable } from 'rxjs';
import { Basesnippets } from '@model/basesnippets';
import { map, startWith } from 'rxjs/operators';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ownerGroupMemberValidator } from '@shared/settings/view-settings/view-validators';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { Logbooks } from '@model/logbooks';
import { WidgetPreferencesDataService } from '@shared/remote-data.service';
import { WidgetItemConfig } from '@model/config';
import { AppConfigService } from 'src/app/app-config.service';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatError, MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatSelect, MatOption } from '@angular/material/select';
import { AsyncPipe } from '@angular/common';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { MatTooltip } from '@angular/material/tooltip';
import { MatAutocompleteTrigger, MatAutocomplete } from '@angular/material/autocomplete';
import { MatIcon } from '@angular/material/icon';
import { MatButton } from '@angular/material/button';
import { MatTab, MatTabGroup, MatTabLabel } from '@angular/material/tabs';

@Component({
  selector: 'app-widget-preferences',
  templateUrl: './widget-preferences.component.html',
  styleUrls: ['./widget-preferences.component.scss'],
  host: { class: 'sl-sheet' },
  imports: [
    MatDialogTitle,
    CdkScrollable,
    MatDialogContent,
    FormsModule,
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatHint,
    MatError,
    MatInput,
    MatSelect,
    MatOption,
    MatSlideToggle,
    MatTooltip,
    MatAutocompleteTrigger,
    MatAutocomplete,
    MatChipGrid,
    MatChipRow,
    MatIcon,
    MatChipRemove,
    MatChipInput,
    MatDialogActions,
    MatButton,
    MatTab,
    MatTabGroup,
    MatTabLabel,
    AsyncPipe,
  ],
})
export class WidgetPreferencesComponent implements OnInit {
  data: WidgetItemConfig;
  filters = new UntypedFormArray([]);
  options: UntypedFormGroup;
  filterBasics: UntypedFormGroup;
  hideMetadata = new UntypedFormControl(false);
  showSnippetHeader = new UntypedFormControl(false);
  readOnlyLogbook = new UntypedFormControl(false);
  hideRequiredControl = new UntypedFormControl(false);
  descendingOrder = new UntypedFormControl(false);
  floatLabelControl = new UntypedFormControl('auto');
  tag: Tags[] = [];
  excludeTag: Tags[] = [];
  additionalLogbooks: Logbooks[] = [];
  title = new UntypedFormControl('');
  widgetType = new UntypedFormControl('');
  snippetViewerControl = new UntypedFormControl();
  additionalLogbooksCtrl = new UntypedFormControl();

  visible = true;
  removable = true;
  addOnBlur = true;

  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly optionsForBook = rxResource({
    params: () => this.logbookInfo.logbookInfo?.id,
    stream: ({ params }) => this.dataService.getSnippetsForLogbook$(params),
  });
  private readonly snippetViewerOptions = computed(() =>
    this.optionsForBook.hasValue()
      ? this.optionsForBook.value().filter((row) => row.dashboardName)
      : [],
  );

  protected readonly books = signal<'loading' | 'ready' | 'failed'>('loading');
  filteredOptions: Observable<Basesnippets[]>;

  filteredLogbooks: Observable<Logbooks[]>;
  filteredAdditionalLogbooks: Observable<Logbooks[]>;
  filteredOwnerGroups: Observable<string[]>;
  logbookUpdate: Observable<Logbooks[]>;
  ownerGroupsAvail: string[] = [];

  @ViewChild('logbookInput') logbookInput: ElementRef<HTMLInputElement>;

  readonly separatorKeysCodes: number[] = [ENTER, COMMA, SPACE];
  scicatWidgetEnabled: boolean;
  readonly addingEntry: boolean;

  constructor(
    fb: UntypedFormBuilder,
    private dialogRef: MatDialogRef<WidgetPreferencesComponent>,
    private logbookInfo: LogbookInfoService,
    private userPreferences: UserPreferencesService,
    private dataService: WidgetPreferencesDataService,
    @Inject(MAT_DIALOG_DATA) data,
    protected changeDetectorRef: ChangeDetectorRef,
    private appConfigService: AppConfigService,
  ) {
    this.addingEntry = !!data.addingEntry;
    this.data = data.config;
    this.options = fb.group({
      hideRequired: this.hideRequiredControl,
      floatLabel: this.floatLabelControl,
      enableAdvanced: new UntypedFormControl(false),
    });
    this.filterBasics = fb.group({
      ownerGroup: new UntypedFormControl(''),
      logbook: new UntypedFormControl(''),
    });
    this.scicatWidgetEnabled =
      this.appConfigService.getScicatSettings()?.scicatWidgetEnabled || false;
  }

  ngOnInit(): void {
    this.title.setValue(this.data.general.title);
    this.widgetType.setValue(this.data.general.type);
    if (this.data.general.type === 'snippetViewer' && this.data.filter.targetId) {
      const id = this.data.filter.targetId;
      const fallback = { id, dashboardName: id };
      this.snippetViewerControl.setValue(fallback);
      effect(
        () => {
          const pin = this.snippetViewerOptions().find((row) => row.id === id);
          if (pin && this.snippetViewerControl.value === fallback)
            this.snippetViewerControl.setValue(pin);
        },
        { injector: this.injector },
      );
    }

    if (this.data.filter.tags?.length > 0) {
      this.data.filter.tags.forEach((tag: string) => {
        this.tag.push({ name: tag });
      });
    }
    if (this.data.filter.excludeTags?.length > 0) {
      this.data.filter.excludeTags.forEach((tag: string) => {
        this.excludeTag.push({ name: tag });
      });
    }
    if (typeof this.data.view.hideMetadata != 'undefined') {
      this.hideMetadata.setValue(this.data.view.hideMetadata);
    }
    if (typeof this.data.view.showSnippetHeader != 'undefined') {
      this.showSnippetHeader.setValue(this.data.view.showSnippetHeader);
    }
    if (typeof this.data.general.readonly != 'undefined') {
      this.readOnlyLogbook.setValue(this.data.general.readonly);
    }
    if (typeof this.data.view.order != 'undefined') {
      let orderTag = this.data.view.order[0].split(' ')[1];
      this.descendingOrder.setValue(this.orderTagToBoolean(orderTag));
    }
    this.filteredOptions = combineLatest([
      toObservable(this.snippetViewerOptions, { injector: this.injector }),
      this.snippetViewerControl.valueChanges.pipe(startWith('')),
    ]).pipe(
      map(([rows, value]) => {
        const name = typeof value === 'string' ? value : value?.name;
        return name ? this._filter(name) : rows;
      }),
    );

    const target = this.filterBasics.get('logbook');
    target.addValidators((control) =>
      this.widgetType.value === 'logbook' && !this.readOnlyLogbook.value
        ? Validators.required(control)
        : null,
    );
    merge(this.widgetType.valueChanges, this.readOnlyLogbook.valueChanges)
      .pipe(startWith(null), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => target.updateValueAndValidity());
    this.filterBasics.events
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.changeDetectorRef.markForCheck());
    void this.setupLogbookSelection();

    // ownerGroups
    this.ownerGroupsAvail = this.userPreferences.userInfo?.roles ?? [];
    this.filteredOwnerGroups = this.filterBasics.get('ownerGroup').valueChanges.pipe(
      startWith(null),
      map((ownerGroup: string | null) =>
        ownerGroup ? this._filterOwnerGroups(ownerGroup) : this.ownerGroupsAvail.slice(),
      ),
    );
    this.filterBasics
      .get('ownerGroup')
      .setValidators([ownerGroupMemberValidator(this.ownerGroupsAvail)]);
    this.filterBasics.get('ownerGroup').updateValueAndValidity();
  }

  private async setupLogbookSelection(): Promise<void> {
    try {
      await this.logbookInfo.getAvailLogbooks();
    } catch {
      this.books.set('failed');
      return;
    }
    if (this.destroyRef.destroyed) return;
    const books = new Map(this.logbookInfo.availLogbooks.map((book) => [book.id, book]));
    const resolve = (id: string): Logbooks => books.get(id) ?? { id, name: id };
    const target = this.filterBasics.get('logbook');
    const { targetId, additionalLogbooks } = this.data.filter;
    const type = this.data.general.type;
    const isBook = type === 'logbook' || (type !== 'snippetViewer' && books.has(targetId));

    const selected = new Set(this.additionalLogbooks.map((book) => book.id));
    this.additionalLogbooks.push(
      ...(additionalLogbooks ?? []).filter((id) => !selected.has(id)).map(resolve),
    );
    if (target.pristine && !target.value && isBook && targetId) target.setValue(resolve(targetId));
    this.books.set('ready');
    this.filteredLogbooks = this.filterBasics.get('logbook').valueChanges.pipe(
      startWith(''),
      map((value) => (typeof value === 'string' ? value : value?.name)),
      map((name) => (name ? this._filterLogbooks(name) : this.logbookInfo.availLogbooks.slice())),
    );
    // additional logbooks
    this.filteredAdditionalLogbooks = this.additionalLogbooksCtrl.valueChanges.pipe(
      startWith(null),
      map((logbook: string) =>
        logbook ? this._filterAdditionalLogbooks(logbook) : this._getAvailAdditionalLogbooks(),
      ),
    );
  }

  selectedWidgetType($event) {
    this.widgetType.setValue($event.value);
  }

  addTag(event: MatChipInputEvent): void {
    const input = event.input;
    const value = event.value;

    if ((value ?? '').trim()) {
      this.tag.push({ name: value.trim() });
    }

    if (input) {
      input.value = '';
    }
  }

  addExcludeTag(event: MatChipInputEvent): void {
    const input = event.input;
    const value = event.value;

    if ((value ?? '').trim()) {
      this.excludeTag.push({ name: value.trim() });
    }

    if (input) {
      input.value = '';
    }
  }

  _getAvailAdditionalLogbooks() {
    let availLogbooks = this.logbookInfo.availLogbooks;
    if (this.filterBasics.get('logbook').value?.id) {
      availLogbooks = availLogbooks.filter((log) => {
        return log.id != this.filterBasics.get('logbook').value?.id;
      });
    }
    if (this.additionalLogbooks.length > 0) {
      availLogbooks = availLogbooks.filter((log) => {
        return !this.additionalLogbooks.some((other) => other.id === log.id);
      });
    }
    if (this.additionalLogbooksCtrl.value != null && this.additionalLogbooksCtrl.value?.id) {
      availLogbooks = availLogbooks.filter((log) => {
        return log.id != this.additionalLogbooksCtrl.value.id;
      });
    }
    return availLogbooks;
  }

  addLogbook($event: any): void {
    this.additionalLogbooks.push($event.option.value);
    this.logbookInput.nativeElement.value = '';
  }

  addNewFormGroupAfterEmpty() {
    if (this.filters.at(this.filters.length - 1).value.name != '' && this.filters.length < 20) {
      this.addFormGroup();
    }
  }

  addFormGroup() {
    const group = new UntypedFormGroup({
      name: new UntypedFormControl(''),
      operator: new UntypedFormControl(''),
      value: new UntypedFormControl(''),
    });
    this.filters.push(group);
  }

  removeTag(tag: Tags): void {
    const index = this.tag.indexOf(tag);

    if (index >= 0) {
      this.tag.splice(index, 1);
    }
  }

  removeExcludeTag(tag: Tags): void {
    const index = this.excludeTag.indexOf(tag);

    if (index >= 0) {
      this.excludeTag.splice(index, 1);
    }
  }

  removeLogbook(logbook: Logbooks): void {
    const index = this.additionalLogbooks.indexOf(logbook);

    if (index >= 0) {
      this.additionalLogbooks.splice(index, 1);
    }
  }
  close() {
    this.dialogRef.close();
  }

  private _filter(value: string): Basesnippets[] {
    const filterValue = value.toLowerCase();
    return this.snippetViewerOptions().filter(
      (option) =>
        option?.dashboardName && option.dashboardName.toLowerCase().indexOf(filterValue) === 0,
    );
  }

  private _filterOwnerGroups(value: string): string[] {
    const filterValue = value.toLowerCase();

    return this.ownerGroupsAvail.filter(
      (ownerGroup) => ownerGroup.toLowerCase().indexOf(filterValue) === 0,
    );
  }

  private _filterAdditionalLogbooks(value: string): Logbooks[] {
    let additionalLogbooks = this._getAvailAdditionalLogbooks();

    return additionalLogbooks.filter((log) => {
      if (typeof value == 'string') {
        if (log?.name) {
          return (
            log?.name.toLowerCase().includes(value.toLowerCase()) ||
            log.description?.toLowerCase().includes(value.toLowerCase()) ||
            log.ownerGroup?.toLowerCase().includes(value.toLowerCase())
          );
        }
        return false;
      } else {
        return true;
      }
    });
  }

  private _filterLogbooks(value: string): Logbooks[] {
    const filterValue = value.toLowerCase();
    return this.logbookInfo.availLogbooks.filter((log) => {
      if (log?.name) {
        return log?.name.toLowerCase().includes(value.toLowerCase());
      }
      return false;
    });
  }

  displayFnSnippetSelection(snippet: Basesnippets | string): string {
    if (typeof snippet === 'string') return snippet;
    return snippet && snippet.dashboardName ? snippet.dashboardName : '';
  }

  displayFnLogbookSelection(logbook: Logbooks | string): string {
    if (typeof logbook === 'string') return logbook;
    return logbook && logbook.name ? logbook.name : '';
  }

  protected get canSave(): boolean {
    if (this.widgetType.value === 'snippetViewer') {
      const pin = this.snippetViewerControl.value;
      return (!this.addingEntry && !pin) || !!pin?.id;
    }
    if (this.widgetType.value !== 'logbook') return true;
    const target = this.filterBasics.get('logbook');
    return (
      this.books() === 'ready' &&
      !target.pending &&
      !target.invalid &&
      (this.readOnlyLogbook.value || !!target.value?.id)
    );
  }

  /** Save only after the persisted logbook selection has been restored. */
  applyChanges(): void {
    if (!this.canSave) return;
    this.data.general.title = this.title.value;
    this.data.general.type = this.widgetType.value;

    switch (this.data.general.type) {
      case 'logbook': {
        const destination = this.filterBasics.get('logbook').value;
        if (!destination || destination.id) this.data.filter.targetId = destination?.id;
        this.data.filter.additionalLogbooks = this.additionalLogbooks
          .map((log) => log.id)
          .filter((id) => id !== this.data.filter.targetId);
        break;
      }
      case 'snippetViewer':
        this.data.filter.targetId = this.snippetViewerControl.value?.id;
        break;
      default:
        break;
    }
    this.data.filter.tags = this.tag.map((tag) => tag.name);
    this.data.filter.excludeTags = this.excludeTag.map((tag) => tag.name);
    this.data.view.hideMetadata = this.hideMetadata.value;
    this.data.view.showSnippetHeader = this.showSnippetHeader.value;
    this.data.general.readonly = this.readOnlyLogbook.value;
    this.data.view.order = ['defaultOrder ' + this.booleanToOrderTag(this.descendingOrder.value)];
    this.dialogRef.close(this.data);
  }

  booleanToOrderTag(descending: boolean): string {
    return descending ? 'DESC' : 'ASC';
  }

  orderTagToBoolean(orderTag: string) {
    return orderTag == 'DESC' ? true : false;
  }
}

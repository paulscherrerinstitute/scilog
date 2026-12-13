import { SaveFeedback } from './save-feedback';
import { COMMA, ENTER, SPACE } from '@angular/cdk/keycodes';
import {
  Component,
  effect,
  computed,
  untracked,
  ElementRef,
  OnInit,
  ViewChild,
  ChangeDetectionStrategy,
} from '@angular/core';
import {
  UntypedFormBuilder,
  UntypedFormControl,
  UntypedFormGroup,
  Validators,
  FormsModule,
  ReactiveFormsModule,
} from '@angular/forms';
import {
  MatAutocomplete,
  MatAutocompleteSelectedEvent,
  MatAutocompleteTrigger,
} from '@angular/material/autocomplete';
import {
  MatChipInputEvent,
  MatChipGrid,
  MatChipRow,
  MatChipRemove,
  MatChipInput,
} from '@angular/material/chips';
import { rxResource } from '@angular/core/rxjs-interop';
import { Observable, defer, of, switchMap } from 'rxjs';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { ViewsService } from '@shared/views.service';
import { Basesnippets } from '@model/basesnippets';
import { Logbooks } from '@model/logbooks';
import { reservedViewName, Views } from '@model/views';
import { map, startWith } from 'rxjs/operators';
import { LogbookDataService } from '@shared/remote-data.service';
import { MatTabGroup, MatTab } from '@angular/material/tabs';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { AsyncPipe } from '@angular/common';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { MatSelect, MatOption } from '@angular/material/select';
import { MatIcon } from '@angular/material/icon';
import { MatButton } from '@angular/material/button';
import { ViewEditComponent } from './view-edit/view-edit.component';
import {
  forbiddenNameValidator,
  existingNameValidator,
  ownerGroupMemberValidator,
  accessGroupsMemberValidator,
} from './view-validators';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-view-settings',
  templateUrl: './view-settings.component.html',
  styleUrls: ['./view-settings.component.scss'],
  imports: [
    MatTabGroup,
    MatTab,
    FormsModule,
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatInput,
    MatError,
    MatSlideToggle,
    MatSelect,
    MatOption,
    MatAutocompleteTrigger,
    MatAutocomplete,
    MatChipGrid,
    MatChipRow,
    MatIcon,
    MatChipRemove,
    MatChipInput,
    MatButton,
    ViewEditComponent,
    AsyncPipe,
  ],
})
export class ViewSettingsComponent implements OnInit {
  viewFormGroup: UntypedFormGroup;

  selectedLocation: any;
  availLocations: Basesnippets[] = [];
  selectable = true;
  removable = true;
  separatorKeysCodes: number[] = [ENTER, COMMA, SPACE];
  filteredAccessGroups: Observable<string[]>;
  accessGroupsSelected: string[] = [];
  accessGroupsAvail: string[] = [];
  get logbook(): Logbooks | null {
    return this.logbookService.logbookInfo;
  }
  private readonly selection = computed(() => this.logbook, {
    equal: (a, b) => a?.id === b?.id && a?.location === b?.location,
  });
  currentLocation: Basesnippets = {};
  readonly feedback = new SaveFeedback();
  protected readonly locations = rxResource({
    stream: () =>
      defer(() =>
        this.userPreferences.userInfo?.username
          ? of(undefined)
          : this.userPreferences.ensureUserInfo(),
      ).pipe(
        switchMap(() => this.logbookDataService.getLocations$()),
        map((data) => {
          if (!data[0]?.subsnippets) throw new Error('Locations unavailable');
          return data[0].subsnippets;
        }),
      ),
  });
  formBuilder: UntypedFormBuilder;

  @ViewChild('accessGroupsInput') accessGroupsInput: ElementRef<HTMLInputElement>;
  @ViewChild('auto') matAutocomplete: MatAutocomplete;

  constructor(
    public viewService: ViewsService,
    fb: UntypedFormBuilder,
    private logbookService: LogbookInfoService,
    private userPreferences: UserPreferencesService,
    private logbookDataService: LogbookDataService,
  ) {
    this.formBuilder = fb;
    effect((): void => {
      this.viewService.editableViews();
      this.viewFormGroup.get('name').updateValueAndValidity({ emitEvent: false });
    });
  }

  ngOnInit(): void {
    this.viewFormGroup = this.formBuilder.group({
      name: new UntypedFormControl('', [Validators.required]),
      location: new UntypedFormControl('', Validators.required),
      ownerGroup: new UntypedFormControl('', Validators.required),
      accessGroupsCtrl: new UntypedFormControl(''),
      enableAdvanced: new UntypedFormControl({ value: false, disabled: false }),
      shareWithLocation: new UntypedFormControl({ value: false, disabled: true }),
      shareWithLogbook: new UntypedFormControl(false),
    });
  }

  private readonly initializeForm = effect(() => {
    const book = this.selection();
    this.feedback.clear();
    if (!book || !this.locations.hasValue()) return;
    this.availLocations = this.locations.value();
    untracked(() => {
      this.viewFormGroup.reset({
        enableAdvanced: false,
        shareWithLogbook: false,
        shareWithLocation: false,
        accessGroupsCtrl: '',
      });
      this.viewFormGroup.get('shareWithLocation').disable();
      this.currentLocation = this.availLocations.find((loc) => loc.id === book.location) ?? {};
      this.accessGroupsAvail = this.userPreferences.userInfo.roles ?? [];
      if (this.accessGroupsAvail.includes(this.currentLocation.ownerGroup)) {
        this.viewFormGroup.get('shareWithLocation').enable();
      }
      this.setDefaults();
    });
  });

  setDefaults(): void {
    this.viewFormGroup.get('name').setValue(this.userPreferences.userInfo.username);
    this.viewFormGroup.get('ownerGroup').setValue(this.userPreferences.userInfo.username);
    this.accessGroupsSelected = [];
    this.viewFormGroup.get('location').setValue(this.currentLocation.id);
    this.filteredAccessGroups = this.viewFormGroup.get('accessGroupsCtrl').valueChanges.pipe(
      startWith(null),
      map((accessGroup: string | null) =>
        accessGroup ? this._filter(accessGroup) : this.accessGroupsAvail.slice(),
      ),
    );

    this.viewFormGroup
      .get('name')
      .setValidators([
        Validators.required,
        existingNameValidator(this.viewService.editableViews),
        forbiddenNameValidator(reservedViewName),
      ]);
    this.viewFormGroup
      .get('accessGroupsCtrl')
      .setValidators([
        accessGroupsMemberValidator(this.accessGroupsAvail, this.accessGroupsSelected),
      ]);
    this.viewFormGroup
      .get('ownerGroup')
      .setValidators([Validators.required, ownerGroupMemberValidator(this.accessGroupsAvail)]);
    this.viewFormGroup.get('name').updateValueAndValidity();
  }

  selectLocation(id: any): void {
    this.availLocations.forEach((loc) => {
      if (loc.id == id.value) {
        this.selectedLocation = loc;
      }
    });
  }

  addAccessGroup(event: MatChipInputEvent): void {
    const input = event.input;
    const value = event.value;

    // Add accessGroup
    if ((value || '').trim()) {
      this.accessGroupsSelected.push(value.trim());
    }

    // Reset the input value
    if (input) {
      input.value = '';
    }

    this.viewFormGroup.get('accessGroupsCtrl').setValue(null);
  }

  removeAccessGroup(accessGroup: string): void {
    const index = this.accessGroupsSelected.indexOf(accessGroup);

    if (index >= 0) {
      this.accessGroupsSelected.splice(index, 1);
    }
    this.viewFormGroup.get('accessGroupsCtrl').updateValueAndValidity();
  }

  selectedAccessGroup(event: MatAutocompleteSelectedEvent): void {
    this.accessGroupsSelected.push(event.option.viewValue);
    this.accessGroupsInput.nativeElement.value = '';
    this.viewFormGroup.get('accessGroupsCtrl').setValue(null);
  }

  private _filter(value: string): string[] {
    const filterValue = value.toLowerCase();

    return this.accessGroupsAvail.filter(
      (accessGroup) => accessGroup.toLowerCase().indexOf(filterValue) === 0,
    );
  }

  shareWithLogbookSlide(): void {
    this.viewFormGroup.get('shareWithLocation').setValue(false);
    if (this.viewFormGroup.get('shareWithLogbook').value) {
      this.viewFormGroup.get('ownerGroup').setValue(this.logbook.ownerGroup);
    } else {
      this.viewFormGroup.get('ownerGroup').setValue(this.userPreferences.userInfo.username);
      this.viewFormGroup.get('accessGroupsCtrl').setValue('');
    }
  }

  shareWithLocationSlide($event): void {
    if (this.viewFormGroup.get('shareWithLocation').value) {
      this.viewFormGroup.get('shareWithLogbook').setValue(true);
      this.viewFormGroup.get('ownerGroup').setValue(this.currentLocation.ownerGroup);
      this.viewFormGroup.get('accessGroupsCtrl').setValue(this.currentLocation.accessGroups);
    } else {
      this.shareWithLogbookSlide();
    }
  }

  async saveLogbook(): Promise<void> {
    const name = this.viewFormGroup.get('name');
    name.markAsTouched();
    name.updateValueAndValidity();
    const current = this.viewService.view();
    const selected = this.selection();
    if (!selected || !current || name.invalid || this.viewService.savingView()) return;
    const form = this.viewFormGroup.getRawValue();
    const atLocation = form.enableAdvanced
      ? form.ownerGroup === this.currentLocation.ownerGroup
      : form.shareWithLocation;
    const simpleOwner = atLocation
      ? this.currentLocation.ownerGroup
      : form.shareWithLogbook
        ? this.logbook.ownerGroup
        : this.userPreferences.userInfo.username;
    const payload: Views = {
      name: form.name,
      location: form.enableAdvanced ? form.location : this.currentLocation.id,
      ownerGroup: form.enableAdvanced ? form.ownerGroup : simpleOwner,
      accessGroups: form.enableAdvanced ? this.accessGroupsSelected : [],
      parentId: atLocation ? this.currentLocation.id : this.logbook.id,
      snippetType: 'view',
      configuration: current.configuration,
    };
    this.feedback.clear();
    try {
      if (!(await this.viewService.createView(payload))) return;
      if (selected !== this.selection()) return;
      if (name.value === payload.name) name.reset('');
      else name.updateValueAndValidity();
      this.feedback.show('View saved');
    } catch {
      // Preserve the form for another submission.
    }
  }
}

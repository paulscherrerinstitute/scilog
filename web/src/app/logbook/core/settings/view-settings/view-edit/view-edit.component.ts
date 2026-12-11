import { COMMA, ENTER, SPACE } from '@angular/cdk/keycodes';
import {
  Component,
  ElementRef,
  Input,
  OnInit,
  ViewChild,
  ChangeDetectionStrategy,
} from '@angular/core';
import {
  UntypedFormBuilder,
  UntypedFormControl,
  UntypedFormGroup,
  ValidatorFn,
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
import { Observable } from 'rxjs';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { Basesnippets } from '@model/basesnippets';
import { Logbooks } from '@model/logbooks';
import { Views } from '@model/views';
import { map, startWith } from 'rxjs/operators';
import { accessGroupsMemberValidator, ownerGroupMemberValidator } from '../view-validators';
import { ViewDataService } from '@shared/remote-data.service';
import { ViewsService } from '@shared/views.service';
import { MatFormField, MatLabel, MatError, MatHint } from '@angular/material/form-field';
import { MatSelect, MatOption } from '@angular/material/select';
import { AsyncPipe } from '@angular/common';
import { MatInput } from '@angular/material/input';
import { MatIcon } from '@angular/material/icon';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { MatButton } from '@angular/material/button';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-view-edit',
  templateUrl: './view-edit.component.html',
  styleUrls: ['./view-edit.component.scss'],
  imports: [
    FormsModule,
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatHint,
    MatSelect,
    MatOption,
    MatInput,
    MatError,
    MatAutocompleteTrigger,
    MatAutocomplete,
    MatChipGrid,
    MatChipRow,
    MatIcon,
    MatChipRemove,
    MatChipInput,
    MatSlideToggle,
    MatButton,
    AsyncPipe,
  ],
})
export class ViewEditComponent implements OnInit {
  @Input()
  views: Views[];

  @Input()
  currentView: Views;

  @Input()
  logbook: Logbooks;

  @Input()
  availLocations: Basesnippets[];

  editFormGroup: UntypedFormGroup;
  formBuilder: UntypedFormBuilder;
  visible = true;
  selectable = true;
  removable = true;
  selectedLocation: any;
  separatorKeysCodes: number[] = [ENTER, COMMA, SPACE];
  filteredAccessGroups: Observable<string[]>;
  accessGroupsSelected: string[] = [];
  accessGroupsAvail: string[] = [];
  currentLocation: Basesnippets = {};
  showSaveMessage = false;
  saveMessage: string = '';
  saveFailed = false;
  saving = false;
  selectedView: Views = null;

  @ViewChild('accessGroupsInput') accessGroupsInput: ElementRef<HTMLInputElement>;
  @ViewChild('auto') matAutocomplete: MatAutocomplete;

  constructor(
    fb: UntypedFormBuilder,
    private userPreferences: UserPreferencesService,
    private viewDataService: ViewDataService,
    private viewsService: ViewsService,
  ) {
    this.formBuilder = fb;
  }

  ngOnInit(): void {
    this.editFormGroup = this.formBuilder.group({
      name: new UntypedFormControl('', [Validators.required]),
      views: new UntypedFormControl('', [Validators.required]),
      description: new UntypedFormControl(''),
      location: new UntypedFormControl('', Validators.required),
      ownerGroup: new UntypedFormControl('', Validators.required),
      accessGroupsCtrl: new UntypedFormControl({ value: '', disabled: true }),
      shareWithLocation: new UntypedFormControl({ value: false, disabled: true }),
      shareWithLogbook: new UntypedFormControl(false),
      applyCurrentView: new UntypedFormControl(false),
    });
    this.toggleEnableForms(false);

    this.availLocations.forEach((loc) => {
      if (loc.id == this.logbook.location) {
        this.currentLocation = loc;
        this.userPreferences.userInfo.roles.forEach((role) => {
          if (role == this.currentLocation.ownerGroup) {
            this.editFormGroup.get('shareWithLocation').reset({ value: false, disabled: false });
          }
        });
      }
    });
    this.accessGroupsAvail = this.userPreferences.userInfo?.roles;
    this.filteredAccessGroups = this.editFormGroup.get('accessGroupsCtrl').valueChanges.pipe(
      startWith(null),
      map((accessGroup: string | null) =>
        accessGroup ? this._filter(accessGroup) : this.accessGroupsAvail.slice(),
      ),
    );
    this.editFormGroup
      .get('accessGroupsCtrl')
      .setValidators([
        accessGroupsMemberValidator(this.accessGroupsAvail, this.accessGroupsSelected),
      ]);
    this.editFormGroup
      .get('ownerGroup')
      .setValidators([Validators.required, ownerGroupMemberValidator(this.accessGroupsAvail)]);
  }

  selectLocation(id: any) {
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

    this.editFormGroup.get('accessGroupsCtrl').setValue(null);
  }

  removeAccessGroup(accessGroup: string): void {
    const index = this.accessGroupsSelected.indexOf(accessGroup);

    if (index >= 0) {
      this.accessGroupsSelected.splice(index, 1);
    }
    this.editFormGroup.get('accessGroupsCtrl').updateValueAndValidity();
  }

  selectedAccessGroup(event: MatAutocompleteSelectedEvent): void {
    this.accessGroupsSelected.push(event.option.viewValue);
    this.accessGroupsInput.nativeElement.value = '';
    this.editFormGroup.get('accessGroupsCtrl').setValue(null);
  }

  private _filter(value: string): string[] {
    const filterValue = value.toLowerCase();

    return this.accessGroupsAvail.filter(
      (accessGroup) => accessGroup.toLowerCase().indexOf(filterValue) === 0,
    );
  }

  selectView(id: any) {
    this.views.forEach((view) => {
      if (view.id == id.value) {
        this.selectedView = view;
        this.updateForm();
      }
    });
    this.toggleEnableForms(true);
  }
  toggleEnableForms(enable: boolean) {
    if (enable) {
      this.editFormGroup.get('name').enable();
      this.editFormGroup.get('description').enable();
      this.editFormGroup.get('location').enable();
      this.editFormGroup.get('accessGroupsCtrl').enable();
      this.editFormGroup.get('ownerGroup').enable();
    } else {
      this.editFormGroup.get('name').disable();
      this.editFormGroup.get('description').disable();
      this.editFormGroup.get('location').disable();
      // this.editFormGroup.get('accessGroupsCtrl').disable();
      this.editFormGroup.get('ownerGroup').disable();
    }
  }

  updateForm() {
    if (this.selectedView != null) {
      this.editFormGroup.get('name').setValue(this.selectedView.name);
      this.editFormGroup.get('description').setValue(this.selectedView.description);
      this.editFormGroup.get('location').setValue(this.selectedView.location);
      this.accessGroupsAvail = this.userPreferences.userInfo?.roles;
      // Changed in place: the validator holds on to the array.
      this.accessGroupsSelected.splice(
        0,
        this.accessGroupsSelected.length,
        ...(this.selectedView.accessGroups ?? []),
      );
      this.editFormGroup.get('accessGroupsCtrl').setValue('');
      this.editFormGroup.get('ownerGroup').setValue(this.selectedView.ownerGroup);
    }
  }

  async saveLogbook() {
    const view = this.selectedView;
    if (!view || this.saving) return;
    const payload: Partial<Views> = {
      name: this.editFormGroup.get('name').value,
      location: this.editFormGroup.get('location').value,
      ownerGroup: this.editFormGroup.get('ownerGroup').value,
      accessGroups: [...this.accessGroupsSelected],
      snippetType: 'view',
    };
    if (this.editFormGroup.get('applyCurrentView').value) {
      payload.configuration = this.currentView.configuration;
    }
    if (payload.ownerGroup == this.currentLocation?.ownerGroup) {
      payload.parentId = this.currentLocation.id;
    } else {
      payload.parentId = this.logbook.id;
    }

    this.saving = true;
    try {
      await this.viewDataService.patchView(payload, view.id);
      Object.assign(view, structuredClone(payload));
      this.viewsService.updateSavedView(view.id, payload);
      this.showResult('Changes saved', false);
    } catch {
      this.showResult('The changes were not saved. Try again.', true);
    } finally {
      this.saving = false;
    }
  }

  private showResult(message: string, failed: boolean) {
    this.saveMessage = message;
    this.saveFailed = failed;
    this.showSaveMessage = true;
    setTimeout(() => {
      this.showSaveMessage = false;
    }, 5000);
  }
}

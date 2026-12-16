import { SaveFeedback } from '../save-feedback';
import { COMMA, ENTER, SPACE } from '@angular/cdk/keycodes';
import { Component, ElementRef, Input, OnInit, ViewChild } from '@angular/core';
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
import { Observable } from 'rxjs';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { Basesnippets } from '@model/basesnippets';
import { Logbooks } from '@model/logbooks';
import { reservedViewName, Views } from '@model/views';
import { map, startWith } from 'rxjs/operators';
import {
  accessGroupsMemberValidator,
  existingNameValidator,
  forbiddenNameValidator,
  ownerGroupMemberValidator,
} from '../view-validators';
import { ViewsService } from '@shared/views.service';
import { MatFormField, MatLabel, MatError, MatHint } from '@angular/material/form-field';
import { MatSelect, MatOption } from '@angular/material/select';
import { AsyncPipe } from '@angular/common';
import { MatInput } from '@angular/material/input';
import { MatIcon } from '@angular/material/icon';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { MatButton } from '@angular/material/button';

@Component({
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
  logbook: Logbooks;

  @Input()
  availLocations: Basesnippets[];

  editFormGroup: UntypedFormGroup;
  formBuilder: UntypedFormBuilder;
  visible = true;
  selectable = true;
  removable = true;
  separatorKeysCodes: number[] = [ENTER, COMMA, SPACE];
  filteredAccessGroups: Observable<string[]>;
  accessGroupsSelected: string[] = [];
  accessGroupsAvail: string[] = [];
  readonly feedback = new SaveFeedback();
  selectedView: Views = null;

  @ViewChild('accessGroupsInput') accessGroupsInput: ElementRef<HTMLInputElement>;
  @ViewChild('auto') matAutocomplete: MatAutocomplete;

  constructor(
    fb: UntypedFormBuilder,
    private userPreferences: UserPreferencesService,
    protected readonly viewService: ViewsService,
  ) {
    this.formBuilder = fb;
  }

  ngOnInit(): void {
    this.editFormGroup = this.formBuilder.group({
      name: new UntypedFormControl('', [
        Validators.required,
        existingNameValidator(() =>
          this.viewService.editableViews().filter((view) => view.id !== this.selectedView?.id),
        ),
        forbiddenNameValidator(reservedViewName),
      ]),
      views: new UntypedFormControl('', [Validators.required]),
      location: new UntypedFormControl('', Validators.required),
      ownerGroup: new UntypedFormControl('', Validators.required),
      accessGroupsCtrl: new UntypedFormControl({ value: '', disabled: true }),
      applyCurrentView: new UntypedFormControl(false),
    });
    this.editFormGroup.get('name').valueChanges.subscribe(() => this.feedback.clear());
    this.toggleEnableForms(false);

    this.accessGroupsAvail = this.userPreferences.userInfo.roles ?? [];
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

  selectView(id: any): void {
    this.selectedView = this.viewService.editableViews().find((view) => view.id === id.value);
    this.editFormGroup.get('applyCurrentView').reset(false);
    this.feedback.clear();
    this.updateForm();
    this.toggleEnableForms(!!this.selectedView);
  }

  toggleEnableForms(enable: boolean): void {
    for (const key of ['name', 'location', 'ownerGroup', 'accessGroupsCtrl']) {
      const control = this.editFormGroup.get(key);
      if (enable) control.enable();
      else control.disable();
    }
  }

  updateForm(): void {
    if (this.selectedView != null) {
      this.editFormGroup.get('name').setValue(this.selectedView.name);
      this.editFormGroup.get('location').setValue(this.selectedView.location);
      // The validator captures this array.
      this.accessGroupsSelected.splice(
        0,
        this.accessGroupsSelected.length,
        ...(this.selectedView.accessGroups ?? []),
      );
      this.editFormGroup.get('accessGroupsCtrl').setValue('');
      this.editFormGroup.get('ownerGroup').setValue(this.selectedView.ownerGroup);
    }
  }

  async saveLogbook(): Promise<void> {
    const view = this.selectedView;
    const name = this.editFormGroup.get('name');
    name.markAsTouched();
    name.updateValueAndValidity();
    if (!view?.id || this.viewService.savingView() || name.invalid) return;
    const payload: Partial<Views> = {
      name: name.value,
      parentId: view.parentId,
      location: this.editFormGroup.get('location').value,
      ownerGroup: this.editFormGroup.get('ownerGroup').value,
      accessGroups: this.accessGroupsSelected,
      snippetType: 'view',
    };
    if (this.editFormGroup.get('applyCurrentView').value) {
      const current = this.viewService.view();
      if (!current) return;
      payload.configuration = current.configuration;
    }
    if (payload.ownerGroup !== view.ownerGroup) {
      const location = this.availLocations.find((loc) => loc.id === this.logbook.location);
      payload.parentId =
        location && payload.ownerGroup === location.ownerGroup ? location.id : this.logbook.id;
    }
    this.feedback.clear();
    try {
      const saved = await this.viewService.updateView(view.id, payload);
      if (this.selectedView !== view) return;
      if (!saved) {
        name.updateValueAndValidity();
        return;
      }
      this.selectedView = saved;
      this.feedback.show('Changes saved');
    } catch {
      if (this.selectedView === view)
        this.feedback.show('The changes were not saved. Try again.', true);
    }
  }
}

import { rxResource } from '@angular/core/rxjs-interop';
import { AuthSessionService } from '@shared/auth-services/auth-session.service';
import { thumbnail } from '../thumbnail';
import {
  Component,
  signal,
  computed,
  inject,
  ElementRef,
  Inject,
  OnInit,
  ViewChild,
  OnDestroy,
  ChangeDetectionStrategy,
} from '@angular/core';
import {
  AbstractControl,
  UntypedFormBuilder,
  UntypedFormControl,
  UntypedFormGroup,
  ValidatorFn,
  Validators,
  FormsModule,
  ReactiveFormsModule,
} from '@angular/forms';
import {
  MatDialogRef,
  MAT_DIALOG_DATA,
  MatDialogTitle,
  MatDialogContent,
  MatDialogActions,
} from '@angular/material/dialog';
import { Observable } from 'rxjs';
import { COMMA, ENTER, SPACE } from '@angular/cdk/keycodes';
import {
  MatAutocompleteSelectedEvent,
  MatAutocomplete,
  MatAutocompleteTrigger,
} from '@angular/material/autocomplete';
import {
  MatChipInputEvent,
  MatChipGrid,
  MatChipRow,
  MatChipRemove,
  MatChipInput,
} from '@angular/material/chips';
import { map, startWith } from 'rxjs/operators';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { Logbooks } from '@model/logbooks';
import { LogbookDataService, LogbookItemDataService } from '@shared/remote-data.service';
import { SnackbarService } from 'src/app/core/snackbar.service';
import { IsAllowedService } from '../is-allowed.service';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatTooltip } from '@angular/material/tooltip';
import { AsyncPipe } from '@angular/common';
import { MatSelect, MatOption } from '@angular/material/select';
import { MatIcon } from '@angular/material/icon';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { MatButton } from '@angular/material/button';
import { MatHint } from '@angular/material/form-field';
import { BrandMarkComponent } from '@shared/brand/brand-mark.component';

function ownerGroupMemberValidator(groups: string[]): ValidatorFn {
  return (control: AbstractControl): { forbiddenGroup: { value: string } } | null => {
    const forbidden =
      control.value &&
      control.value !== 'any-authenticated-user' &&
      !groups.includes(control.value);
    return forbidden ? { forbiddenGroup: { value: control.value } } : null;
  };
}

function groupCreationValidator(
  control: AbstractControl,
): { anyAuthGroup: { value: string | string[] } } | null {
  const forbidden = control.value?.includes('any-authenticated-user');
  return forbidden ? { anyAuthGroup: { value: control.value } } : null;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-add-logbook',
  templateUrl: './add-logbook.component.html',
  styleUrls: ['./add-logbook.component.css'],
  providers: [IsAllowedService],
  imports: [
    MatDialogTitle,
    CdkScrollable,
    MatDialogContent,
    FormsModule,
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatInput,
    MatTooltip,
    MatError,
    MatSelect,
    MatOption,
    MatAutocompleteTrigger,
    MatAutocomplete,
    MatChipGrid,
    MatChipRow,
    MatIcon,
    MatChipRemove,
    MatChipInput,
    MatSlideToggle,
    MatDialogActions,
    MatButton,
    MatHint,
    BrandMarkComponent,
    AsyncPipe,
  ],
})
export class AddLogbookComponent implements OnInit, OnDestroy {
  logbook: Logbooks;

  // general form settings and variables
  optionsFormGroup: UntypedFormGroup;
  fileId: string = '';

  private readonly preview = thumbnail((key) => this.logbookItemDataService.getImage$(key));
  get imageToShow(): string | undefined {
    return this.preview.url();
  }
  imageLoaded = false;
  customImageLoaded = false;
  private readonly session = inject(AuthSessionService);
  private readonly token = this.session.token;
  private closed = false;
  private get active(): boolean {
    return !this.closed && this.session.token === this.token;
  }
  private closing = false;
  private readonly sessionChange = this.session.changes.subscribe(() => {
    this.closed = true;
    this.dialogRef.close();
  });
  private readonly locations = rxResource({
    stream: () => this.logbookDataService.getLocations$(),
  });
  protected readonly availLocations = computed(() =>
    this.locations.hasValue() ? (this.locations.value()[0]?.subsnippets ?? []) : [],
  );
  protected readonly locationsNote = computed(() =>
    this.locations.isLoading()
      ? 'Loading locations…'
      : this.locations.error()
        ? 'The locations could not be loaded.'
        : 'No location is set up yet.',
  );
  selectedLocation: any;

  thumbnailText = 'Choose image';
  isEdit = false;
  uploadThumbnailFile: File = null;

  // chips for accessGroups
  visible = true;
  selectable = true;
  removable = true;
  separatorKeysCodes: number[] = [ENTER, COMMA, SPACE];
  accessGroupsCtrl = new UntypedFormControl();
  filteredAccessGroups: Observable<string[]>;
  filteredOwnerGroups: Observable<string[]>;
  accessGroupsAvail: string[] = [];

  @ViewChild('accessGroupsInput') accessGroupsInput: ElementRef<HTMLInputElement>;
  @ViewChild('auto') matAutocomplete: MatAutocomplete;

  constructor(
    fb: UntypedFormBuilder,
    private dialogRef: MatDialogRef<AddLogbookComponent>,
    private logbookItemDataService: LogbookItemDataService,
    private userPreferences: UserPreferencesService,
    private logbookDataService: LogbookDataService,
    private snackBar: SnackbarService,
    protected isActionAllowed: IsAllowedService,
    @Inject(MAT_DIALOG_DATA) data,
  ) {
    this.optionsFormGroup = fb.group({
      hideRequired: new UntypedFormControl(false),
      floatLabel: new UntypedFormControl('auto'),
      title: new UntypedFormControl('', Validators.required),
      description: new UntypedFormControl(''),
      location: new UntypedFormControl('', Validators.required),
      ownerGroup: new UntypedFormControl('', Validators.required),
      accessGroups: new UntypedFormControl([]),
      isPrivate: new UntypedFormControl(false),
    });
    this.logbook = data;
    this.isEdit = !!data?.id;
    this.isActionAllowed.snippet = data;
  }

  ngOnInit(): void {
    this.setDefaults();
  }

  private getForm(value: string) {
    return this.optionsFormGroup.get(value);
  }

  private setForm(toKey: string, fromKey?: string) {
    this.getForm(toKey).setValue(this.logbook[fromKey ?? toKey]);
  }

  get accessGroups() {
    return this.getForm('accessGroups');
  }

  private setOwnerGroupWithEditability() {
    this.setForm('ownerGroup');
    if (this.isActionAllowed.canChangeOwnerGroup()) return;
    this.getForm('ownerGroup').disable();
  }

  private setWithEditability(toKey: string) {
    let fromKey: string;
    if (toKey === 'title') fromKey = 'name';
    this.setForm(toKey, fromKey ?? toKey);
    if (this.isActionAllowed.tooltips.expired) this.getForm(toKey).disable();
  }

  setDefaults() {
    this.accessGroupsAvail = this.userPreferences.userInfo?.roles;
    if (!this.isActionAllowed.isAdmin())
      this.getForm('ownerGroup').addValidators(ownerGroupMemberValidator(this.accessGroupsAvail));
    if (this.logbook) {
      this.isActionAllowed.isNotExpired();
      ['title', 'description', 'location', 'isPrivate'].map((field) =>
        this.setWithEditability(field),
      );
      this.setOwnerGroupWithEditability();
      this.accessGroups.setValue([...(this.logbook.accessGroups ?? [])]);
      this.fileId = this.logbook.thumbnail;
      if (this.fileId) {
        this.getImageFromService();
      }
    } else {
      this.accessGroups.addValidators(groupCreationValidator);
      this.getForm('ownerGroup').addValidators(groupCreationValidator);
      this.accessGroupsAvail = this.accessGroupsAvail.filter(
        (g: string) => g !== 'any-authenticated-user',
      );
    }
    this.filteredAccessGroups = this.accessGroupsCtrl.valueChanges.pipe(
      startWith(null),
      map((accessGroup: string | null) =>
        accessGroup ? this._filter(accessGroup) : this.accessGroupsAvail.slice(),
      ),
    );
    this.filteredOwnerGroups = this.getForm('ownerGroup').valueChanges.pipe(
      startWith(null),
      map((accessGroup: string | null) =>
        accessGroup ? this._filter(accessGroup) : this.accessGroupsAvail.slice(),
      ),
    );
  }

  private getImageFromService(): void {
    this.preview.key.set(this.fileId || undefined);
    this.showThumbnail();
    this.uploadThumbnailFile = null;
  }

  /** Keep the dialog open during both steps of the save. */
  close(): void {
    if (!this.saving()) this.dialogRef.close();
  }

  protected readonly saving = signal(false);

  /** Keep the original logbook identity through upload failure and retry. */
  async addLogbook(_event: unknown): Promise<void> {
    if (this.saving() || !this.active) return;
    const previous = this.dialogRef.disableClose;
    this.dialogRef.disableClose = true;
    this.saving.set(true);
    try {
      await this.saveLogbook();
    } finally {
      if (!this.closing) {
        this.dialogRef.disableClose = previous;
        this.saving.set(false);
      }
    }
  }

  private async saveLogbook(): Promise<void> {
    if (this.optionsFormGroup.invalid) {
      const invalidKeys = [];
      for (const key in this.optionsFormGroup.controls) {
        if (this.getForm(key).invalid) {
          invalidKeys.push(key);
          this.getForm(key).setErrors({ required: true });
        }
      }
      this.snackBar.showSnackbarMessage(`Check these fields: ${invalidKeys.join(', ')}`, 'warning');
      return;
    }

    let logbookId: string = null;
    if (this.logbook != null && this.logbook.id) {
      logbookId = this.logbook.id;
    }
    const draft: typeof this.logbook = {
      name: this.getForm('title').value,
      location: this.getForm('location').value,
      ownerGroup: this.getForm('ownerGroup').value,
      accessGroups: [...this.accessGroups.value],
      isPrivate: this.getForm('isPrivate').value,
      description: this.getForm('description').value,
    };

    let fileData: { id: string };
    // now that we have the id, let's upload the image
    if (this.uploadThumbnailFile != null) {
      // upload selected file
      let formData = new FormData();
      if (draft.ownerGroup)
        formData.append('fields', JSON.stringify({ accessGroups: [draft.ownerGroup] }));
      formData.append('file', this.uploadThumbnailFile);
      try {
        fileData = await this.logbookDataService.uploadLogbookThumbnail(formData);
      } catch {
        if (!this.active) return;
        console.error('Failed to upload logbook thumbnail');
        return;
      }
    }

    if (!this.active) return;
    draft.thumbnail = fileData?.id ?? this.fileId;

    try {
      if (logbookId != null) {
        await this.logbookDataService.patchLogbook(logbookId, draft);
        draft.id = logbookId;
      } else {
        const data = await this.logbookDataService.postLogbook(draft);
        draft.id = data.id;
      }
    } catch (error) {
      if (!this.active) return;
      console.error('Failed to save logbook', error?.message ?? String(error));
      this.snackBar.showSnackbarMessage(
        `The logbook could not be ${logbookId != null ? 'saved' : 'created'}. If this keeps happening, contact an administrator.`,
        'warning',
      );
      return;
    }
    if (!this.active) return;
    this.snackBar.showSnackbarMessage(
      logbookId != null ? 'Logbook saved' : 'Logbook created',
      'resolved',
    );
    this.logbook = draft;
    this.closing = true;
    this.dialogRef.close(this.logbook);
  }

  selectLocation(id: any) {
    this.availLocations().forEach((loc) => {
      if (loc.id == id.value) {
        this.selectedLocation = loc;
        if (!this.customImageLoaded) {
          if (this.selectedLocation?.files?.[0]) {
            this.fileId = this.selectedLocation?.files[0].fileId;
            this.getImageFromService();
          } else {
            // make sure to delete the image from previous selections

            this.hideThumbnail();
          }
        }
      }
    });
  }

  addAccessGroup(event: MatChipInputEvent): void {
    const input = event.input;
    const value = event.value;

    // Add accessGroup
    if ((value || '').trim()) {
      this.accessGroups.value.push(value.trim());
      this.accessGroups.updateValueAndValidity();
    }

    // Reset the input value
    if (input) {
      input.value = '';
    }

    this.accessGroupsCtrl.setValue(null);
  }

  removeAccessGroup(accessGroup: string): void {
    const index = this.accessGroups.value.indexOf(accessGroup);

    if (index >= 0) {
      this.accessGroups.value.splice(index, 1);
      this.accessGroups.updateValueAndValidity();
    }
  }

  selectedAccessGroup(event: MatAutocompleteSelectedEvent): void {
    this.accessGroups.value.push(event.option.viewValue);
    this.accessGroups.updateValueAndValidity();
    this.accessGroupsInput.nativeElement.value = '';
    this.accessGroupsCtrl.setValue(null);
  }

  private _filter(value: string): string[] {
    const filterValue = value.toLowerCase();

    return this.accessGroupsAvail.filter(
      (accessGroup) => accessGroup.toLowerCase().indexOf(filterValue) === 0,
    );
  }

  onFileChanged($event) {
    // For now, just save the file name and show the image.
    // If the user really decides to add the logbook, the upload of the image will be triggered
    this.uploadThumbnailFile = $event.target.files[0];
    this.fileId = this.uploadThumbnailFile.name;
    this.preview.key.set(this.uploadThumbnailFile);
    this.showThumbnail();
    this.customImageLoaded = true;
  }

  removeThumbnail() {
    this.hideThumbnail();
    this.customImageLoaded = false;
    this.uploadThumbnailFile = null;
  }

  showThumbnail() {
    this.imageLoaded = true;
    this.thumbnailText = 'Change image';
  }

  hideThumbnail(): void {
    this.fileId = '';
    this.preview.key.set(undefined);
    this.imageLoaded = false;
    this.thumbnailText = 'Choose image';
  }

  ngOnDestroy(): void {
    this.closed = true;
    this.sessionChange.unsubscribe();
  }
}

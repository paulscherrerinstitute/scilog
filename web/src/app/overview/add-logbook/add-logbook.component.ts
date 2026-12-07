import {
  Component,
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
import { Observable, Subscription } from 'rxjs';
import {
  CompactType,
  DisplayGrid,
  GridsterConfig,
  GridsterItemConfig,
  GridType,
  Gridster,
  GridsterItem,
} from 'angular-gridster2';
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
import { MatCardImage } from '@angular/material/card';
import { MatButton } from '@angular/material/button';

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
    Gridster,
    GridsterItem,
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
    MatCardImage,
    MatDialogActions,
    MatButton,
    AsyncPipe,
  ],
})
export class AddLogbookComponent implements OnInit, OnDestroy {
  logbook: Logbooks;

  // general form settings and variables
  optionsFormGroup: UntypedFormGroup;
  fileId: string = '';

  imageToShow: string | ArrayBuffer;
  imageLoaded = false;
  customImageLoaded = false;
  subscriptions: Subscription[] = [];
  availLocations: any[] = [];
  /**
   * The one line the Location list holds while it has no location to offer. A list without a
   * line cannot be opened, so a click before the server had answered did nothing.
   */
  locationsNote = 'Loading locations…';
  selectedLocation: any;

  thumbnailText = 'Add thumbnail';
  uploadThumbnailFile: File = null;

  // grid settings
  formGrid: Array<GridsterItemConfig>;

  optionsGrid: GridsterConfig = {
    gridType: GridType.Fit,
    compactType: CompactType.None,
    margin: 2,
    outerMargin: true,
    outerMarginTop: null,
    outerMarginRight: null,
    outerMarginBottom: null,
    outerMarginLeft: null,
    useTransformPositioning: true,
    mobileBreakpoint: 640,
    keepFixedHeightInMobile: false,
    keepFixedWidthInMobile: false,
    scrollSensitivity: 10,
    scrollSpeed: 20,
    enableEmptyCellClick: false,
    enableEmptyCellContextMenu: false,
    enableEmptyCellDrop: false,
    enableEmptyCellDrag: false,
    enableOccupiedCellDrop: false,
    emptyCellDragMaxCols: 50,
    emptyCellDragMaxRows: 50,
    ignoreMarginInRow: true,
    draggable: {
      enabled: false,
    },
    resizable: {
      enabled: false,
    },
    swap: true,
    pushItems: true,
    disablePushOnDrag: false,
    disablePushOnResize: false,
    pushDirections: { north: true, east: true, south: true, west: true },
    pushResizeItems: false,
    displayGrid: DisplayGrid.None,
    disableWindowResize: false,
    disableWarnings: false,
    scrollToNewItems: true,
  };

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
    this.isActionAllowed.snippet = data;
    console.log('inputData: ', data);
  }

  ngOnInit(): void {
    this.getLocations();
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
      this.accessGroups.setValue(this.logbook.accessGroups);
      this.fileId = this.logbook.thumbnail;
      if (this.fileId) {
        this.getImageFromService();
      }
      console.log('editing existing logbook');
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

  async getLocations() {
    try {
      const data = await this.logbookDataService.getLocations();
      this.availLocations = data?.[0]?.subsnippets ?? [];
      this.locationsNote = 'No location is set up yet.';
    } catch (error) {
      this.locationsNote = 'The locations could not be loaded.';
      console.error('Loading the locations failed', error);
    }
  }

  createImageFromBlob(image: Blob) {
    let reader = new FileReader();
    reader.addEventListener(
      'load',
      () => {
        this.imageToShow = reader.result;
      },
      false,
    );

    if (image) {
      reader.readAsDataURL(image);
    }
  }

  async getImageFromService() {
    this.imageLoaded = false;
    let data = await this.logbookItemDataService.getImage(this.fileId);
    this.createImageFromBlob(data);
    this.showThumbnail();
    this.uploadThumbnailFile = null;
  }

  close() {
    this.dialogRef.close();
  }

  async addLogbook($event) {
    if (this.optionsFormGroup.invalid) {
      console.log('form invalid');
      const invalidKeys = [];
      for (const key in this.optionsFormGroup.controls) {
        if (this.getForm(key).invalid) {
          invalidKeys.push(key);
          this.getForm(key).setErrors({ required: true });
        }
      }
      this.snackBar.showSnackbarMessage(`Invalid keys: '${invalidKeys}'`, 'warning');
      return;
    }

    let logbookId: string = null;
    if (this.logbook != null && this.logbook.id) {
      logbookId = this.logbook.id;
    }
    this.logbook = {
      name: this.getForm('title').value,
      location: this.getForm('location').value,
      ownerGroup: this.getForm('ownerGroup').value,
      accessGroups: this.accessGroups.value,
      isPrivate: this.getForm('isPrivate').value,
      description: this.getForm('description').value,
    };

    let fileData: { id: string };
    // now that we have the id, let's upload the image
    if (this.uploadThumbnailFile != null) {
      // upload selected file
      let formData = new FormData();
      if (this.logbook.ownerGroup)
        formData.append('fields', JSON.stringify({ accessGroups: [this.logbook.ownerGroup] }));
      formData.append('file', this.uploadThumbnailFile);
      fileData = await this.logbookDataService.uploadLogbookThumbnail(formData);
    }

    this.logbook.thumbnail = fileData?.id ?? this.fileId;

    if (logbookId != null) {
      // update logbook
      try {
        await this.logbookDataService.patchLogbook(logbookId, this.logbook);
      } catch (error) {
        console.error('Failed to update logbook', error?.message ?? String(error));
        this.snackBar.showSnackbarMessage(
          'Error while updating the logbook. If the error persists contact an administrator',
          'warning',
        );
        return;
      } finally {
        this.logbook.id = logbookId;
      }
      this.snackBar.showSnackbarMessage('Edit successful', 'resolved');
    } else {
      // create new logbook
      try {
        let data = await this.logbookDataService.postLogbook(this.logbook);
        this.logbook.id = data.id;
      } catch (error) {
        console.error('Failed to create logbook', error?.message ?? String(error));
        this.snackBar.showSnackbarMessage(
          'Error while creating the logbook. If the error persists contact an administrator',
          'warning',
        );
        return;
      }
      this.snackBar.showSnackbarMessage('Creation successful', 'resolved');
    }
    this.dialogRef.close(this.logbook);
  }

  selectLocation(id: any) {
    console.log('locationId:', id.value);
    this.availLocations.forEach((loc) => {
      if (loc.id == id.value) {
        this.selectedLocation = loc;
        console.log(this.selectedLocation);
        if (!this.customImageLoaded) {
          console.log(this.selectedLocation);
          if (this.selectedLocation?.files?.[0]) {
            this.fileId = this.selectedLocation?.files[0].fileId;
            this.getImageFromService();
          } else {
            // make sure to delete the image from previous selections
            this.imageToShow = null;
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
    console.log(this.uploadThumbnailFile);
    this.fileId = this.uploadThumbnailFile.name;
    this.createImageFromBlob(this.uploadThumbnailFile);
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
    this.thumbnailText = 'Change thumbnail';
  }

  hideThumbnail() {
    this.imageLoaded = false;
    this.thumbnailText = 'Add thumbnail';
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach((sub) => {
      sub.unsubscribe();
    });
  }
}

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { UntypedFormBuilder } from '@angular/forms';
import { AddLogbookComponent } from './add-logbook.component';
import { MatDialogModule, MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import {
  MatAutocompleteModule,
  MatAutocompleteSelectedEvent,
} from '@angular/material/autocomplete';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { LogbookDataService, LogbookItemDataService } from '@shared/remote-data.service';
import { of } from 'rxjs';
import { MatChipInputEvent } from '@angular/material/chips';
import { SnackbarService } from 'src/app/core/snackbar.service';
import { IsAllowedService } from '../is-allowed.service';
import { By } from '@angular/platform-browser';
import { MatSelect } from '@angular/material/select';

class UserPreferencesMock {
  userInfo = {
    roles: ['roles'],
  };
}

describe('AddLogbookComponent', () => {
  const mockDialogRef = {
    close: vi.fn().mockName('close'),
  };

  let component: AddLogbookComponent;
  let fixture: ComponentFixture<AddLogbookComponent>;
  let logbookItemDataServiceSpy: any;
  let logbookDataSpy: any;
  let snackBarSpy: Pick<SnackbarService, 'showSnackbarMessage'>;
  let isActionAllowedService: IsAllowedService;

  logbookItemDataServiceSpy = {
    getFile: vi.fn().mockName('LogbookItemDataService.getFile'),
  };
  logbookItemDataServiceSpy.getFile.mockReturnValue([]);

  logbookDataSpy = {
    getLocations: vi.fn().mockName('LogbookDataService.getLocations'),
    patchLogbook: vi.fn().mockName('LogbookDataService.patchLogbook'),
    postLogbook: vi.fn().mockName('LogbookDataService.postLogbook'),
    uploadLogbookThumbnail: vi.fn().mockName('LogbookDataService.uploadLogbookThumbnail'),
  };
  logbookDataSpy.getLocations.mockReturnValue(of([{}]));
  snackBarSpy = {
    showSnackbarMessage: vi.fn().mockName('SnackbarService.showSnackbarMessage'),
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MatDialogModule, MatAutocompleteModule, AddLogbookComponent],
      providers: [
        UntypedFormBuilder,
        { provide: MatDialogRef, useValue: mockDialogRef },
        { provide: MAT_DIALOG_DATA, useValue: null },
        { provide: LogbookItemDataService, useValue: logbookItemDataServiceSpy },
        { provide: UserPreferencesService, useClass: UserPreferencesMock },
        { provide: LogbookDataService, useValue: logbookDataSpy },
        { provide: SnackbarService, useValue: snackBarSpy },
        { provide: IsAllowedService, useClass: isActionAllowedService },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(AddLogbookComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    component.accessGroups.setValue(['startGroup']);
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('the list of locations', () => {
    let answer: (data: unknown[]) => void;
    let refuse: (error: unknown) => void;

    beforeEach(() => {
      logbookDataSpy.getLocations.mockReturnValue(
        new Promise((resolve, reject) => {
          answer = resolve;
          refuse = reject;
        }),
      );
      fixture = TestBed.createComponent(AddLogbookComponent);
      component = fixture.componentInstance;
      fixture.detectChanges();
    });

    afterEach(() => {
      list().close();
      logbookDataSpy.getLocations.mockReturnValue(of([{}]));
    });

    const list = () =>
      fixture.debugElement.query(By.directive(MatSelect)).componentInstance as MatSelect;
    const lines = () =>
      list().options.map((option) => ({ text: option.viewValue, disabled: option.disabled }));
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };

    it('opens while the locations are on their way, and says so', () => {
      expect(lines()).toEqual([{ text: 'Loading locations…', disabled: true }]);
      list().open();
      expect(list().panelOpen).toBe(true);
    });

    it('offers the locations in the open list once they are there', async () => {
      list().open();
      answer([
        {
          subsnippets: [
            { id: 'a', location: 'PX I' },
            { id: 'b', location: 'cSAXS' },
          ],
        },
      ]);
      await settle();
      expect(lines()).toEqual([
        { text: 'PX I', disabled: false },
        { text: 'cSAXS', disabled: false },
      ]);
      expect(list().panelOpen).toBe(true);
    });

    it('says so when no location is set up', async () => {
      answer([]);
      await settle();
      expect(lines()).toEqual([{ text: 'No location is set up yet.', disabled: true }]);
    });

    it('says so when the locations could not be loaded', async () => {
      vi.spyOn(console, 'error').mockReturnValue(undefined);
      refuse(new Error('no answer'));
      await settle();
      expect(lines()).toEqual([{ text: 'The locations could not be loaded.', disabled: true }]);
    });
  });

  describe('saving a new logbook', () => {
    const button = (): HTMLButtonElement =>
      [...fixture.nativeElement.querySelectorAll('button')].find((button: HTMLButtonElement) =>
        button.textContent.includes('Create logbook'),
      );

    beforeEach(() => {
      for (const control of Object.values(component.optionsFormGroup.controls)) {
        control.clearValidators();
        control.updateValueAndValidity();
      }
      component.optionsFormGroup.patchValue({
        title: 'Beamtime',
        location: 'location-1',
        ownerGroup: 'group',
      });
      logbookDataSpy.postLogbook.mockReset();
      mockDialogRef.close.mockClear();
    });

    it('creates one logbook when the button is pressed again while it saves', async () => {
      let created: (value: { id: string }) => void;
      logbookDataSpy.postLogbook.mockReturnValue(new Promise((resolve) => (created = resolve)));
      const first = component.addLogbook(new MouseEvent('click'));
      await component.addLogbook(new MouseEvent('click'));
      fixture.detectChanges();
      expect(button().disabled).toBe(true);
      created({ id: 'lb1' });
      await first;
      expect(logbookDataSpy.postLogbook).toHaveBeenCalledTimes(1);
      expect(mockDialogRef.close).toHaveBeenCalledTimes(1);
    });

    it('can be pressed again after a save that failed', async () => {
      vi.spyOn(console, 'error').mockReturnValue(undefined);
      logbookDataSpy.postLogbook
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce({ id: 'lb1' });
      await component.addLogbook(new MouseEvent('click'));
      expect(mockDialogRef.close).not.toHaveBeenCalled();
      fixture.detectChanges();
      expect(button().disabled).toBe(false);
      await component.addLogbook(new MouseEvent('click'));
      expect(logbookDataSpy.postLogbook).toHaveBeenCalledTimes(2);
      expect(mockDialogRef.close).toHaveBeenCalledTimes(1);
    });
  });

  it('#addAccessGroup', () => {
    const spyUpdate = vi.spyOn(component.optionsFormGroup, 'updateValueAndValidity');
    component.addAccessGroup({ value: 'addAccessGroup ' } as MatChipInputEvent);
    expect(component.accessGroups.value).toEqual(['startGroup', 'addAccessGroup']);
    expect(component.accessGroups.valid).toBe(true);
    component.addAccessGroup({ value: 'any-authenticated-user' } as MatChipInputEvent);
    expect(component.accessGroups.value).toEqual([
      'startGroup',
      'addAccessGroup',
      'any-authenticated-user',
    ]);
    expect(component.accessGroups.valid).toBe(false);
    expect(component.accessGroups.errors.anyAuthGroup).not.toEqual(null);
    expect(spyUpdate).toHaveBeenCalledTimes(2);
  });

  it('#removeAccessGroup', () => {
    component.addAccessGroup({ value: 'any-authenticated-user' } as MatChipInputEvent);
    expect(component.accessGroups.valid).toBe(false);
    const spyUpdate = vi.spyOn(component.optionsFormGroup, 'updateValueAndValidity');
    component.removeAccessGroup('any-authenticated-user');
    expect(component.accessGroups.valid).toBe(true);
    expect(component.accessGroups.value).toEqual(['startGroup']);
    expect(spyUpdate).toHaveBeenCalledTimes(1);
  });

  it('#selectedAccessGroup', () => {
    const spyUpdate = vi.spyOn(component.optionsFormGroup, 'updateValueAndValidity');
    component.selectedAccessGroup({
      option: { viewValue: 'selectedAccessGroup' },
    } as MatAutocompleteSelectedEvent);
    expect(component.accessGroups.value).toEqual(['startGroup', 'selectedAccessGroup']);
    expect(component.accessGroups.valid).toBe(true);
    component.selectedAccessGroup({
      option: { viewValue: 'any-authenticated-user' },
    } as MatAutocompleteSelectedEvent);
    expect(component.accessGroups.value).toEqual([
      'startGroup',
      'selectedAccessGroup',
      'any-authenticated-user',
    ]);
    expect(component.accessGroups.valid).toBe(false);
    expect(component.accessGroups.errors.anyAuthGroup).not.toEqual(null);
    expect(spyUpdate).toHaveBeenCalledTimes(2);
  });

  it('should test getForm', () => {
    expect(component['getForm']('accessGroups').value).toEqual(['startGroup']);
    expect(component['getForm']('floatLabel').value).toEqual('auto');
    expect(component['getForm']('title').value).toEqual('');
  });

  it('should test setForm', () => {
    component['logbook'] = { ownerGroup: 'testOwner', name: 'a' };
    component['setForm']('ownerGroup');
    component['setForm']('title', 'name');
    expect(component['getForm']('ownerGroup').value).toEqual('testOwner');
    expect(component['getForm']('title').value).toEqual('a');
  });

  [true, false].forEach((t, i) => {
    it(`should test setOwnerGroupWithEditability ${i}`, () => {
      component['logbook'] = { ownerGroup: 'ownerGroup' };
      vi.spyOn(component['isActionAllowed'], 'canChangeOwnerGroup').mockReturnValue(t);
      component['setOwnerGroupWithEditability']();
      expect(component['getForm']('ownerGroup').disabled).toEqual(!t);
    });
  });

  [true, false].forEach((t, i) => {
    it(`should test setWithEditability ${i}`, () => {
      component['logbook'] = { name: 'a', location: 'b' };
      component['isActionAllowed'].tooltips.expired = t ? 'Expired' : '';
      component['setWithEditability']('title');
      component['setWithEditability']('location');
      expect(component['getForm']('title').disabled).toEqual(t);
      expect(component['getForm']('location').disabled).toEqual(t);
    });
  });

  it('should test setDefaults on creation', () => {
    component['userPreferences'].userInfo.roles.push('any-authenticated-user');
    const accessGroupsValidatorsSpy = vi
      .spyOn(component.accessGroups, 'addValidators')
      .mockReturnValue(undefined);
    const ownerGroupValidatorsSpy = vi
      .spyOn(component['getForm']('ownerGroup'), 'addValidators')
      .mockReturnValue(undefined);
    component['setDefaults']();
    expect(component.accessGroupsAvail).toEqual(['roles']);
    expect(accessGroupsValidatorsSpy).toHaveBeenCalledTimes(1);
    expect(ownerGroupValidatorsSpy).toHaveBeenCalledTimes(2);
  });

  [
    { input: { isAdmin: true }, output: 0 },
    { input: { isAdmin: false }, output: 1 },
    { input: { expired: 'expired' }, output: true },
    { input: { expired: undefined }, output: false },
  ].forEach((t, i) => {
    it(`should test setDefaults on update ${i}`, () => {
      component.logbook = {
        ownerGroup: 'ownerGroup',
        accessGroups: ['accessGroups'],
        name: 'name',
        location: 'location',
        description: 'description',
        isPrivate: true,
      };
      const ownerGroupValidatorsSpy = vi
        .spyOn(component['getForm']('ownerGroup'), 'addValidators')
        .mockReturnValue(undefined);
      vi.spyOn(component['isActionAllowed'], 'isAdmin').mockReturnValue(t.input.isAdmin);
      vi.spyOn(component['isActionAllowed'], 'isNotExpired').mockReturnValue(undefined);
      vi.spyOn(component['isActionAllowed'], 'canChangeOwnerGroup').mockReturnValue(undefined);
      component['isActionAllowed'].tooltips.expired = t.input.expired;
      component['setDefaults']();
      expect(component['getForm']('ownerGroup').value).toEqual('ownerGroup');
      expect(component['getForm']('title').value).toEqual('name');
      expect(component['getForm']('description').value).toEqual('description');
      expect(component['getForm']('location').value).toEqual('location');
      expect(component['getForm']('isPrivate').value).toEqual(true);
      expect(component.accessGroups.value).toEqual(['accessGroups']);
      if ('isAdmin' in t.input)
        expect(ownerGroupValidatorsSpy).toHaveBeenCalledTimes(t.output as number);
      if ('expired' in t.input) {
        expect(component['getForm']('description').disabled).toEqual(t.output as boolean);
        expect(component['getForm']('title').disabled).toEqual(t.output as boolean);
        expect(component['getForm']('location').disabled).toEqual(t.output as boolean);
        expect(component['getForm']('isPrivate').disabled).toEqual(t.output as boolean);
      }
    });
  });
});

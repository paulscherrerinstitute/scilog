import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ViewSettingsComponent } from './view-settings.component';
import { ViewEditComponent } from './view-edit/view-edit.component';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { LogbookDataService, ViewDataService } from '@shared/remote-data.service';
import { ViewsService } from '@shared/views.service';
import { UntypedFormBuilder } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { of } from 'rxjs';

class UserPreferencesMock {
  userInfo = {
    roles: ['roles'],
    username: 'myname',
  };
}

describe('ViewSettingsComponent', () => {
  let component: ViewSettingsComponent;
  let fixture: ComponentFixture<ViewSettingsComponent>;
  let logbookSpy: any;
  let logbookDataSpy: any;
  let viewDataSpy: any;
  let viewSpy: any;

  viewSpy = {
    views: vi.fn().mockName('ViewsService.views'),
  };
  viewSpy.views.mockReturnValue([]);

  logbookSpy = {
    logbookInfo: vi.fn().mockName('LogbookInfoService.logbookInfo'),
  };
  logbookSpy.logbookInfo.mockReturnValue([]);

  logbookDataSpy = {
    getLocations: vi.fn().mockName('LogbookDataService.getLocations'),
  };
  logbookDataSpy.getLocations.mockReturnValue([{}]);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ViewSettingsComponent],
      providers: [
        UntypedFormBuilder,
        { provide: LogbookInfoService, useValue: logbookSpy },
        { provide: UserPreferencesService, useClass: UserPreferencesMock },
        { provide: LogbookDataService, useValue: logbookDataSpy },
        { provide: ViewDataService, useValue: viewDataSpy },
        { provide: ViewsService, useValue: viewSpy },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(ViewSettingsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    logbookDataSpy.getLocations.mockReturnValue(of([{}]).toPromise());
    expect(component).toBeTruthy();
  });

  describe('saving a new view', () => {
    let created: any;

    beforeEach(() => {
      viewSpy.view = { configuration: { widgetConfig: [], isTemplate: false } };
      viewSpy.addSavedView = vi.fn();
      created = { id: 'new', name: 'Test A', configuration: viewSpy.view.configuration };
      component['viewDataService'] = { postView: vi.fn().mockResolvedValue(created) } as any;
      component.viewFormGroup.get('name').setValue('Test A');
    });

    it('lists it for editing and in the views menu', async () => {
      await component.saveLogbook();
      expect(component.views.map((view) => view.id)).toContain('new');
      expect(viewSpy.addSavedView).toHaveBeenCalledWith(created);
      expect(component.saveMessage).toBe('View saved');
    });

    it('creates it once when Save is pressed twice', async () => {
      await Promise.all([component.saveLogbook(), component.saveLogbook()]);
      expect(component['viewDataService'].postView).toHaveBeenCalledTimes(1);
    });
  });

  it('renames a view of the location without moving it, though the locations come late', async () => {
    let locations: (value: unknown) => void;
    const patchView = vi.fn().mockResolvedValue({});
    const shared = {
      id: 'shared',
      name: 'Shift',
      ownerGroup: 'staff',
      parentId: 'beamline',
      configuration: { widgetConfig: [], isTemplate: false },
    };
    await TestBed.resetTestingModule()
      .configureTestingModule({
        imports: [ViewSettingsComponent],
        providers: [
          {
            provide: LogbookInfoService,
            useValue: { logbookInfo: { id: 'book', location: 'beamline' } },
          },
          { provide: UserPreferencesService, useClass: UserPreferencesMock },
          {
            provide: LogbookDataService,
            useValue: { getLocations: () => new Promise((resolve) => (locations = resolve)) },
          },
          { provide: ViewDataService, useValue: { patchView } },
          { provide: ViewsService, useValue: { views: [shared], updateSavedView: vi.fn() } },
        ],
      })
      .compileComponents();
    const settings = TestBed.createComponent(ViewSettingsComponent);
    settings.detectChanges();
    locations([{ subsnippets: [{ id: 'beamline', location: 'X1', ownerGroup: 'staff' }] }]);
    await settings.whenStable();
    settings.nativeElement.querySelectorAll('[role="tab"]')[1].click();
    settings.detectChanges();
    await settings.whenStable();
    settings.detectChanges();

    const edit: ViewEditComponent = settings.debugElement.query(
      By.directive(ViewEditComponent),
    ).componentInstance;
    expect(edit.availLocations).toHaveLength(1);
    edit.selectView({ value: 'shared' });
    edit.editFormGroup.get('name').setValue('Night shift');
    await edit.saveLogbook();

    expect(patchView).toHaveBeenCalledTimes(1);
    const [changes, id] = patchView.mock.lastCall;
    expect(id).toBe('shared');
    expect(changes.name).toBe('Night shift');
    expect(changes).not.toHaveProperty('parentId');
  });

  it('should retrieve logbook data', async () => {
    logbookDataSpy.getLocations.mockReturnValue(of([{ subsnippets: [] }]).toPromise());
    vi.spyOn(component, 'setDefaults').mockReturnValue(undefined);
    await component.getData();
    expect(component['logbookDataService'].getLocations).toHaveBeenCalled();
    expect(component.setDefaults).toHaveBeenCalledTimes(1);
  });

  // it('should set defaults', ()=>{
  //   component.setDefaults();
  //   expect(component.viewFormGroup.get('name').value).toEqual(component['userPreferences'].userInfo.username);
  //   expect(component.viewFormGroup.get('ownerGroup').value).toEqual(component['userPreferences'].userInfo.username);
  //   expect(component.viewFormGroup.get('location').value).toEqual(component.currentLocation.id);

  // })
});

import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ViewSettingsComponent } from './view-settings.component';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { LogbookDataService, ViewDataService } from '@shared/remote-data.service';
import { ViewsService } from '@shared/views.service';
import { UntypedFormBuilder } from '@angular/forms';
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
    getLocations$: vi.fn().mockName('LogbookDataService.getLocations$'),
  };
  logbookDataSpy.getLocations$.mockReturnValue(of([{}]));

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
    logbookDataSpy.getLocations$.mockReturnValue(of([{}]));
    expect(component).toBeTruthy();
  });

  it('loads the matching location and applies the profile defaults', async () => {
    const locations = [{ id: 'other' }, { id: 'beam', ownerGroup: 'staff' }, { id: 'third' }];
    component.logbook = { id: 'book', location: 'beam' };
    logbookDataSpy.getLocations$.mockClear().mockReturnValueOnce(of([{ subsnippets: locations }]));

    await component.getData();

    expect(logbookDataSpy.getLocations$).toHaveBeenCalledTimes(1);
    expect(component.availLocations).toEqual(locations);
    expect(component.viewFormGroup.value).toMatchObject({
      name: 'myname',
      ownerGroup: 'myname',
      location: 'beam',
    });
  });
});

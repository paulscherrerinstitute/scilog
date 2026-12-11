import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ViewEditComponent } from './view-edit.component';
import { UntypedFormBuilder } from '@angular/forms';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { ViewDataService } from '@shared/remote-data.service';
import { MatAutocomplete } from '@angular/material/autocomplete';
import { ViewsService } from '@shared/views.service';

class UserPreferencesMock {
  userInfo = {
    roles: ['roles'],
  };
}

describe('ViewEditComponent', () => {
  let component: ViewEditComponent;
  let fixture: ComponentFixture<ViewEditComponent>;
  let viewDataServiceSpy: any;
  viewDataServiceSpy = {
    getViews: vi.fn().mockName('ViewDataService.getViews'),
    patchView: vi.fn().mockName('ViewDataService.patchView'),
    postView: vi.fn().mockName('ViewDataService.postView'),
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        UntypedFormBuilder,
        { provide: UserPreferencesService, useClass: UserPreferencesMock },
        { provide: ViewDataService, useValue: viewDataServiceSpy },
      ],
      imports: [MatAutocomplete, ViewEditComponent],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(ViewEditComponent);
    component = fixture.componentInstance;
    component['availLocations'] = [];
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('saving the chosen view', () => {
    const shift = { widgetConfig: [], isTemplate: false };
    const open = { widgetConfig: [], isTemplate: true };
    let views: any[];

    beforeEach(() => {
      viewDataServiceSpy.patchView.mockReset().mockResolvedValue({});
      views = [
        { id: 'a', name: 'Shift', ownerGroup: 'roles', accessGroups: ['p1'], configuration: shift },
        { id: 'b', name: 'Other', ownerGroup: 'roles', accessGroups: [], configuration: shift },
      ];
      component.views = views;
      component.currentView = { id: 'open', name: 'Open', configuration: open } as any;
      component.logbook = { id: 'logbook' } as any;
      component.selectView({ value: 'a' });
    });

    it('leaves its layout alone unless the current one is to be applied', async () => {
      await component.saveLogbook();
      expect(viewDataServiceSpy.patchView.mock.lastCall[1]).toBe('a');
      expect(viewDataServiceSpy.patchView.mock.lastCall[0]).not.toHaveProperty('configuration');

      component.editFormGroup.get('applyCurrentView').setValue(true);
      await component.saveLogbook();
      expect(viewDataServiceSpy.patchView.mock.lastCall[0].configuration).toBe(open);
    });

    it('moves it only when its owner group changes', async () => {
      const owner = component.editFormGroup.get('ownerGroup');
      const sent = () => viewDataServiceSpy.patchView.mock.lastCall[0].parentId;
      component.logbook = { id: 'logbook', location: 'beamline' } as any;
      component.availLocations = [
        { id: 'elsewhere', ownerGroup: 'p1' },
        { id: 'beamline', ownerGroup: 'staff' },
      ];
      views[0].parentId = 'beamline';

      component.editFormGroup.get('name').setValue('Night shift');
      await component.saveLogbook();
      expect(viewDataServiceSpy.patchView.mock.lastCall[0]).not.toHaveProperty('parentId');
      expect(views[0].parentId).toBe('beamline');

      owner.setValue('p1');
      await component.saveLogbook();
      expect(sent()).toBe('logbook');

      owner.setValue('staff');
      await component.saveLogbook();
      expect(sent()).toBe('beamline');
    });

    it('shows what was saved when it is chosen again', async () => {
      component.editFormGroup.get('name').setValue('Night shift');
      component.accessGroupsSelected.push('p2');
      await component.saveLogbook();
      component.selectView({ value: 'b' });
      component.selectView({ value: 'a' });
      expect(component.editFormGroup.get('name').value).toBe('Night shift');
      expect(component.accessGroupsSelected).toEqual(['p1', 'p2']);
      expect(views[1].accessGroups).toEqual([]);
    });

    it('tells the rest of the page about the saved view', async () => {
      const shared = TestBed.inject(ViewsService);
      shared.views = structuredClone(views);
      component.editFormGroup.get('name').setValue('Night shift');
      component.editFormGroup.get('applyCurrentView').setValue(true);
      await component.saveLogbook();
      expect(shared.views[0].name).toBe('Night shift');
      expect(shared.views[0].configuration).toEqual(open);
      expect(shared.views[0].configuration).not.toBe(open);
    });

    it('sends one save at a time', async () => {
      let finish: () => void;
      viewDataServiceSpy.patchView.mockReturnValueOnce(new Promise<void>((r) => (finish = r)));
      component.editFormGroup.get('name').setValue('First');
      const first = component.saveLogbook();
      component.editFormGroup.get('name').setValue('Second');
      await component.saveLogbook();
      expect(viewDataServiceSpy.patchView).toHaveBeenCalledTimes(1);
      finish();
      await first;
      expect(views[0].name).toBe('First');
      await component.saveLogbook();
      expect(viewDataServiceSpy.patchView).toHaveBeenCalledTimes(2);
      expect(views[0].name).toBe('Second');
    });

    it('keeps the old values and says so when saving fails', async () => {
      viewDataServiceSpy.patchView.mockRejectedValueOnce(new Error('offline'));
      component.editFormGroup.get('name').setValue('Night shift');
      await component.saveLogbook();
      expect(views[0].name).toBe('Shift');
      expect(component.saveFailed).toBe(true);
      expect(component.saving).toBe(false);
    });
  });
});

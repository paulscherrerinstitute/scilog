import { of } from 'rxjs';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ViewEditComponent } from './view-edit.component';
import { UntypedFormBuilder } from '@angular/forms';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { ViewDataService } from '@shared/remote-data.service';
import { ViewsService } from '@shared/views.service';
import { deferred } from 'src/testing/deferred';
import { MatAutocomplete } from '@angular/material/autocomplete';

class UserPreferencesMock {
  userInfo = {
    roles: ['roles'],
    username: 'alice',
  };
}

describe('ViewEditComponent', () => {
  let component: ViewEditComponent;
  let fixture: ComponentFixture<ViewEditComponent>;
  let viewDataServiceSpy: any;
  viewDataServiceSpy = {
    getViews$: vi.fn().mockName('ViewDataService.getViews$'),
    patchView: vi.fn().mockName('ViewDataService.patchView'),
    postView: vi.fn().mockName('ViewDataService.postView'),
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        UntypedFormBuilder,
        { provide: UserPreferencesService, useClass: UserPreferencesMock },
        {
          provide: ViewDataService,
          useValue: viewDataServiceSpy,
        },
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

  it('accepts the selected view’s own name and blocks another view’s name', async () => {
    const service = TestBed.inject(ViewsService);
    const views = ['A', 'B'].map((id) => ({
      id,
      name: id,
      ownerGroup: 'roles',
      parentId: 'book',
      configuration: { isTemplate: true, widgetConfig: [] },
    }));
    viewDataServiceSpy.getViews$.mockReturnValueOnce(of(views));
    viewDataServiceSpy.patchView.mockReset();
    service.setLogbook({ id: 'book' });
    TestBed.tick();
    await fixture.whenStable();
    component.selectView({ value: 'A' });
    const name = component.editFormGroup.get('name');
    expect(name.value).toBe('A');
    expect(name.valid).toBe(true);
    component.feedback.show('Changes saved');
    name.setValue('B');
    expect(name.hasError('existingName')).toBe(true);
    expect(component.feedback.result()).toBeFalsy();
    await component.saveLogbook();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('mat-error').textContent).toContain(
      'A view with this name already exists.',
    );
    expect(viewDataServiceSpy.patchView).not.toHaveBeenCalled();
    component.selectView({ value: 'B' });
    expect(name.valid).toBe(true);
  });

  it('restores the original parent when the user undoes an unconfirmed move', async () => {
    const service = TestBed.inject(ViewsService);
    const original = {
      id: 'v',
      parentId: 'book',
      name: 'Day',
      ownerGroup: 'roles',
      configuration: { isTemplate: false, widgetConfig: [] },
    };
    viewDataServiceSpy.getViews$.mockReturnValueOnce(of([original])).mockReturnValueOnce(of([]));
    component.logbook = { id: 'book', location: 'beam' };
    component.availLocations = [{ id: 'beam', ownerGroup: 'staff' }];
    service.setLogbook(component.logbook);
    TestBed.tick();
    await fixture.whenStable();
    component.selectView({ value: 'v' });
    const owner = component.editFormGroup.get('ownerGroup');
    owner.setValue('staff');
    viewDataServiceSpy.patchView.mockReset().mockRejectedValueOnce(new Error('lost'));
    await component.saveLogbook();
    expect(viewDataServiceSpy.patchView).toHaveBeenCalledWith(
      expect.objectContaining({ parentId: 'beam' }),
      'v',
    );
    const stored = {
      ...original,
      parentId: 'beam',
      ownerGroup: 'staff',
      description: 'authoritative',
    };
    viewDataServiceSpy.getViews$.mockReturnValueOnce(of([])).mockReturnValueOnce(of([stored]));
    owner.setValue('roles');
    await component.saveLogbook();
    expect(viewDataServiceSpy.patchView).toHaveBeenLastCalledWith(
      expect.objectContaining({ parentId: 'book', ownerGroup: 'roles' }),
      'v',
    );
    expect(component.selectedView).toMatchObject({
      parentId: 'book',
      description: 'authoritative',
    });
  });

  it('guards a reopened editor until the earlier save settles and resets layout replacement per selection', async () => {
    const service = TestBed.inject(ViewsService);
    const view = (id: string) => ({
      id,
      name: id,
      ownerGroup: 'roles',
      accessGroups: ['roles', 'retained'],
      parentId: 'book',
      configuration: { isTemplate: id === 'a', widgetConfig: [] },
    });
    viewDataServiceSpy.getViews$.mockReturnValueOnce(of([view('a'), view('b')]));
    service.setLogbook({ id: 'book' });
    TestBed.tick();
    await fixture.whenStable();
    const setup = (editor: ViewEditComponent) => {
      editor.logbook = { id: 'book' };
      editor.availLocations = [];
      editor.selectView({ value: 'b' });
    };
    setup(component);
    const request = deferred();
    viewDataServiceSpy.patchView.mockReset().mockReturnValueOnce(request.promise);
    component.editFormGroup.get('applyCurrentView').setValue(true);
    component.editFormGroup.get('name').setValue('First');
    expect(component.accessGroupsSelected).toEqual(['roles', 'retained']);
    component.removeAccessGroup('roles');
    const saving = component.saveLogbook();
    fixture.destroy();
    const next = TestBed.createComponent(ViewEditComponent);
    next.detectChanges();
    const editor = next.componentInstance;
    setup(editor);
    expect(editor.selectedView.id).toBe('b');
    await editor.saveLogbook();
    expect(viewDataServiceSpy.patchView).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        name: 'First',
        configuration: view('a').configuration,
        accessGroups: ['retained'],
      }),
      'b',
    );
    request.resolve();
    await saving;
    expect(service.views()[1].name).toBe('First');
    editor.selectView({ value: 'b' });
    expect(editor.editFormGroup.get('name').value).toBe('First');
    editor.editFormGroup.get('name').setValue('Second');
    await editor.saveLogbook();
    expect(viewDataServiceSpy.patchView).toHaveBeenCalledTimes(2);
    expect(viewDataServiceSpy.patchView).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'Second', accessGroups: ['retained'] }),
      'b',
    );
    expect(service.views()[1].accessGroups).toEqual(['retained']);
    editor.editFormGroup.get('applyCurrentView').setValue(true);
    editor.selectView({ value: 'a' });
    await editor.saveLogbook();
    expect(viewDataServiceSpy.patchView.mock.lastCall[1]).toBe('a');
    expect(viewDataServiceSpy.patchView.mock.lastCall[0]).not.toHaveProperty('configuration');
  });

  it('says so and keeps the changes when saving fails', async () => {
    const view = { id: 'a', name: 'a', ownerGroup: 'roles', accessGroups: [], parentId: 'book' };
    viewDataServiceSpy.getViews$.mockReturnValueOnce(
      of([{ ...view, configuration: { isTemplate: false, widgetConfig: [] } }]),
    );
    TestBed.inject(ViewsService).setLogbook({ id: 'book' });
    TestBed.tick();
    await fixture.whenStable();
    component.logbook = { id: 'book' };
    component.availLocations = [];
    component.selectView({ value: 'a' });
    component.editFormGroup.get('name').setValue('Night shift');
    viewDataServiceSpy.patchView.mockReset().mockRejectedValueOnce(new Error('offline'));
    await component.saveLogbook();
    fixture.detectChanges();
    const saved: HTMLElement = fixture.nativeElement.querySelector('.edit__saved--failed');
    expect(saved.textContent).toContain('The changes were not saved. Try again.');
    expect(component.editFormGroup.get('name').value).toBe('Night shift');
  });
});

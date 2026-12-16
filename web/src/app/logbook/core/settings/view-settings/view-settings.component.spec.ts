import { of, throwError } from 'rxjs';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { LogbookDataService } from '@shared/remote-data.service';
import { ViewsService } from '@shared/views.service';
import { ViewSettingsComponent } from './view-settings.component';

describe('ViewSettingsComponent', () => {
  const getLocations$ = vi.fn();
  beforeEach(() => {
    getLocations$.mockReset().mockReturnValue(
      of([
        {
          subsnippets: [
            { id: 'other', ownerGroup: 'other' },
            { id: 'beam', ownerGroup: 'staff' },
            { id: 'third', ownerGroup: 'third' },
          ],
        },
      ]),
    );
    TestBed.configureTestingModule({
      imports: [ViewSettingsComponent],
      providers: [
        {
          provide: LogbookInfoService,
          useValue: { logbookInfo: { id: 'book', location: 'beam', ownerGroup: 'staff' } },
        },
        {
          provide: UserPreferencesService,
          useValue: { userInfo: { username: 'alice', roles: ['staff', 'alice'] } },
        },
        { provide: LogbookDataService, useValue: { getLocations$ } },
        {
          provide: ViewsService,
          useValue: { view: () => null, editableViews: () => [], savingView: () => false },
        },
      ],
    });
  });

  it('waits for a logbook and preserves edits during same-book refreshes', async () => {
    const book = signal<{ id: string; location: string } | null>(null);
    TestBed.overrideProvider(LogbookInfoService, {
      useValue: {
        get logbookInfo() {
          return book();
        },
      },
    });
    const fixture = TestBed.createComponent(ViewSettingsComponent);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.views__form input').value).toBe('');
    book.set({ id: 'one', location: 'beam' });
    await fixture.whenStable();
    const name = fixture.componentInstance.viewFormGroup.get('name');
    expect(name.value).toBe('alice');
    name.setValue('draft');
    book.set({ id: 'one', location: 'beam' });
    await fixture.whenStable();
    expect(name.value).toBe('draft');
    book.set({ id: 'other', location: 'unknown' });
    await fixture.whenStable();
    expect(name.value).toBe('alice');
    expect(fixture.componentInstance.viewFormGroup.get('shareWithLocation').disabled).toBe(true);
  });

  it('uses the profile and matching location to initialize sharing', async () => {
    const fixture = TestBed.createComponent(ViewSettingsComponent);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.availLocations.map((location) => location.id)).toEqual([
      'other',
      'beam',
      'third',
    ]);
    const form = fixture.componentInstance.viewFormGroup;
    expect(form.value).toMatchObject({
      name: 'alice',
      ownerGroup: 'alice',
      location: 'beam',
      shareWithLocation: false,
    });
    expect(form.get('shareWithLocation').enabled).toBe(true);
    const createView = vi.fn().mockResolvedValue(true);
    Object.assign(TestBed.inject(ViewsService), {
      view: () => ({ configuration: {} }),
      createView,
    });
    fixture.detectChanges();
    await fixture.whenStable();
    const toggles = fixture.nativeElement.querySelectorAll('mat-slide-toggle button');
    toggles[1].click();
    await fixture.whenStable();
    expect(form.value.shareWithLogbook).toBe(true);
    form.patchValue({ enableAdvanced: true, ownerGroup: 'alice' });
    form.patchValue({ enableAdvanced: false });
    await fixture.componentInstance.saveLogbook();
    expect(createView).toHaveBeenLastCalledWith(
      expect.objectContaining({ ownerGroup: 'staff', parentId: 'beam' }),
    );
    toggles[0].click();
    await fixture.whenStable();
    expect(form.value.shareWithLocation).toBe(false);
    form.patchValue({ name: 'Personal' });
    await fixture.componentInstance.saveLogbook();
    expect(createView).toHaveBeenLastCalledWith(
      expect.objectContaining({ ownerGroup: 'alice', parentId: 'book' }),
    );
    toggles[0].click();
    await fixture.whenStable();
    form.patchValue({ name: 'Shared' });
    await fixture.componentInstance.saveLogbook();
    expect(createView).toHaveBeenLastCalledWith(
      expect.objectContaining({ ownerGroup: 'staff', parentId: 'book' }),
    );
  });

  it('enables saving a draft when a rename frees its name', async (): Promise<void> => {
    const editableViews = signal([{ id: 'a', name: 'Night shift' }]);
    const savingView = signal(true);
    Object.assign(TestBed.inject(ViewsService), {
      view: () => ({ configuration: {} }),
      editableViews,
      savingView,
    });
    const fixture = TestBed.createComponent(ViewSettingsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    const name = fixture.componentInstance.viewFormGroup.get('name');
    name.setValue('Night shift');
    expect(name.hasError('existingName')).toBe(true);

    editableViews.set([{ id: 'a', name: 'Day shift' }]);
    savingView.set(false);
    fixture.detectChanges();
    expect(name.value).toBe('Night shift');
    expect(name.valid).toBe(true);
    expect(fixture.nativeElement.querySelector('.views__actions button').disabled).toBe(false);
  });

  it('preserves a new name entered while the previous view is being saved', async () => {
    Object.assign(TestBed.inject(ViewsService), {
      view: () => ({ configuration: {} }),
      createView: vi.fn().mockResolvedValue(true),
    });
    const fixture = TestBed.createComponent(ViewSettingsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const name = fixture.componentInstance.viewFormGroup.get('name');
    const saving = fixture.componentInstance.saveLogbook();
    expect(TestBed.inject(ViewsService).createView).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'alice' }),
    );
    name.setValue('Night shift');
    await saving;
    expect(name.value).toBe('Night shift');
  });

  it('says so and keeps the name when saving fails', async () => {
    Object.assign(TestBed.inject(ViewsService), {
      view: () => ({ configuration: {} }),
      createView: vi.fn().mockRejectedValue(new Error('offline')),
    });
    const fixture = TestBed.createComponent(ViewSettingsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.viewFormGroup.get('name').setValue('Night shift');
    await fixture.componentInstance.saveLogbook();
    fixture.detectChanges();
    const saved: HTMLElement = fixture.nativeElement.querySelector('.views__saved--failed');
    expect(saved.textContent).toContain('The view was not saved. Try again.');
    expect(fixture.componentInstance.viewFormGroup.get('name').value).toBe('Night shift');
  });

  it('keeps the form available after a failed location load', async () => {
    getLocations$.mockReturnValueOnce(throwError(() => new Error('offline')));
    const fixture = TestBed.createComponent(ViewSettingsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.views__form input')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[role=alert]')).toBeNull();
  });
});

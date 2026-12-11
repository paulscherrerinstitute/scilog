import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';

import { SettingsComponent } from './settings.component';
import { provideRouter, Router } from '@angular/router';
import { Location } from '@angular/common';
import { Component, ChangeDetectionStrategy } from '@angular/core';

describe('SettingsComponent', () => {
  let component: SettingsComponent;
  let fixture: ComponentFixture<SettingsComponent>;
  let router: Router;
  let location: Location;
  const dialogRef = { close: vi.fn() };

  @Component({
    changeDetection: ChangeDetectionStrategy.Eager,
    template: '',
  })
  class DummyComponent {}

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SettingsComponent],
      providers: [
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: MAT_DIALOG_DATA, useValue: 'profileSettings' },
        provideRouter([
          { outlet: 'settings', path: 'profileSettings', component: DummyComponent },
          { outlet: 'settings', path: 'viewSettings', component: DummyComponent },
          { path: '**', component: DummyComponent },
        ]),
      ],
    }).compileComponents();
    router = TestBed.inject(Router);
    location = TestBed.inject(Location);
    router.initialNavigation();
    await router.navigateByUrl('/dashboard');
  });

  const openAt = async (url: string) => {
    await router.navigateByUrl(url);
    fixture = TestBed.createComponent(SettingsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  };

  it('should create', async () => {
    await openAt('/dashboard-item?id=0');
    expect(component).toBeTruthy();
  });

  it('keeps the address of the page, and Back then leads to the page before it', async () => {
    await openAt('/dashboard-item?id=0');
    expect(location.path()).toBe('/dashboard-item(settings:profileSettings)?id=0');
    const [profile, views] = fixture.nativeElement.querySelectorAll('.settings__link');
    for (const [link, section] of [
      [views, 'viewSettings'],
      [profile, 'profileSettings'],
    ]) {
      link.click();
      await fixture.whenStable();
      expect(location.path()).toBe(`/dashboard-item(settings:${section})?id=0`);
    }

    await component.close();
    expect(dialogRef.close).toHaveBeenCalled();
    await vi.waitFor(() => expect(router.url).toBe('/dashboard-item?id=0'));
    location.back();
    await vi.waitFor(() => expect(router.url).toBe('/dashboard'));
  });

  it('takes the settings out of an address that already named them', async () => {
    for (const section of ['profileSettings', 'viewSettings']) {
      await openAt(`/dashboard-item(settings:${section})?id=0`);
      await component.close();
      expect(location.path()).toBe('/dashboard-item?id=0');
      location.back();
      await vi.waitFor(() => expect(router.url).toBe('/dashboard'));
    }
  });
});

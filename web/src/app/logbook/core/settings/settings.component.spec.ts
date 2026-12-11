import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';

import { SettingsComponent } from './settings.component';
import { provideRouter, Router } from '@angular/router';
import { Component, ChangeDetectionStrategy } from '@angular/core';

describe('SettingsComponent', () => {
  let component: SettingsComponent;
  let fixture: ComponentFixture<SettingsComponent>;

  @Component({
    changeDetection: ChangeDetectionStrategy.Eager,
    template: '',
  })
  class DummyComponent {}

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SettingsComponent],
      providers: [
        { provide: MatDialogRef, useValue: {} },
        { provide: MAT_DIALOG_DATA, useValue: 'profileSettings' },
        provideRouter([
          {
            outlet: 'settings',
            path: 'profileSettings',
            component: DummyComponent,
          },
          { path: '*', component: DummyComponent },
        ]),
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(SettingsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('closes without leaving a page that Back would open again', () => {
    TestBed.inject(MatDialogRef).close = vi.fn();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    component.close();
    expect(navigate).toHaveBeenCalledWith([{ outlets: { settings: null } }], { replaceUrl: true });
  });
});

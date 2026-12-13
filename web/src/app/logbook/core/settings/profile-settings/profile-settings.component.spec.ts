import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ProfileSettingsComponent } from './profile-settings.component';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { UntypedFormBuilder } from '@angular/forms';
import { AppConfigService } from 'src/app/app-config.service';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AuthService } from '@shared/auth-services/auth.service';

class UserPreferencesMock {
  userInfo = {
    roles: ['roles'],
  };
}

class AuthServiceMock {
  getScilogToken() {
    return 'mock-token-123';
  }
}

class MatSnackBarMock {
  open() {}
}

const getConfig = () => ({});

describe('ProfileSettingsComponent', () => {
  let component: ProfileSettingsComponent;
  let fixture: ComponentFixture<ProfileSettingsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ProfileSettingsComponent],
      providers: [
        UntypedFormBuilder,
        { provide: UserPreferencesService, useClass: UserPreferencesMock },
        { provide: AppConfigService, useValue: { getConfig } },
        { provide: MatSnackBar, useClass: MatSnackBarMock },
        { provide: AuthService, useClass: AuthServiceMock },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(ProfileSettingsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('copies the token without showing a late message after close', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    try {
      const clipboardSpy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
      const message = vi.spyOn(TestBed.inject(MatSnackBar), 'open');
      const pending = component.copyToClipboard();
      fixture.destroy();
      await pending;
      expect(message).not.toHaveBeenCalled();
      expect(clipboardSpy).toHaveBeenCalledWith('mock-token-123');
    } finally {
      if (descriptor) Object.defineProperty(navigator, 'clipboard', descriptor);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });
});

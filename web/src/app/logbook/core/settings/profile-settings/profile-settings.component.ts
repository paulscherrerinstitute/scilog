import { AvatarComponent } from '@shared/avatar/avatar.component';
import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { UserPreferencesService } from '@shared/user-preferences.service';
import {
  UntypedFormBuilder,
  UntypedFormGroup,
  UntypedFormControl,
  FormsModule,
  ReactiveFormsModule,
} from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { AuthService } from '@shared/auth-services/auth.service';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltip } from '@angular/material/tooltip';
import { UserInfo } from '@model/user-info';
import { initialsOf, toneOf } from '@shared/format/people';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-profile-settings',
  templateUrl: './profile-settings.component.html',
  styleUrls: ['./profile-settings.component.scss'],
  imports: [
    AvatarComponent,
    FormsModule,
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatTooltip,
  ],
})
export class ProfileSettingsComponent implements OnInit {
  formBuilder: UntypedFormBuilder;
  profileFormGroup: UntypedFormGroup;
  tokenVisible = false;

  constructor(
    private userPreferences: UserPreferencesService,
    private authService: AuthService,
    private snackBar: MatSnackBar,
    fb: UntypedFormBuilder,
  ) {
    this.formBuilder = fb;
  }

  ngOnInit(): void {
    this.profileFormGroup = this.formBuilder.group({
      name: new UntypedFormControl({
        value: this.userPreferences.userInfo.firstName,
        disabled: true,
      }),
      lastname: new UntypedFormControl({
        value: this.userPreferences.userInfo.lastName,
        disabled: true,
      }),
      email: new UntypedFormControl({
        value: this.userPreferences.userInfo.email,
        disabled: true,
      }),
      username: new UntypedFormControl({
        value: this.userPreferences.userInfo.email,
        disabled: true,
      }),
      token: new UntypedFormControl({
        value: this.authService.getScilogToken(),
        disabled: true,
      }),
    });
  }

  get user(): UserInfo | undefined {
    return this.userPreferences.userInfo;
  }

  get fullName(): string {
    return [this.user?.firstName, this.user?.lastName].filter(Boolean).join(' ');
  }

  get initials(): string {
    return initialsOf(this.fullName || this.user?.email);
  }

  get tone(): number {
    return toneOf(this.user?.email ?? this.user?.username);
  }

  get groups(): string[] {
    return this.user?.roles ?? [];
  }

  copyToClipboard() {
    const token = this.profileFormGroup.get('token')?.value;
    if (token) {
      navigator.clipboard
        .writeText(token)
        .then(() => {
          this.snackBar.open('Token copied', 'Dismiss', {
            duration: 3000,
            verticalPosition: 'top',
          });
        })
        .catch((err) => {
          console.error('Failed to copy token: ', err);
          this.snackBar.open('The token could not be copied', 'Dismiss', {
            duration: 3000,
            verticalPosition: 'top',
          });
        });
    }
  }
}

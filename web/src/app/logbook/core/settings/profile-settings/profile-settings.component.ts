import { Component, DestroyRef, inject, OnInit } from '@angular/core';
import { AvatarComponent } from '@shared/avatar/avatar.component';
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
  private readonly destroyRef = inject(DestroyRef);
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

  /** Copy the API token and report the result while the dialog is open. */
  async copyToClipboard(): Promise<void> {
    const token = this.profileFormGroup.get('token')?.value;
    if (!token) return;
    let message = 'Token copied';
    try {
      await navigator.clipboard.writeText(token);
    } catch {
      message = 'The token could not be copied';
    }
    if (!this.destroyRef.destroyed) {
      this.snackBar.open(message, 'Dismiss', { duration: 3000, verticalPosition: 'top' });
    }
  }
}

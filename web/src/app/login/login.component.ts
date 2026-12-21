import { firstValueFrom } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Component, Inject, OnInit, signal, DestroyRef, inject } from '@angular/core';
import {
  UntypedFormBuilder,
  UntypedFormGroup,
  Validators,
  FormsModule,
  ReactiveFormsModule,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '@shared/auth-services/auth.service';
import { afterLoginUrl, safeReturnUrl } from '@shared/auth-services/return-url';
import { AppConfig, AppConfigService, LoginPhoto, Oauth2Endpoint } from '../app-config.service';
import { DOCUMENT } from '@angular/common';
import { MatTooltip } from '@angular/material/tooltip';
import { BrandMarkComponent } from '@shared/brand/brand-mark.component';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatFormField, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatIcon } from '@angular/material/icon';
import { LoginPhotosComponent } from './login-photos/login-photos.component';

@Component({
  selector: 'app-login',
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.css'],
  imports: [
    BrandMarkComponent,
    LoginPhotosComponent,
    MatTooltip,
    MatButton,
    FormsModule,
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatInput,
    MatIconButton,
    MatSuffix,
    MatIcon,
  ],
})
export class LoginComponent implements OnInit {
  hide = true;
  form: UntypedFormGroup;
  readonly loginMessage = signal('');
  readonly signingIn = signal(false);
  private readonly destroyRef = inject(DestroyRef);
  showLocal = false;
  appConfig: AppConfig = this.appConfigService.getConfig();
  oAuth2Endpoint: Oauth2Endpoint;
  institute: string = this.appConfig.login?.institute ?? '';
  photos: LoginPhoto[] = this.appConfig.login?.photos ?? [];

  constructor(
    private appConfigService: AppConfigService,
    private fb: UntypedFormBuilder,
    private authService: AuthService,
    private router: Router,
    private route: ActivatedRoute,
    @Inject(DOCUMENT) public document: Document,
  ) {
    this.form = this.fb.group({
      email: ['', Validators.required],
      password: ['', Validators.required],
    });
    this.oAuth2Endpoint = this.appConfig.oAuth2Endpoint;
  }

  ngOnInit(): void {
    if (this.authService.forceReload) {
      window.location.reload();
    }
    this.route.queryParams.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      if (!!params.token) {
        this.authService.setSession({ token: params.token });
        this.returnToPage();
      }
    });
  }

  async login(): Promise<void> {
    const val = this.form.value;
    if (this.signingIn()) return;
    if (!val.email || !val.password) {
      this.loginMessage.set('Enter your user name and your password.');
      return;
    }
    this.signingIn.set(true);
    this.loginMessage.set(' ');
    try {
      const result = await firstValueFrom(
        this.authService.login(val.email, val.password).pipe(takeUntilDestroyed(this.destroyRef)),
        { defaultValue: null },
      );
      if (result && !this.destroyRef.destroyed) this.returnToPage();
    } catch (error) {
      switch (error.statusText) {
        case 'Unknown Error':
          this.loginMessage.set('Sign-in failed: the server cannot be reached.');
          return;
        case 'Unauthorized':
          this.loginMessage.set('User name or password is not correct.');
          return;
        default:
          this.loginMessage.set('Sign-in failed. Try again in a moment.');
          return;
      }
    } finally {
      this.signingIn.set(false);
    }
  }

  redirectOIDC(authURL: string): void {
    const returnUrl = safeReturnUrl(this.route.snapshot.queryParams.returnUrl);
    const query = returnUrl ? `?${new URLSearchParams({ returnUrl })}` : '';
    this.document.location.href = `${this.appConfig.lbBaseURL}/${authURL}/login${query}`;
  }

  private returnToPage(): void {
    this.router.navigateByUrl(afterLoginUrl(this.route.snapshot.queryParams.returnUrl), {
      replaceUrl: true,
    });
  }
}

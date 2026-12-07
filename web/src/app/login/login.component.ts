import { Component, Inject, OnInit, ChangeDetectionStrategy } from '@angular/core';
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
  changeDetection: ChangeDetectionStrategy.Eager,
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
  loginMessage = ' ';
  /** With single sign-on configured, the form for local accounts opens on request. */
  showLocal = false;
  busy = false;
  appConfig: AppConfig = this.appConfigService.getConfig();
  oAuth2Endpoint: Oauth2Endpoint;
  /** What the institute shows on this page. */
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
    this.route.queryParams.subscribe((params) => {
      if (!!params.token) {
        this.authService.setSession({ token: params.token });
        this.returnToPage();
      }
    });
  }

  async login() {
    const val = this.form.value;
    if (!val.email || !val.password) {
      this.loginMessage = 'Enter your user name and your password.';
      return;
    }
    this.busy = true;
    this.loginMessage = ' ';
    try {
      await this.authService.login(val.email, val.password).toPromise();
      this.returnToPage();
    } catch (error) {
      switch (error?.statusText) {
        case 'Unauthorized':
          this.loginMessage = 'User name or password is not correct.';
          break;
        case 'Unknown Error':
          this.loginMessage = 'Sign-in failed: the server cannot be reached.';
          break;
        default:
          this.loginMessage = 'Sign-in failed. Try again in a moment.';
      }
    } finally {
      this.busy = false;
    }
  }

  redirectOIDC(authURL: string) {
    const returnUrl = safeReturnUrl(this.route.snapshot.queryParams.returnUrl);
    const query = returnUrl ? `?${new URLSearchParams({ returnUrl })}` : '';
    this.document.location.href = `${this.appConfig.lbBaseURL}/${authURL}/login${query}`;
  }

  private returnToPage() {
    this.router.navigateByUrl(afterLoginUrl(this.route.snapshot.queryParams.returnUrl), {
      replaceUrl: true,
    });
  }
}

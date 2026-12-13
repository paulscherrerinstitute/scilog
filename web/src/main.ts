import { disableRoutineConsoleOutput } from './production-logging';
import {
  enableProdMode,
  provideAppInitializer,
  inject,
  importProvidersFrom,
  NgZone,
  provideZoneChangeDetection,
} from '@angular/core';

import { environment } from './environments/environment';
import { AppConfigService } from './app/app-config.service';
import {
  FetchBackend,
  HTTP_INTERCEPTORS,
  withInterceptors,
  provideHttpClient,
  withInterceptorsFromDi,
  withXhr,
} from '@angular/common/http';
import { AuthInterceptor } from '@shared/auth-services/auth.interceptor';
import { ConditionalHeadersInterceptor } from '@shared/auth-services/conditional-headers.interceptor';
import { CookieService } from 'ngx-cookie-service';
import { BrowserModule, bootstrapApplication } from '@angular/platform-browser';
import { AppRoutingModule } from './app/app-routing.module';
import { provideAnimations } from '@angular/platform-browser/animations';
import { AppComponent } from './app/app.component';
import { ApiModule, Configuration } from '@scicatproject/scicat-sdk-ts-angular';
import { MAT_ICON_DEFAULT_OPTIONS } from '@angular/material/icon';
import { MAT_FORM_FIELD_DEFAULT_OPTIONS } from '@angular/material/form-field';
import { MAT_TOOLTIP_DEFAULT_OPTIONS } from '@angular/material/tooltip';
import { MAT_SLIDE_TOGGLE_DEFAULT_OPTIONS } from '@angular/material/slide-toggle';
import { OVERLAY_DEFAULT_CONFIG } from '@angular/cdk/overlay';

const appConfigInitializerFn = (appConfig: AppConfigService) => {
  return () => appConfig.loadAppConfig();
};

const apiConfigurationFn = (configurationService: AppConfigService) =>
  new Configuration({
    basePath: configurationService.getScicatSettings().lbBaseURL,
  });

declare const SCILOG_ZONELESS: boolean;
const zoneless = typeof SCILOG_ZONELESS !== 'undefined' && SCILOG_ZONELESS;
if (zoneless && 'Zone' in globalThis) throw new Error('Unexpected Zone.js polyfill');

if (environment.production) {
  disableRoutineConsoleOutput();
  enableProdMode();
}

bootstrapApplication(AppComponent, {
  providers: [
    ...(zoneless ? [] : [provideZoneChangeDetection()]),
    importProvidersFrom(BrowserModule, AppRoutingModule, ApiModule),
    AppConfigService,
    provideAppInitializer(() => {
      if (inject(NgZone).run(() => NgZone.isInAngularZone()) === zoneless)
        throw new Error('Angular scheduling mode differs from the selected build');
      const initializerFn = appConfigInitializerFn(inject(AppConfigService));
      return initializerFn();
    }),
    {
      provide: HTTP_INTERCEPTORS,
      useClass: ConditionalHeadersInterceptor,
      multi: true,
    },
    {
      provide: HTTP_INTERCEPTORS,
      useClass: AuthInterceptor,
      multi: true,
    },
    CookieService,
    provideHttpClient(
      withXhr(),
      withInterceptorsFromDi(),
      // XHR cannot keep a lock release alive across navigation.
      withInterceptors([
        (request, next) =>
          request.keepalive ? inject(FetchBackend).handle(request) : next(request),
      ]),
    ),
    provideAnimations(),
    { provide: MAT_ICON_DEFAULT_OPTIONS, useValue: { fontSet: 'material-symbols-rounded' } },
    {
      provide: MAT_FORM_FIELD_DEFAULT_OPTIONS,
      useValue: { appearance: 'outline', subscriptSizing: 'dynamic' },
    },
    {
      provide: MAT_TOOLTIP_DEFAULT_OPTIONS,
      useValue: { showDelay: 450, hideDelay: 0, touchendHideDelay: 1200 },
    },
    { provide: MAT_SLIDE_TOGGLE_DEFAULT_OPTIONS, useValue: { hideIcon: true } },
    { provide: OVERLAY_DEFAULT_CONFIG, useValue: { usePopover: false } },
    {
      provide: Configuration,
      useFactory: apiConfigurationFn,
      deps: [AppConfigService],
      multi: false,
    },
  ],
}).catch((err) => console.error(err));

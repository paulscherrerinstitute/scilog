import { disableRoutineConsoleOutput } from './production-logging';
import {
  enableProdMode,
  provideAppInitializer,
  inject,
  importProvidersFrom,
  provideZoneChangeDetection,
} from '@angular/core';

import { environment } from './environments/environment';
import { AppConfigService } from './app/app-config.service';
import {
  HTTP_INTERCEPTORS,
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

if (environment.production) {
  disableRoutineConsoleOutput();
  enableProdMode();
}

bootstrapApplication(AppComponent, {
  providers: [
    provideZoneChangeDetection(),
    importProvidersFrom(BrowserModule, AppRoutingModule, ApiModule),
    AppConfigService,
    provideAppInitializer(() => {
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
    provideHttpClient(withXhr(), withInterceptorsFromDi()),
    provideAnimations(),
    // Icons come from the Material Symbols font; form fields are outlined and only take the room
    // their hint or error needs; tooltips wait a moment so they do not flicker while passing by.
    { provide: MAT_ICON_DEFAULT_OPTIONS, useValue: { fontSet: 'material-symbols-rounded' } },
    {
      provide: MAT_FORM_FIELD_DEFAULT_OPTIONS,
      useValue: { appearance: 'outline', subscriptSizing: 'dynamic' },
    },
    {
      provide: MAT_TOOLTIP_DEFAULT_OPTIONS,
      useValue: { showDelay: 450, hideDelay: 0, touchendHideDelay: 1200 },
    },
    // Switches say on or off by position and colour; the tick and dash in the handle only add noise.
    { provide: MAT_SLIDE_TOGGLE_DEFAULT_OPTIONS, useValue: { hideIcon: true } },
    // Dialogs, menus and the viewer stay in the overlay container and stack by z-index. The
    // default puts them in the browser's top layer, and nothing on the page is painted over that:
    // the editor's own pop-ups live on <body> (the link form, the bars of a picture and a table,
    // the lists for @ and :), so they opened behind every dialog that holds an editor.
    { provide: OVERLAY_DEFAULT_CONFIG, useValue: { usePopover: false } },
    {
      provide: Configuration,
      useFactory: apiConfigurationFn,
      deps: [AppConfigService],
      multi: false,
    },
  ],
}).catch((err) => console.error(err));

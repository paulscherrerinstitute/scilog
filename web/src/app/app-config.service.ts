import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';

export interface Oauth2Endpoint {
  displayText: string;
  authURL: string;
  displayImage?: string;
  tooltipText?: string;
}
export interface ScicatSettings {
  scicatWidgetEnabled: boolean;
  lbBaseURL: string;
  frontendBaseURL: string;
  rocrateBaseURL: string;
}

/** A photo of the sign-in page. */
export interface LoginPhoto {
  /** Where the file is: a path on this server, such as `assets/login/hall.webp`, or a web address. */
  src: string;
  /** The same photo in several sizes, written as in HTML: `small.webp 1200w, large.webp 2400w`. */
  srcset?: string;
  caption?: string;
  /** Who took the photo. */
  credit?: string;
  /** What stays in view where the photo does not fit, as a CSS `object-position`: `50% 80%`. */
  focus?: string;
}

/** What an institute shows on its sign-in page. */
export interface LoginSettings {
  institute?: string;
  /** In the order they are shown. Without any, the page shows the colours of SciLog. */
  photos?: LoginPhoto[];
}

export interface AppConfig {
  lbBaseURL?: string;
  frontendBaseURL?: string;
  oAuth2Endpoint?: Oauth2Endpoint;
  help?: string;
  scicat?: ScicatSettings;
  login?: LoginSettings;
}

@Injectable()
export class AppConfigService {
  private appConfig: Object = {};

  constructor(private http: HttpClient) {}

  async loadAppConfig(): Promise<void> {
    try {
      this.appConfig = await this.http.get('/assets/config.json').toPromise();
    } catch (err) {
      console.error('No config provided, applying defaults', err);
    }
  }

  getConfig(): AppConfig {
    return this.appConfig as AppConfig;
  }

  getScicatSettings(): ScicatSettings | undefined {
    return (this.appConfig as AppConfig).scicat;
  }
}

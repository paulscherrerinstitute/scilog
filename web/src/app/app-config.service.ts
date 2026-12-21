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

export interface LoginPhoto {
  src: string;
  /** As in HTML: `small.webp 1200w, large.webp 2400w`. */
  srcset?: string;
  caption?: string;
  credit?: string;
  /** A CSS `object-position`, such as `50% 80%`. */
  focus?: string;
}

export interface LoginSettings {
  institute?: string;
  photos?: LoginPhoto[];
}

export interface AppConfig {
  lbBaseURL?: string;
  frontendBaseURL?: string;
  oAuth2Endpoint?: Oauth2Endpoint;
  help?: string;
  logo?: string;
  gravatarEnabled?: boolean;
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

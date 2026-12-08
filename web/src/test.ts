// This file is required by karma.conf.js and loads recursively all the .spec and framework files

import 'zone.js/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { getTestBed } from '@angular/core/testing';
import { NgModule, provideZoneChangeDetection } from '@angular/core';
import {
  BrowserDynamicTestingModule,
  platformBrowserDynamicTesting,
} from '@angular/platform-browser-dynamic/testing';

// Match index.html when Karma serves its application-builder context page.
const base = document.querySelector('base') ?? document.createElement('base');
base.href = '/';
if (!base.isConnected) document.head.prepend(base);

// Keep the unit tests on the same zone-based change detection as the application.
@NgModule({
  imports: [BrowserDynamicTestingModule, NoopAnimationsModule],
  providers: [provideZoneChangeDetection()],
})
class AppTestingModule {}

// First, initialize the Angular testing environment.
getTestBed().initTestEnvironment(AppTestingModule, platformBrowserDynamicTesting(), {
  teardown: { destroyAfterEach: false },
});

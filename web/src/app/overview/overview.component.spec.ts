import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogModule, MAT_DIALOG_DATA } from '@angular/material/dialog';

import { MatCardType, OverviewComponent } from './overview.component';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { CookieService } from 'ngx-cookie-service';
import { LogbookDataService } from '@shared/remote-data.service';
import { of } from 'rxjs';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { AppConfigService } from '../app-config.service';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { ToolbarComponent } from '@shared/toolbar/toolbar.component';
import { OverviewScrollComponent } from './overview-scroll/overview-scroll.component';
import { WidgetItemConfig } from '@model/config';
import { provideRouter } from '@angular/router';

class UserPreferencesMock {
  userInfo = {
    roles: ['roles'],
  };
  currentCollectionsConfig = of({});
}

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-toolbar',
  template: '',
})
class ToolbarStubComponent {}

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-overview-scroll',
  template: '',
  providers: [{ provide: OverviewScrollComponent, useExisting: OverviewScrollStubComponent }],
})
class OverviewScrollStubComponent {
  @Input()
  config: WidgetItemConfig;
  isLoaded = false;
  isAddingMore = false;
}

describe('OverviewComponent', () => {
  let component: OverviewComponent;
  let fixture: ComponentFixture<OverviewComponent>;
  let logbookInfoSpy: any;
  let logbookDataSpy: any;
  let cookiesSpy: any;

  logbookInfoSpy = {
    logbookInfo: vi.fn().mockName('LogbookInfoService.logbookInfo'),
    getAvailLogbooks: vi.fn().mockName('LogbookInfoService.getAvailLogbooks'),
  };
  logbookInfoSpy.logbookInfo.mockReturnValue([]);

  logbookDataSpy = {
    deleteLogbook: vi.fn().mockName('LogbookDataService.deleteLogbook'),
  };
  logbookDataSpy.deleteLogbook.mockReturnValue(of({}));

  cookiesSpy = {
    lastLogbook: vi.fn().mockName('CookieService.lastLogbook'),
  };
  cookiesSpy.lastLogbook.mockReturnValue([]);
  const tableSpy = {
    reloadLogbooks: vi.fn().mockName('OverviewTableComponent.reloadLogbooks'),
    afterLogbookEdit: vi.fn().mockName('OverviewTableComponent.afterLogbookEdit'),
  };
  const scrollSpy = {
    reloadLogbooks: vi.fn().mockName('OverviewScrollComponent.reloadLogbooks'),
    afterLogbookEdit: vi.fn().mockName('OverviewScrollComponent.afterLogbookEdit'),
  };

  const returnEmpty = () => ({});

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MatDialogModule, BrowserAnimationsModule, OverviewComponent],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: {} },
        { provide: LogbookInfoService, useValue: logbookInfoSpy },
        { provide: UserPreferencesService, useClass: UserPreferencesMock },
        { provide: CookieService },
        { provide: LogbookDataService, useValue: logbookDataSpy },
        {
          provide: AppConfigService,
          useValue: { getConfig: returnEmpty, getScicatSettings: returnEmpty },
        },
        provideRouter([{ path: '', component: ToolbarStubComponent }]),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })
      .overrideComponent(OverviewComponent, {
        remove: { imports: [ToolbarComponent, OverviewScrollComponent] },
        add: { imports: [ToolbarStubComponent, OverviewScrollStubComponent] },
      })
      .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(OverviewComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    component.overviewTable = tableSpy as unknown as OverviewComponent['overviewTable'];
    component.overviewSroll = scrollSpy as unknown as OverviewComponent['overviewSroll'];
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('starts without the search of an earlier visit', () => {
    logbookDataSpy.searchString = 'beam';
    TestBed.createComponent(OverviewComponent).detectChanges();
    expect(logbookDataSpy.searchString).toBe('');
  });

  (
    [
      ['logbook-module', scrollSpy.reloadLogbooks, 'add', true],
      ['logbook-module', scrollSpy.afterLogbookEdit, 'edit', false],
      ['logbook-headline', tableSpy.reloadLogbooks, 'add', true],
      ['logbook-headline', tableSpy.afterLogbookEdit, 'edit', false],
    ] as const
  ).forEach((t, i) => {
    it(`should test reloadData ${i}`, async () => {
      t[1].mockClear();
      component.matCardType = t[0];
      await component['reloadData']({ id: '1' }, t[2]);
      expect(t[1]).toHaveBeenCalledTimes(1);
    });
  });

  (
    [
      ['logbook-module', scrollSpy],
      ['logbook-headline', tableSpy],
    ] as const
  ).forEach((t, i) => {
    it(`should test setSearch ${i}`, async () => {
      t[1].reloadLogbooks.mockClear();
      component.matCardType = t[0] as MatCardType;
      await component.setSearch('abc');
      expect(t[1].reloadLogbooks).toHaveBeenCalledTimes(1);
      expect(t[1].reloadLogbooks).toHaveBeenCalledWith(true, 'abc');
    });
  });
});

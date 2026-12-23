import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { UntypedFormBuilder } from '@angular/forms';
import { MatDialogModule, MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';

import { WidgetPreferencesComponent } from './widget-preferences.component';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { WidgetPreferencesDataService, LogbookDataService } from '@shared/remote-data.service';
import { CdkTextareaAutosize } from '@angular/cdk/text-field';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { AppConfigService } from 'src/app/app-config.service';

class UserPreferencesMock {
  userInfo = {
    roles: ['roles'],
  };
}

describe('WidgetPreferencesComponent', () => {
  let component: WidgetPreferencesComponent;
  let fixture: ComponentFixture<WidgetPreferencesComponent>;
  let logbookSpy: any;
  let logbookDataSpy: any;
  let widgetPreferencesSpy: any;
  const returnEmpty = () => ({});

  logbookSpy = jasmine.createSpyObj('LogbookInfoService', ['logbookInfo', 'getAvailLogbooks']);
  logbookSpy.logbookInfo = { id: 'book-1', ownerGroup: 'scientists' };
  logbookSpy.availLogbooks = [{ id: '12345parentID', name: 'Test logbook' }];

  logbookDataSpy = jasmine.createSpyObj('LogbookDataService', [
    'getLogbookInfo',
    'getLogbooksInfo',
  ]);
  logbookDataSpy.getLogbooksInfo.and.returnValue([]);
  logbookDataSpy.getLogbookInfo.and.resolveTo({ id: '12345parentID', name: 'Test logbook' });

  widgetPreferencesSpy = jasmine.createSpyObj('WidgetPreferencesDataService', [
    'getSnippetsForLogbook',
  ]);
  widgetPreferencesSpy.getSnippetsForLogbook.and.resolveTo([]);

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      imports: [
        MatDialogModule,
        MatAutocompleteModule,
        CdkTextareaAutosize,
        WidgetPreferencesComponent,
      ],
      providers: [
        UntypedFormBuilder,
        { provide: MatDialogRef, useValue: MatDialogRef },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            config: {
              general: {
                type: 'logbook',
                title: 'Logbook view',
              },
              filter: {
                targetId: '12345parentID',
                additionalLogbooks: [],
                tags: [],
              },
              view: {
                order: ['defaultOrder ASC'],
                hideMetadata: false,
                showSnippetHeader: false,
              },
            },
          },
        },
        { provide: LogbookInfoService, useValue: logbookSpy },
        { provide: LogbookDataService, useValue: logbookDataSpy },
        { provide: UserPreferencesService, useClass: UserPreferencesMock },
        {
          provide: WidgetPreferencesDataService,
          useValue: widgetPreferencesSpy,
        },
        {
          provide: AppConfigService,
          useValue: { getConfig: returnEmpty, getScicatSettings: returnEmpty },
        },
      ],
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(WidgetPreferencesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('the settings of a logbook widget', () => {
    const page = () => fixture.nativeElement as HTMLElement;
    const tabs = () => [...page().querySelectorAll<HTMLElement>('[role="tab"]')];
    const open = async (name: string) => {
      tabs()
        .find((tab) => tab.textContent.includes(name))
        .click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    it('are sorted into tabs, under the title and the type', async () => {
      expect(tabs().map((tab) => tab.textContent.trim())).toEqual([
        'Display',
        'Entries shown',
        'Writing',
      ]);
      const shown = () =>
        [...page().querySelectorAll('[role="tabpanel"]:not([inert])')]
          .map((panel) => panel.textContent)
          .join();
      expect(shown()).toContain('Newest entries first');
      expect(shown()).not.toContain('Read-only');
      await open('Writing');
      expect(shown()).toContain('Read-only');
      expect(shown()).not.toContain('Newest entries first');
      expect(page().textContent).toContain('Widget type');
    });

    it('mark the tab with what is missing, seen from every tab', async () => {
      const mark = () => page().querySelector('[role="tab"] [aria-label]')?.closest('[role="tab"]');
      component.filterBasics.get('logbook').setValue({ id: 'book', name: 'Book' });
      fixture.detectChanges();
      expect(mark()).toBeUndefined();
      await open('Entries shown');
      component.filterBasics.get('logbook').setValue('');
      component.filterBasics.get('logbook').markAsDirty();
      fixture.detectChanges();
      expect(mark().textContent).toContain('Writing');
    });
  });
});

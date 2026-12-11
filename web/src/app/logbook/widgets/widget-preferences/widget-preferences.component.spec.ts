import type { MockInstance } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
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

  logbookSpy = {
    logbookInfo: vi.fn().mockName('LogbookInfoService.logbookInfo'),
    getAvailLogbooks: vi.fn().mockName('LogbookInfoService.getAvailLogbooks'),
  };
  logbookSpy.logbookInfo = { id: 'book-1', ownerGroup: 'scientists' };
  logbookSpy.availLogbooks = [{ id: '12345parentID', name: 'Test logbook' }];

  logbookDataSpy = {
    getLogbookInfo: vi.fn().mockName('LogbookDataService.getLogbookInfo'),
    getLogbooksInfo: vi.fn().mockName('LogbookDataService.getLogbooksInfo'),
  };
  logbookDataSpy.getLogbooksInfo.mockReturnValue([]);
  logbookDataSpy.getLogbookInfo.mockResolvedValue({ id: '12345parentID', name: 'Test logbook' });

  widgetPreferencesSpy = {
    getSnippetsForLogbook: vi.fn().mockName('WidgetPreferencesDataService.getSnippetsForLogbook'),
  };
  widgetPreferencesSpy.getSnippetsForLogbook.mockResolvedValue([]);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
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
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(WidgetPreferencesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('when something in the feed is not sent yet', () => {
    const saved = vi.fn();
    let ask: MockInstance;

    beforeEach(() => {
      saved.mockClear();
      component['dialogRef'] = { close: saved } as any;
      component['hasUnsent'] = () => true;
      component.filterBasics.get('logbook').setValue({ id: 'book', name: 'Book' });
      ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    });

    it.each([
      ['another widget type', () => component.widgetType.setValue('tasks')],
      ['a read-only feed', () => component.readOnlyLogbook.setValue(true)],
    ])('asks before %s takes the entry box away', (_, change) => {
      component.title.setValue('New title');
      change();
      component.applyChanges(null);
      expect(ask).toHaveBeenCalledTimes(1);
      expect(saved).not.toHaveBeenCalled();
      expect(component.data.general.title).not.toBe('New title');

      ask.mockReturnValue(true);
      component.applyChanges(null);
      expect(saved).toHaveBeenCalledTimes(1);
      expect(component.data.general.title).toBe('New title');
    });

    it('asks nothing while the entry box stays, or with nothing unsent', () => {
      component.title.setValue('New title');
      component.applyChanges(null);
      component['hasUnsent'] = () => false;
      component.widgetType.setValue('tasks');
      component.applyChanges(null);
      expect(ask).not.toHaveBeenCalled();
      expect(saved).toHaveBeenCalledTimes(2);
    });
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
      const all = () => page().textContent;
      expect(all()).toContain('Newest entries first');
      expect(all()).not.toContain('Read-only');
      await open('Writing');
      expect(all()).toContain('Read-only');
      expect(all()).not.toContain('Newest entries first');
      expect(all()).toContain('Widget type');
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

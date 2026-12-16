import { of, Subject } from 'rxjs';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { UntypedFormBuilder } from '@angular/forms';
import { MatDialogModule, MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';

import { WidgetPreferencesComponent } from './widget-preferences.component';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { WidgetPreferencesDataService } from '@shared/remote-data.service';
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
  let widgetPreferencesSpy: any;
  const returnEmpty = () => ({});

  logbookSpy = {
    logbookInfo: vi.fn().mockName('LogbookInfoService.logbookInfo'),
    getAvailLogbooks: vi.fn().mockName('LogbookInfoService.getAvailLogbooks'),
  };
  logbookSpy.logbookInfo = { id: 'book-1', ownerGroup: 'scientists' };
  logbookSpy.availLogbooks = [{ id: '12345parentID', name: 'Test logbook' }];

  widgetPreferencesSpy = {
    getSnippetsForLogbook$: vi.fn().mockName('WidgetPreferencesDataService.getSnippetsForLogbook'),
  };
  widgetPreferencesSpy.getSnippetsForLogbook$.mockReturnValue(of([]));

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MatDialogModule, MatAutocompleteModule, WidgetPreferencesComponent],
      providers: [
        UntypedFormBuilder,
        { provide: MatDialogRef, useValue: { close: vi.fn() } },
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
    fixture.autoDetectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  async function openWithoutTarget(
    type: string,
    readonly: boolean,
    additionalLogbooks: string[],
  ): Promise<void> {
    fixture.destroy();
    const { config } = TestBed.inject(MAT_DIALOG_DATA);
    config.general = { type, readonly };
    config.filter = { additionalLogbooks };
    fixture = TestBed.createComponent(WidgetPreferencesComponent);
    component = fixture.componentInstance;
    fixture.autoDetectChanges();
    await fixture.whenStable();
  }

  it('leaves the destination blank until the user selects a logbook', async () => {
    await openWithoutTarget('logbook', false, []);
    expect(component.filterBasics.get('logbook').value).toBe('');
    expect(fixture.nativeElement.querySelector('button[mat-flat-button]').disabled).toBe(true);
    component.filterBasics.get('logbook').setValue({ id: 'book-1' });
    component.applyChanges();
    expect(vi.mocked(TestBed.inject(MatDialogRef).close).mock.calls[0][0].filter.targetId).toBe(
      'book-1',
    );
  });

  it('saves display changes without adding the current logbook to a read-only feed', async () => {
    await openWithoutTarget('logbook', true, ['other']);
    component.descendingOrder.setValue(true);
    await fixture.whenStable();
    fixture.nativeElement.querySelector('button[mat-flat-button]').click();
    const saved = vi.mocked(TestBed.inject(MatDialogRef).close).mock.calls[0][0];
    expect(saved.general.readonly).toBe(true);
    expect(saved.filter.targetId).toBeUndefined();
    expect(saved.filter.additionalLogbooks).toEqual(['other']);
    expect(saved.view.order).toEqual(['defaultOrder DESC']);
  });

  it('requires a write destination even when additional logbooks remain', async () => {
    await openWithoutTarget('logbook', true, ['other']);
    component.readOnlyLogbook.setValue(false);
    component.filterBasics.get('logbook').setValue('');
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('button[mat-flat-button]').disabled).toBe(true);
    component.applyChanges();
    expect(TestBed.inject(MatDialogRef).close).not.toHaveBeenCalled();
  });

  it('requires a destination only while writing is enabled', async () => {
    await openWithoutTarget('logbook', true, ['other']);
    component.removeLogbook(component.additionalLogbooks[0]);
    expect(component['canSave']).toBe(true);
    component.readOnlyLogbook.setValue(false);
    await fixture.whenStable();
    expect(component['canSave']).toBe(false);
  });

  it('restores additional logbooks when changing a Tasks widget back to a logbook', async () => {
    fixture.destroy();
    const { config } = TestBed.inject(MAT_DIALOG_DATA);
    config.general.type = 'tasks';
    config.general.readonly = true;
    config.filter.additionalLogbooks = ['other'];
    fixture = TestBed.createComponent(WidgetPreferencesComponent);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    component = fixture.componentInstance;
    component.widgetType.setValue('logbook');
    await fixture.whenStable();
    component.applyChanges();
    expect(TestBed.inject(MatDialogRef).close).toHaveBeenCalledWith(
      expect.objectContaining({
        general: expect.objectContaining({ type: 'logbook', readonly: true }),
        filter: expect.objectContaining({
          targetId: '12345parentID',
          additionalLogbooks: ['other'],
        }),
      }),
    );
  });

  it('preserves the saved destination when enabling writing before logbooks load', async () => {
    fixture.destroy();
    TestBed.inject(MAT_DIALOG_DATA).config.general.readonly = true;
    let finish: () => void;
    const pending = new Promise<void>((resolve) => (finish = resolve));
    logbookSpy.getAvailLogbooks.mockReturnValueOnce(pending);
    fixture = TestBed.createComponent(WidgetPreferencesComponent);
    component = fixture.componentInstance;
    fixture.autoDetectChanges();
    component.readOnlyLogbook.setValue(false);
    expect(component['canSave']).toBe(false);
    finish();
    await fixture.whenStable();
    expect(component.filterBasics.get('logbook').value.id).toBe('12345parentID');
    expect(component['canSave']).toBe(true);
  });

  it('preserves manual selections while the logbook list is loading', async () => {
    fixture.destroy();
    let finish: () => void;
    const pending = new Promise<void>((resolve) => (finish = resolve));
    logbookSpy.getAvailLogbooks.mockReturnValueOnce(pending);
    fixture = TestBed.createComponent(WidgetPreferencesComponent);
    component = fixture.componentInstance;
    fixture.autoDetectChanges();
    const save = fixture.nativeElement.querySelector('button[mat-flat-button]');
    expect(save.disabled).toBe(true);
    const target = component.filterBasics.get('logbook');
    target.setValue({ id: 'new-target' });
    finish();
    await pending;
    await fixture.whenStable();
    expect(target.value.id).toBe('new-target');
    expect(save.disabled).toBe(false);
  });

  it('rejects unresolved autocomplete text without blocking explicit pin removal', async () => {
    const target = component.filterBasics.get('logbook');
    target.setValue('unfinished');
    target.markAsDirty();
    await fixture.whenStable();
    expect(component['canSave']).toBe(false);
    target.setValue({ id: 'book' });
    expect(component['canSave']).toBe(true);
    component.widgetType.setValue('snippetViewer');
    component.snippetViewerControl.setValue('unresolved');
    await fixture.whenStable();
    component.widgetType.setValue('tasks');
    await fixture.whenStable();
    component.widgetType.setValue('snippetViewer');
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('input[role="combobox"]').value).toBe('unresolved');
    expect(component['canSave']).toBe(false);
    component.snippetViewerControl.setValue(null);
    expect(component['canSave']).toBe(true);
  });

  it.each([true, false])(
    'resolves the saved pin name without undoing a clear (clear=%s)',
    async (clear) => {
      fixture.destroy();
      const config = TestBed.inject(MAT_DIALOG_DATA).config;
      config.general.type = 'snippetViewer';
      config.filter.targetId = 'pinned';
      const options = new Subject<{ id: string; dashboardName: string }[]>();
      widgetPreferencesSpy.getSnippetsForLogbook$.mockReturnValueOnce(options);
      fixture = TestBed.createComponent(WidgetPreferencesComponent);
      fixture.autoDetectChanges();
      const input: HTMLInputElement = fixture.nativeElement.querySelector('input[role="combobox"]');
      await vi.waitFor(() => expect(input.value).toBe('pinned'));
      expect(options.observed).toBe(true);
      if (clear) {
        input.value = '';
        input.dispatchEvent(new Event('input'));
      }
      options.next([{ id: 'pinned', dashboardName: 'Measurement' }]);
      options.complete();
      await fixture.whenStable();
      expect(input.value).toBe(clear ? '' : 'Measurement');
      fixture.nativeElement.querySelector('button[mat-flat-button]').click();
      const close = vi.mocked(TestBed.inject(MatDialogRef).close);
      expect(close.mock.calls[0][0].filter.targetId).toBe(clear ? undefined : 'pinned');
    },
  );

  it.each([true, false])(
    'persists an existing pin unless explicitly cleared (clear=%s)',
    async (clear) => {
      fixture.destroy();
      const config = TestBed.inject(MAT_DIALOG_DATA).config;
      config.general.type = 'snippetViewer';
      config.filter.targetId = 'pinned';
      fixture = TestBed.createComponent(WidgetPreferencesComponent);
      fixture.autoDetectChanges();
      await fixture.whenStable();
      const input: HTMLInputElement = fixture.nativeElement.querySelector('input[role="combobox"]');
      expect(input.value).toBe('pinned');
      if (clear) {
        input.value = '';
        input.dispatchEvent(new Event('input'));
        await fixture.whenStable();
      }
      fixture.nativeElement.querySelector('button[mat-flat-button]').click();
      const close = vi.mocked(TestBed.inject(MatDialogRef).close);
      expect(close).toHaveBeenCalledTimes(1);
      expect(close.mock.calls[0][0].filter.targetId).toBe(clear ? undefined : 'pinned');
    },
  );

  it('renders pending, reset and disabled target states', async () => {
    await fixture.whenStable();
    const target = component.filterBasics.get('logbook');
    const save = fixture.nativeElement.querySelector('button[mat-flat-button]');
    let finish: (result: null) => void;
    const pending = new Promise<null>((resolve) => (finish = resolve));
    target.setAsyncValidators(() => pending);
    target.reset({ id: 'book' });
    await fixture.whenStable();
    expect(target.pending).toBe(true);
    expect(save.disabled).toBe(false);
    finish(null);
    await pending;
    await fixture.whenStable();
    expect(save.disabled).toBe(false);
    target.setErrors({ invalid: true });
    await fixture.whenStable();
    expect(save.disabled).toBe(true);
    target.disable();
    await fixture.whenStable();
    expect(save.disabled).toBe(false);
  });

  describe('the settings of a logbook widget', () => {
    const page = () => fixture.nativeElement as HTMLElement;
    const tabs = () => [...page().querySelectorAll<HTMLElement>('[role="tab"]')];
    const open = async (name: string) => {
      tabs()
        .find((tab) => tab.textContent.includes(name))
        .click();
      await fixture.whenStable();
    };

    it('blocks saving an oversized exactly-one group until corrected', async () => {
      const tags = ['a', 'b', 'c', 'd', 'e', 'f'];
      component.rules.set([{ mode: 'any', tags }]);
      await open('Entries shown');
      const save = page().querySelector<HTMLButtonElement>('button[mat-flat-button]');
      expect(save.disabled).toBe(false);
      component.rules.set([{ mode: 'exactlyOne', tags }]);
      await fixture.whenStable();
      expect(page().querySelector('[role="alert"]').textContent).toContain('at most 5');
      expect(save.disabled).toBe(true);
      component.applyChanges();
      expect(TestBed.inject(MatDialogRef).close).not.toHaveBeenCalled();
      page().querySelector<HTMLButtonElement>('[aria-label="Remove tag f"]').click();
      await fixture.whenStable();
      expect(save.disabled).toBe(false);
      expect(page().textContent).toContain('Up to 5 tags');
      save.click();
      expect(component.data.filter.tagConditions).toEqual([
        { mode: 'exactlyOne', tags: ['a', 'b', 'c', 'd', 'e'] },
      ]);
    });

    it('edits a legacy view without mutating it before Save', async () => {
      fixture.destroy();
      const { config } = TestBed.inject(MAT_DIALOG_DATA);
      config.filter.tags = ['motor', 'detector'];
      config.filter.excludeTags = ['test'];
      fixture = TestBed.createComponent(WidgetPreferencesComponent);
      component = fixture.componentInstance;
      fixture.autoDetectChanges();
      await fixture.whenStable();
      await open('Entries shown');
      expect(page().textContent).toContain('None of');
      page().querySelector<HTMLButtonElement>('[aria-label="Remove tag motor"]').click();
      await fixture.whenStable();
      expect(config.filter.tags).toEqual(['motor', 'detector']);
      await open('Display');
      component.applyChanges();
      expect(config.filter.tags).toBeUndefined();
      expect(config.filter.excludeTags).toBeUndefined();
      expect(config.filter.tagConditions).toEqual([
        { mode: 'any', tags: ['detector'] },
        { mode: 'none', tags: ['test'] },
      ]);
    });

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

    it('hides the destination and keeps the saved selection when switching to read-only', async () => {
      await open('Writing');
      const input = page().querySelector<HTMLInputElement>(
        '.prefs__after-switch input[role="combobox"]',
      );
      input.value = 'unmatched';
      input.dispatchEvent(new Event('input'));
      component.readOnlyLogbook.setValue(true);
      await fixture.whenStable();
      expect(page().querySelector('.prefs__after-switch')).toBeNull();
      page().querySelector<HTMLButtonElement>('button[mat-flat-button]').click();
      expect(TestBed.inject(MatDialogRef).close).toHaveBeenCalledWith(
        expect.objectContaining({ filter: expect.objectContaining({ targetId: '12345parentID' }) }),
      );
    });

    it('mark the tab with what is missing, seen from every tab', async () => {
      const mark = () => page().querySelector('[role="tab"] [aria-label]')?.closest('[role="tab"]');
      component.filterBasics.get('logbook').setValue({ id: 'book', name: 'Book' });
      await fixture.whenStable();
      expect(mark()).toBeUndefined();
      await open('Entries shown');
      component.filterBasics.get('logbook').setValue('');
      component.filterBasics.get('logbook').markAsDirty();
      await fixture.whenStable();
      expect(mark().textContent).toContain('Writing');
    });
  });
});

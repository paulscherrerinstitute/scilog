import { signal } from '@angular/core';
import { TagService } from '@shared/tag.service';
import type { MockInstance } from 'vitest';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { By } from '@angular/platform-browser';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { AppConfigService } from 'src/app/app-config.service';

import { SearchWindowComponent } from './search-window.component';
import { SearchComponent } from '../search/search.component';
import { WidgetConfig, WidgetItemConfig } from 'src/app/core/model/config';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

const getConfig = () => ({});

describe('SearchWindowComponent', () => {
  const names = signal<string[]>([]);
  let component: SearchWindowComponent;
  let fixture: ComponentFixture<SearchWindowComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [],
      providers: [
        { provide: AppConfigService, useValue: { getConfig } },
        {
          provide: TagService,
          useValue: { tags: names, error: signal<unknown>(undefined), retry: vi.fn() },
        },
        { provide: MatDialog, useValue: {} },
        { provide: LogbookInfoService, useValue: { logbookInfo: { id: 'id' } } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    names.set([]);
    fixture = TestBed.createComponent(SearchWindowComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('retries failed suggestions when search reopens', () => {
    const tags = TestBed.inject(TagService);
    expect(tags.retry).not.toHaveBeenCalled();
    Object.assign(tags, { error: signal(new Error('offline')) });
    fixture.destroy();
    const reopened = TestBed.createComponent(SearchWindowComponent);
    reopened.detectChanges();
    expect(tags.retry).toHaveBeenCalledTimes(1);
  });

  it('keeps the free text term in the combined search example', () => {
    expect(component.tags()).toEqual(['alignment']);
    names.set(['alignment']);
    fixture.detectChanges();
    const buttons = Array.from<HTMLButtonElement>(
      fixture.nativeElement.querySelectorAll('.suggestion'),
    );
    buttons.find((button) => button.textContent.includes('#alignment @')).click();
    const reset = vi
      .spyOn(component['searchScrollService'], 'reset')
      .mockImplementation(() => undefined);
    component.submitSearch();
    expect(reset.mock.calls[0][0].split(/\s+/)).toEqual(
      expect.arrayContaining(['#alignment', 'alignment']),
    );
  });

  it('keeps view filters when tag suggestions arrive after search initialization', () => {
    const view = TestBed.createComponent(SearchWindowComponent);
    view.componentRef.setInput('configsArray', [
      {
        config: {
          general: { type: 'logbook', title: 'Logbook view' },
          filter: {
            targetId: 'id',
            tagConditions: [
              { mode: 'any' as const, tags: ['red', 'blue'] },
              { mode: 'none' as const, tags: ['blue'] },
            ],
          },
        },
      },
    ]);
    view.detectChanges();
    expect(view.componentInstance.tags()).toEqual([]);
    names.set(['red', 'blue', 'green']);
    expect(view.componentInstance.tags()).toEqual(['red']);
    view.detectChanges();
    const buttons = Array.from<HTMLButtonElement>(
      view.nativeElement.querySelectorAll('.suggestion'),
    );
    const red = buttons.find((button) => button.textContent.trim() === '#red');
    expect(buttons.some((button) => button.textContent.includes('#blue'))).toBe(false);
    red.click();
    expect(view.componentInstance.searchString).toContain('#red');
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('mounts results when the Enter shortcut fires after typing has settled', async () => {
    fixture.autoDetectChanges();
    const input = fixture.nativeElement.querySelector('input');
    input.value = 'measurement';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('app-search')).toBeNull();
    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('app-search')).not.toBeNull();
  });

  it('should submitSearch logbook', () => {
    const resetSpy = vi.spyOn(component['searchScrollService'], 'reset').mockReturnValue(undefined);
    const search = 'some';
    component.searchString = search;
    component.submitSearch();
    expect(resetSpy).toHaveBeenCalledTimes(1);
    expect(resetSpy).toHaveBeenCalledWith(search);
    expect(component.searched()).toEqual(search);
  });

  it('should submitSearch overview', () => {
    component.logbookId = undefined;
    const search = 'some';
    component.searchString = search;
    const emitSpy = vi.spyOn(component.overviewSearch, 'emit').mockReturnValue(undefined);
    const closeSearchSpy = vi.spyOn(component, 'closeSearch').mockReturnValue(undefined);
    component.submitSearch();
    expect(emitSpy).toHaveBeenCalledTimes(1);
    expect(emitSpy).toHaveBeenCalledWith(search);
    expect(closeSearchSpy).toHaveBeenCalled();
  });

  it('should defaultConfig', () => {
    expect(component.defaultConfig).toEqual({
      filter: {
        targetId: 'id',
      },
      general: {
        type: 'logbook',
        readonly: true,
      },
      view: {
        order: ['defaultOrder DESC'],
        hideMetadata: false,
        showSnippetHeader: false,
      },
    });
  });

  it('should _extractConfig', () => {
    const firstConfig = {
      general: {
        type: 'logbook',
        title: 'some different',
      },
      filter: {
        targetId: 'id',
      },
    };
    const secondConfig = JSON.parse(JSON.stringify(firstConfig));
    secondConfig.general.title = 'Logbook view';
    component.configsArray = [{ config: firstConfig }, { config: secondConfig }];
    expect(component['_extractConfig']()).toEqual(secondConfig);
  });

  it('uses the book defaults when there is no matching widget', () => {
    component.configsArray = [];
    expect(component['_prepareConfig']()).toEqual(component.defaultConfig);
    expect(component.searchStringFromConfig).toBe('');
  });

  it('displays locked filters without adding them to the user query', () => {
    const config = {
      ...component.defaultConfig,
      general: { type: 'logbook', title: 'Shift notes' },
      filter: {
        targetId: 'id',
        tagConditions: [
          { mode: 'any' as const, tags: ['a', 'b'] },
          { mode: 'none' as const, tags: ['c', 'd'] },
        ],
      },
    };
    component.configsArray = [{ config }];
    const prepared = component['_prepareConfig']();
    expect(prepared.filter).toEqual({
      targetId: 'id',
      tagConditions: [
        { mode: 'any' as const, tags: ['a', 'b'] },
        { mode: 'none' as const, tags: ['c', 'd'] },
      ],
    });
    expect(component.searchStringFromConfig).toBe('Any of #a #b · None of #c #d');
    const reset = vi.spyOn(component['searchScrollService'], 'reset').mockReturnValue(undefined);
    component.searchString = ' #analysis ';
    component.submitSearch();
    expect(reset).toHaveBeenCalledExactlyOnceWith('#analysis');
  });

  [
    {
      config: {
        filter: {
          tagConditions: [
            { mode: 'any' as const, tags: ['a', 'b', 'c'] },
            { mode: 'none' as const, tags: ['c', 'd'] },
          ],
        },
      },
      tags: ['a', 'b', 'c', 'd'],
      expected: ['a', 'b'],
    },
    {
      config: { filter: { tagConditions: [{ mode: 'any' as const, tags: ['a'] }] } },
      tags: ['a', 'b', 'c', 'd'],
      expected: ['a'],
    },
    {
      config: { filter: { tagConditions: [{ mode: 'none' as const, tags: ['c'] }] } },
      tags: ['a', 'b', 'c', 'd'],
      expected: ['a', 'b', 'd'],
    },
    { config: { filter: {} }, tags: ['a', 'b', 'c', 'd'], expected: ['a', 'b', 'c', 'd'] },
    { config: {}, tags: ['a', 'b', 'c', 'd'], expected: ['a', 'b', 'c', 'd'] },
    {
      config: { filter: { tagConditions: [] } },
      tags: ['a', 'b', 'c', 'd'],
      expected: ['a', 'b', 'c', 'd'],
    },
  ].forEach((t, i) => {
    it(`should _prepareTags ${i}`, () => {
      expect(component['_prepareTags'](t.config as Partial<WidgetItemConfig>, t.tags)).toEqual(
        t.expected,
      );
    });
  });

  describe('opened with something to look for', () => {
    let look: MockInstance;

    async function open(inputs: Record<string, unknown>) {
      fixture = TestBed.createComponent(SearchWindowComponent);
      component = fixture.componentInstance;
      const { searched, ...rest } = inputs as Partial<SearchWindowComponent> & {
        searched?: string;
      };
      Object.assign(component, rest);
      if (searched) fixture.componentRef.setInput('searched', searched);
      names.set(['handover', 'beam']);
      look = vi.spyOn(component['searchScrollService'], 'reset').mockReturnValue(undefined);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    }

    const results = () => fixture.nativeElement.querySelector('app-search');
    const typed = () => fixture.nativeElement.querySelector('.search__input').value;

    it('looks for it right away and shows it in the field', async () => {
      await open({ query: '#handover' });
      await fixture.whenStable();

      expect(look).toHaveBeenCalledExactlyOnceWith('#handover');
      expect(typed()).toBe('#handover');
      expect(results()).not.toBeNull();
    });

    it('prefers it to what was looked for the last time', async () => {
      await open({ query: '#handover', searched: 'alignment' });

      expect(look).toHaveBeenCalledExactlyOnceWith('#handover');
      expect(component.searched()).toBe('#handover');
    });

    it('stays within the tags the view is limited to', async () => {
      await open({
        query: '#handover',
        configsArray: [
          {
            config: {
              general: { type: 'logbook', title: 'Logbook view' },
              filter: { targetId: 'id', tagConditions: [{ mode: 'any' as const, tags: ['beam'] }] },
            } as WidgetItemConfig,
          },
        ],
      });

      expect(look).toHaveBeenCalledExactlyOnceWith('#handover');
      expect(component.config.filter.tagConditions[0].tags, 'and keeps to the view').toEqual([
        'beam',
      ]);
    });

    describe('in a view with two feeds', () => {
      const feedOf = (title: string, tags: string[], targetId = 'id'): WidgetConfig => ({
        id: title,
        config: {
          general: { type: 'logbook', title },
          filter: { targetId, tagConditions: [{ mode: 'any', tags }] },
          view: {},
        },
      });
      const shift = feedOf('Shift', ['beam'], 'another logbook');
      const limits = () =>
        fixture.nativeElement
          .querySelector('.search__fixed')
          ?.textContent.replace('lock', '')
          .trim();
      const results = (): SearchComponent =>
        fixture.debugElement.query(By.directive(SearchComponent)).componentInstance;

      it('looks in the feed it was asked for in, whatever that is called', async () => {
        await open({
          query: '#handover',
          feed: shift.config,
          configsArray: [feedOf('Logbook view', ['ops']), shift],
        });
        expect(limits()).toBe('Any of #beam');
        expect(results().config).toEqual(shift.config);
        expect(results().widgetId).toBe(shift.id);
      });

      it('looks in the usual feed when it is asked for elsewhere', async () => {
        const elsewhere = { general: {}, filter: {}, view: {} };
        for (const feed of [undefined, elsewhere]) {
          const usual = feedOf('Logbook view', ['ops']);
          await open({ query: '#handover', feed, configsArray: [shift, usual] });
          expect(limits()).toBe('Any of #ops');
          expect(results().config).toEqual(usual.config);
          expect(results().widgetId).toBe(usual.id);
        }
      });
    });

    it('waits for the reader when it is opened empty', async () => {
      await open({});

      expect(look).not.toHaveBeenCalled();
      expect(typed()).toBe('');
      expect(results()).toBeNull();
    });
  });
});

import { signal } from '@angular/core';
import { TagService } from '@shared/tag.service';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { AppConfigService } from 'src/app/app-config.service';

import { SearchWindowComponent } from './search-window.component';
import { WidgetItemConfig } from 'src/app/core/model/config';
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
          filter: { targetId: 'id', tags: ['red', 'blue'], excludeTags: ['blue'] },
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
    const positions = { cols: 0, rows: 1, y: 2, x: 3 };
    component.configsArray = [
      { ...positions, config: firstConfig },
      { ...positions, config: secondConfig },
    ];
    expect(component['_extractConfig']()).toEqual(secondConfig);
  });

  [
    undefined,
    {
      config: {
        general: { type: 'logbook', title: 'Logbook view' },
        filter: { targetId: 'id' },
      } as WidgetItemConfig,
      searchStringFromConfig: '',
      configOut: {
        general: { type: 'logbook', title: 'Logbook view' },
        filter: { targetId: 'id' },
      } as WidgetItemConfig,
    },
    {
      config: {
        general: { type: 'logbook', title: 'Logbook view' },
        filter: { targetId: 'id', tags: ['a', 'b'], excludeTags: ['c', 'd'] },
      } as WidgetItemConfig,
      searchStringFromConfig: '-#c -#d #a #b',
      tagsIn: ['a', 'b', 'c', 'd', 'e'],
      configOut: {
        general: { type: 'logbook', title: 'Logbook view' },
        filter: { targetId: 'id' },
      } as WidgetItemConfig,
      tagsOut: ['a', 'b'],
    },
  ].forEach((t, i) => {
    it(`should _prepareConfig ${i}`, () => {
      const defaultConfig = {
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
      };
      if (t) component.configsArray = [{ cols: 0, rows: 1, y: 2, x: 3, config: t.config }];

      expect(component['_prepareConfig']()).toEqual(t ? t.configOut : defaultConfig);
      if (t) expect(component.searchStringFromConfig).toEqual(t.searchStringFromConfig);
      if (t?.tagsIn) expect(component['_prepareTags'](t.config, t.tagsIn)).toEqual(t.tagsOut);
    });
  });

  [
    {
      filter: { tags: ['a', 'b'], excludeTags: ['c', 'd'] },
      prefix: '#',
      key: 'tags',
      output: '#a #b',
    },
    {
      filter: { tags: ['a', 'b'], excludeTags: ['c', 'd'] },
      prefix: '-#',
      key: 'excludeTags',
      output: '-#c -#d',
    },
  ].forEach((t, i) => {
    it(`should tagsToString ${i}`, () => {
      expect(component['tagsToString'](t.filter, t.key, t.prefix)).toEqual(t.output);
    });
  });

  it('should composeSearchString', () => {
    const tagFilter = { tags: ['a', 'b'], excludeTags: ['c', 'd'] };
    expect(component['composeSearchString'](tagFilter)).toEqual('-#c -#d #a #b');
  });

  [
    { searchString: '', searchStringFromConfig: '', output: '' },
    { searchString: ' ', searchStringFromConfig: ' ', output: '' },
    { searchString: ' ', searchStringFromConfig: 'def', output: 'def' },
    { searchString: 'abc', searchStringFromConfig: '', output: 'abc' },
    { searchString: 'abc', searchStringFromConfig: ' ', output: 'abc' },
    { searchString: 'abc', searchStringFromConfig: 'def', output: 'abc def' },
    { searchString: 'abc', searchStringFromConfig: 'def ', output: 'abc def' },
    { searchString: ' abc', searchStringFromConfig: 'def ', output: 'abc def' },
  ].forEach((t, i) => {
    it(`should concatSearchStrings ${i}`, () => {
      component.searchString = t.searchString;
      component.searchStringFromConfig = t.searchStringFromConfig;
      expect(component['concatSearchStrings']()).toEqual(t.output);
    });
  });

  [
    {
      config: { filter: { tags: ['a', 'b', 'c'], excludeTags: ['c', 'd'] } },
      tags: ['a', 'b', 'c', 'd'],
      expected: ['a', 'b'],
    },
    { config: { filter: { tags: ['a'] } }, tags: ['a', 'b', 'c', 'd'], expected: ['a'] },
    {
      config: { filter: { excludeTags: ['c'] } },
      tags: ['a', 'b', 'c', 'd'],
      expected: ['a', 'b', 'd'],
    },
    { config: { filter: {} }, tags: ['a', 'b', 'c', 'd'], expected: ['a', 'b', 'c', 'd'] },
    { config: {}, tags: ['a', 'b', 'c', 'd'], expected: ['a', 'b', 'c', 'd'] },
    {
      config: { filter: { tags: [], excludeTags: [] } },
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
});

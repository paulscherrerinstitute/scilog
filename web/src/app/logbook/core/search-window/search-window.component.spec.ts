import type { MockInstance } from 'vitest';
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
  let component: SearchWindowComponent;
  let fixture: ComponentFixture<SearchWindowComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [],
      providers: [
        { provide: AppConfigService, useValue: { getConfig } },
        { provide: MatDialog, useValue: {} },
        { provide: LogbookInfoService, useValue: { logbookInfo: { id: 'id' } } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(SearchWindowComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should submitSearch logbook', () => {
    const resetSpy = vi.spyOn(component['searchScrollService'], 'reset').mockReturnValue(undefined);
    const search = 'some';
    component.searchString = search;
    component.submitSearch();
    expect(resetSpy).toHaveBeenCalledTimes(1);
    expect(resetSpy).toHaveBeenCalledWith(search);
    expect(component.searched).toEqual(search);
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
      component.tags = t?.tagsIn ?? [];
      expect(component['_prepareConfig']()).toEqual(t ? t.configOut : defaultConfig);
      if (t) expect(component.searchStringFromConfig).toEqual(t.searchStringFromConfig);
      expect(component.tags).toEqual(t?.tagsOut ?? []);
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
      component.tags = t.tags;
      component['_prepareTags'](t.config as Partial<WidgetItemConfig>);
      expect(component.tags).toEqual(t.expected);
    });
  });

  describe('opened with something to look for', () => {
    let look: MockInstance;

    async function open(inputs: Partial<SearchWindowComponent>) {
      fixture = TestBed.createComponent(SearchWindowComponent);
      component = fixture.componentInstance;
      Object.assign(component, inputs);
      vi.spyOn(component['tagService'], 'getTags').mockResolvedValue(['handover', 'beam']);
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
      expect(component.searched).toBe('#handover');
    });

    it('stays within the tags the view is limited to', async () => {
      await open({
        query: '#handover',
        configsArray: [
          {
            cols: 0,
            rows: 1,
            y: 2,
            x: 3,
            config: {
              general: { type: 'logbook', title: 'Logbook view' },
              filter: { targetId: 'id', tags: ['beam'] },
            } as WidgetItemConfig,
          },
        ],
      });

      expect(look).toHaveBeenCalledExactlyOnceWith('#handover #beam');
    });

    it('waits for the reader when it is opened empty', async () => {
      await open({});

      expect(look).not.toHaveBeenCalled();
      expect(typed()).toBe('');
      expect(results()).toBeNull();
    });
  });
});

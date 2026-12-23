import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SnippetViewerComponent } from './snippet-viewer.component';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ChangeStreamService } from '@shared/change-stream.service';
import { AppConfigService } from 'src/app/app-config.service';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { LogbookItemDataService, SnippetViewerDataService } from '@shared/remote-data.service';
import { of, Subject, throwError } from 'rxjs';

describe('SnippetViewerComponent', () => {
  let component: SnippetViewerComponent;
  let fixture: ComponentFixture<SnippetViewerComponent>;
  let logbookInfoSpy: any;
  let snippetViewerDataSpy: any;
  let changestreamSpy: any;

  logbookInfoSpy = {
    logbookInfo: { id: 'book' },
    getAvailLogbooks: vi.fn().mockName('LogbookInfoService.getAvailLogbooks'),
  };

  snippetViewerDataSpy = {
    getSnippetViewerData$: vi.fn().mockName('SnippetViewerDataService.getSnippetViewerData$'),
  };

  changestreamSpy = {
    getNotification: vi.fn().mockName('ChangeStreamService.getNotification'),
  };
  changestreamSpy.getNotification.mockReturnValue(of({}));

  beforeEach(async () => {
    changestreamSpy.getNotification.mockReturnValue(of({}));
    snippetViewerDataSpy.getSnippetViewerData$.mockReset().mockReturnValue(of([]));
    await TestBed.configureTestingModule({
      imports: [SnippetViewerComponent],
      providers: [
        {
          provide: AppConfigService,
          useValue: { getConfig: () => ({}), getScicatSettings: () => ({}) },
        },
        { provide: UserPreferencesService, useValue: { userInfo: {} } },
        { provide: LogbookItemDataService, useValue: {} },
        { provide: LogbookInfoService, useValue: logbookInfoSpy },
        { provide: SnippetViewerDataService, useValue: snippetViewerDataSpy },
        { provide: ChangeStreamService, useValue: changestreamSpy },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(SnippetViewerComponent);
    component = fixture.componentInstance;
    setPin('one');
  });

  function setPin(targetId?: string): void {
    fixture.componentRef.setInput('config', {
      general: { type: 'snippetViewer' },
      filter: { targetId },
      view: {},
    });
    fixture.detectChanges();
  }

  it('drops feed filters when subscribing to a pinned entry', () => {
    fixture.componentRef.setInput('config', {
      general: { type: 'snippetViewer' },
      filter: {
        targetId: 'two',
        tagConditions: [
          { mode: 'any' as const, tags: ['old'] },
          { mode: 'none' as const, tags: ['beam'] },
        ],
      },
      view: {},
    });
    fixture.detectChanges();
    expect(changestreamSpy.getNotification.mock.lastCall[1].filter).toEqual({ targetId: 'two' });
  });

  it('should get data from dataService', () => {
    expect(snippetViewerDataSpy.getSnippetViewerData$).toHaveBeenCalledWith('one');
  });

  it('still displays the initial snapshot when socket registration fails', () => {
    const pending = new Subject();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    changestreamSpy.getNotification.mockReturnValue(throwError(() => new Error('offline')));
    snippetViewerDataSpy.getSnippetViewerData$.mockReturnValueOnce(pending);
    setPin('two');
    pending.next([{ id: 'two' }]);
    expect(component.rows()).toEqual([{ id: 'two' }]);
    vi.mocked(console.error).mockRestore();
  });

  function switchPin(): Subject<any> {
    const notifications = new Subject<any>();
    changestreamSpy.getNotification.mockReturnValue(notifications);
    setPin('two');
    return notifications;
  }

  it('follows a template pin in its source book and catches up after switching subscriptions', () => {
    const initial = new Subject();
    const local = new Subject();
    const source = new Subject();
    const pin = { id: 'two', parentId: 'source', textcontent: 'before' };
    snippetViewerDataSpy.getSnippetViewerData$
      .mockReturnValueOnce(initial)
      .mockReturnValueOnce(of([{ ...pin, textcontent: 'during registration' }]));
    changestreamSpy.getNotification
      .mockImplementationOnce((id: string) => {
        return id === 'book' ? local : new Subject();
      })
      .mockImplementationOnce((id: string) => (id === 'source' ? source : new Subject()));
    switchPin();
    expect(local.observed).toBe(true);
    initial.next([pin]);
    initial.complete();
    expect(local.observed).toBe(false);
    expect(source.observed).toBe(true);
    changestreamSpy.getNotification.mock.lastCall[2].onReady();
    expect(component.rows()).toEqual([{ ...pin, textcontent: 'during registration' }]);
    source.next({ id: 'two', operationType: 'update', content: { textcontent: 'after' } });
    expect(component.rows()).toEqual([{ ...pin, textcontent: 'after' }]);
    source.next({ id: 'two', operationType: 'update', content: { deleted: true } });
    expect(component.rows()).toEqual([]);
    fixture.destroy();
    expect(source.observed).toBe(false);
  });

  it('keeps a visible pin after a failed refresh and updates it on recovery', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    snippetViewerDataSpy.getSnippetViewerData$
      .mockReturnValueOnce(of([{ id: 'two', textcontent: 'before' }]))
      .mockReturnValueOnce(throwError(() => new Error('offline')))
      .mockReturnValueOnce(of([{ id: 'two', textcontent: 'after' }]));
    const events = switchPin();
    const refresh = (): void => {
      events.next({ id: 'two', operationType: 'replace' });
      fixture.detectChanges();
    };
    refresh();
    expect(component.rows()).toEqual([{ id: 'two', textcontent: 'before' }]);
    expect(component.failed()).toBe(true);
    refresh();
    expect(component.rows()).toEqual([{ id: 'two', textcontent: 'after' }]);
    expect(component.failed()).toBe(false);
  });

  it('ignores unrelated replacements and catches up after registration', () => {
    snippetViewerDataSpy.getSnippetViewerData$
      .mockReturnValueOnce(of([{ id: 'two', textcontent: 'before' }]))
      .mockReturnValueOnce(of([{ id: 'two', textcontent: 'latest' }]));
    const events = switchPin();
    expect(fixture.nativeElement.textContent).toContain('before');
    snippetViewerDataSpy.getSnippetViewerData$.mockClear();
    events.next({ id: 'other', operationType: 'replace' });
    expect(snippetViewerDataSpy.getSnippetViewerData$).not.toHaveBeenCalled();
    changestreamSpy.getNotification.mock.lastCall[2].onReady();
    expect(snippetViewerDataSpy.getSnippetViewerData$).toHaveBeenCalledExactlyOnceWith('two');
    expect(component.rows()).toEqual([{ id: 'two', textcontent: 'latest' }]);
    events.next({ id: 'two', operationType: 'update', content: { deleted: true } });
    expect(component.rows()).toEqual([]);
    snippetViewerDataSpy.getSnippetViewerData$.mockReturnValueOnce(
      of([{ id: 'two', deleted: true }]),
    );
    changestreamSpy.getNotification.mock.lastCall[2].onReady();
    expect(snippetViewerDataSpy.getSnippetViewerData$).toHaveBeenNthCalledWith(2, 'two');
    expect(component.rows()).toEqual([]);
  });

  it('clears the old pin immediately and cancels both subscriptions on navigation', () => {
    component.rows.set([{ id: 'old' }]);
    const pending = new Subject();
    snippetViewerDataSpy.getSnippetViewerData$.mockReturnValueOnce(pending);
    const notifications = switchPin();
    expect(component.rows()).toEqual([]);
    expect(snippetViewerDataSpy.getSnippetViewerData$).toHaveBeenLastCalledWith('two');
    expect(pending.observed).toBe(true);
    expect(notifications.observed).toBe(true);
    setPin();
    expect(component.loading()).toBe(false);
    expect(component.rows()).toEqual([]);
    expect(notifications.observed).toBe(false);
    expect(pending.observed).toBe(false);
  });

  it.each([{ operationType: 'replace' }, { operationType: 'update', removedFields: ['tags'] }])(
    'refreshes a queued $operationType without merging obsolete fields',
    (event) => {
      const pending = new Subject();
      const replacement = [{ id: 'two', textcontent: 'new' }];
      snippetViewerDataSpy.getSnippetViewerData$
        .mockReturnValueOnce(pending)
        .mockReturnValueOnce(of(replacement));
      const notifications = switchPin();
      notifications.next({ id: 'two', ...event });
      pending.next([{ id: 'two', tags: ['obsolete'] }]);
      pending.complete();
      expect(component.rows()).toEqual(replacement);
      expect(component.rows()[0].tags).toBeUndefined();
    },
  );

  it('cancels an outstanding replacement when destroyed', () => {
    const notifications = switchPin();
    const pending = new Subject();
    snippetViewerDataSpy.getSnippetViewerData$.mockReturnValueOnce(pending);
    notifications.next({ id: 'two', operationType: 'replace' });
    expect(pending.observed).toBe(true);
    fixture.destroy();
    expect(pending.observed).toBe(false);
    expect(notifications.observed).toBe(false);
  });
});

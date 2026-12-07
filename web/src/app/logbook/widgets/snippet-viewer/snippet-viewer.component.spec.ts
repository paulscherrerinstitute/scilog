import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SnippetViewerComponent } from './snippet-viewer.component';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ChangeStreamService } from '@shared/change-stream.service';
import { SnippetViewerDataService } from '@shared/remote-data.service';
import { ViewsService } from '@shared/views.service';
import { of, Subject } from 'rxjs';

class ViewsServiceMock {
  currentWidgetConfigs = of([{ config: { filter: { targetId: 1 } } }]);
}

describe('SnippetViewerComponent', () => {
  let component: SnippetViewerComponent;
  let fixture: ComponentFixture<SnippetViewerComponent>;
  let logbookInfoSpy: any;
  let snippetViewerDataSpy: any;
  let changestreamSpy: any;

  logbookInfoSpy = {
    logbookInfo: vi.fn().mockName('LogbookInfoService.logbookInfo'),
    getAvailLogbooks: vi.fn().mockName('LogbookInfoService.getAvailLogbooks'),
  };
  logbookInfoSpy.logbookInfo.mockReturnValue([]);
  snippetViewerDataSpy = {
    getSnippetViewerData: vi.fn().mockName('SnippetViewerDataService.getSnippetViewerData'),
  };

  changestreamSpy = {
    getNotification: vi.fn().mockName('ChangeStreamService.getNotification'),
  };
  changestreamSpy.getNotification.mockReturnValue(of({}));

  beforeEach(async () => {
    changestreamSpy.getNotification.mockReturnValue(of({}));
    snippetViewerDataSpy.getSnippetViewerData.mockResolvedValue([]);
    await TestBed.configureTestingModule({
      imports: [SnippetViewerComponent],
      providers: [
        { provide: LogbookInfoService, useValue: logbookInfoSpy },
        { provide: ViewsService, useClass: ViewsServiceMock },
        { provide: SnippetViewerDataService, useValue: snippetViewerDataSpy },
        { provide: ChangeStreamService, useValue: changestreamSpy },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(SnippetViewerComponent);
    component = fixture.componentInstance;
    component.configIndex = 0;
    fixture.detectChanges();
  });

  it('should get data from dataService', () => {
    expect(snippetViewerDataSpy.getSnippetViewerData).toHaveBeenCalledWith(
      component.config.filter.targetId,
    );
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
  it('reloads a replacement snapshot instead of merging obsolete fields', async () => {
    const notifications = new Subject<any>();
    const original = { id: 'one', textcontent: 'old', tags: ['obsolete'] };
    component.snippetData = [original];
    component.snippetId = 'one';
    const replacement = [{ id: 'one', textcontent: 'new' }];
    changestreamSpy.getNotification.mockReturnValue(notifications);
    snippetViewerDataSpy.getSnippetViewerData.mockResolvedValue(replacement);
    component.startNotificationManager();
    notifications.next({
      id: 'one',
      operationType: 'replace',
      content: { id: 'one', textcontent: 'new' },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(component.snippetData).toEqual(replacement);
    expect(component.snippetData[0].tags).toBeUndefined();
    changestreamSpy.getNotification.mockReturnValue(of({}));
  });

  it('does not publish a replacement reload after the subscription closes', async () => {
    const notifications = new Subject<any>();
    let finish!: (value: any[]) => void;
    snippetViewerDataSpy.getSnippetViewerData.mockReturnValue(
      new Promise((resolve) => (finish = resolve)),
    );
    changestreamSpy.getNotification.mockReturnValue(notifications);
    component.startNotificationManager();
    notifications.next({ id: 'one', operationType: 'replace', content: { id: 'one' } });
    component.ngOnDestroy();
    finish([{ id: 'one', textcontent: 'stale' }]);
    await vi.advanceTimersByTimeAsync(0);
    const stale = { id: 'one', textcontent: 'stale' };
    expect(component.snippetData).not.toEqual([stale]);
    changestreamSpy.getNotification.mockReturnValue(of({}));
  });
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

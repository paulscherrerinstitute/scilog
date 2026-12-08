import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SnippetViewerComponent } from './snippet-viewer.component';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ChangeStreamService } from '@shared/change-stream.service';
import { SnippetViewerDataService } from '@shared/remote-data.service';
import { ViewsService } from '@shared/views.service';
import { of } from 'rxjs';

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
});

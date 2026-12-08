import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LogbookWidgetComponent } from './logbook-cover.component';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { of } from 'rxjs';
import { Logbooks } from '@model/logbooks';
import { provideRouter } from '@angular/router';
import { Component, ChangeDetectionStrategy } from '@angular/core';

class UserPreferencesMock {
  userInfo = {
    roles: ['roles'],
  };
}

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  template: '',
})
class DummyComponent {}

describe('LogbookWidgetComponent', () => {
  let component: LogbookWidgetComponent;
  let fixture: ComponentFixture<LogbookWidgetComponent>;
  let logbookSpy: any;
  let logbookItemDataSpy: any;

  let logbookMock: Logbooks = {
    id: '6058c1dbd9574d6f51e4b650',
    ownerGroup: 'p17642',
    accessGroups: ['slscsaxs'],
    snippetType: 'logbook',
    isPrivate: false,
    defaultOrder: 1616429531087000,
    createdAt: '2021-03-22T16:12:11.087Z',
    createdBy: 'wakonig_k@psi.ch',
    updatedAt: '2021-03-22T16:12:11.087Z',
    updatedBy: 'wakonig_k@psi.ch',
    parentId: '602d438ddaa91a637da2181a',
    tags: [],
    versionable: true,
    deleted: false,
    updateACL: ['updateRole'],
    deleteACL: ['deleteRole'],
  };

  logbookSpy = {
    logbookInfo: vi.fn().mockName('LogbookInfoService.logbookInfo'),
  };
  logbookSpy.logbookInfo.mockReturnValue([]);

  logbookItemDataSpy = {
    getFile: vi.fn().mockName('LogbookItemDataService.getFile'),
    getImage: vi.fn().mockName('LogbookItemDataService.getImage'),
  };
  logbookItemDataSpy.getFile.mockReturnValue(of({}));

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LogbookWidgetComponent],
      providers: [
        { provide: LogbookInfoService, useValue: logbookSpy },
        { provide: UserPreferencesService, useClass: UserPreferencesMock },
        { provide: LogbookItemDataService, useValue: logbookItemDataSpy },
        provideRouter([{ path: '', component: DummyComponent }]),
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(LogbookWidgetComponent);
    component = fixture.componentInstance;
    component['logbook'] = logbookMock;

    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

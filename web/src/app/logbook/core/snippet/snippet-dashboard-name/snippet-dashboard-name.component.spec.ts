import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SnippetDashboardNameComponent } from './snippet-dashboard-name.component';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { of } from 'rxjs';
import { Paragraphs } from '@model/paragraphs';

class DialogRefMock {
  close() {}
}

describe('SnippetDashboardNameComponent', () => {
  let component: SnippetDashboardNameComponent;
  let fixture: ComponentFixture<SnippetDashboardNameComponent>;
  let logbookItemDataSpy: any;
  logbookItemDataSpy = {
    uploadParagraph: vi.fn().mockName('LogbookItemDataService.uploadParagraph'),
  };
  logbookItemDataSpy.uploadParagraph.mockReturnValue(of({}).toPromise());

  let snippetMock: Paragraphs = {
    id: '6058c1dbd9574d6f51e4b650',
    ownerGroup: 'p17642',
    accessGroups: ['slscsaxs'],
    snippetType: 'paragraph',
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
    textcontent: '<p>test</p>',
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SnippetDashboardNameComponent],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: snippetMock },
        { provide: MatDialogRef, useClass: DialogRefMock },
        { provide: LogbookItemDataService, useValue: logbookItemDataSpy },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(SnippetDashboardNameComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    logbookItemDataSpy.uploadParagraph.mockClear();
    // mockDialogRef.close.calls.reset();
  });

  // afterEach(() => {
  //   logbookItemDataSpy.uploadParagraph.calls.reset();
  //   mockDialogRef.close.calls.reset();
  // })

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps typed changes local on cancel', async () => {
    await fixture.whenStable();
    const input = fixture.nativeElement.querySelector('input');
    const before = snippetMock.dashboardName;
    input.value = 'different';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(component.name).toBe('different');
    const close = vi.spyOn(component['dialogRef'], 'close');
    fixture.nativeElement.querySelector('button').click();
    expect(close).toHaveBeenCalledTimes(1);
    expect(snippetMock.dashboardName).toBe(before);
    expect(logbookItemDataSpy.uploadParagraph).not.toHaveBeenCalled();
  });

  it('retains a failed draft and retries only once', async () => {
    const close = vi.spyOn(component['dialogRef'], 'close');
    const before = snippetMock.dashboardName;
    component.name = 'New';
    logbookItemDataSpy.uploadParagraph.mockRejectedValueOnce(new Error('offline'));
    await component.saveClick();
    expect(close).not.toHaveBeenCalled();
    expect(snippetMock.dashboardName).toBe(before);
    expect(component.failed()).toBe(true);
    await Promise.all([component.saveClick(), component.saveClick()]);
    expect(logbookItemDataSpy.uploadParagraph).toHaveBeenCalledTimes(2);
    expect(logbookItemDataSpy.uploadParagraph).toHaveBeenLastCalledWith(
      { dashboardName: 'New' },
      snippetMock.id,
    );
    expect(snippetMock.dashboardName).toBe('New');
    expect(close).toHaveBeenCalledTimes(1);
    snippetMock.dashboardName = before;
  });

  it('should upload the new paragraph', () => {
    component.saveClick();
    expect(component['dataService'].uploadParagraph).toHaveBeenCalledTimes(1);
  });

  it('ignores save and cancel while a successful save is closing', async () => {
    const close = vi.spyOn(component['dialogRef'], 'close');
    await component.saveClick();
    await component.saveClick();
    component.cancelClick();
    expect(logbookItemDataSpy.uploadParagraph).toHaveBeenCalledTimes(1);
    expect(component['dialogRef'].disableClose).toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
  });
});

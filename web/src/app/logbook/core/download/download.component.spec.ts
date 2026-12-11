import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DownloadComponent } from './download.component';
import { ActivatedRoute } from '@angular/router';
import { of } from 'rxjs';
import { QueryParams } from 'src/testing/logbook-mocks';
import { LogbookItemDataService } from '@shared/remote-data.service';

class NativeElementMock {
  href: string = '';
  download: string = '';
  click() {}
}

describe('DownloadComponent', () => {
  let component: DownloadComponent;
  let fixture: ComponentFixture<DownloadComponent>;
  const queryParams = new QueryParams();
  queryParams.set('type', '?');
  let logbookItemDataServiceSpy: any;

  const activatedRouteMock = {
    parent: { url: of(queryParams) },
    snapshot: { params: { fileId: '1234' } },
  };

  logbookItemDataServiceSpy = {
    getFilesnippet: vi.fn().mockName('LogbookItemDataService.getFilesnippet'),
    getImage: vi.fn().mockName('LogbookItemDataService.getImage'),
  };
  logbookItemDataServiceSpy.getFilesnippet.mockReturnValue(of({}));
  logbookItemDataServiceSpy.getImage.mockReturnValue(
    of(new Blob(['data:image/png;base64,iVBORw0KGgoAAAANSUhE'], { type: 'image/png' })).toPromise(),
  );

  beforeEach(async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test-download');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue(undefined);
    await TestBed.configureTestingModule({
      imports: [DownloadComponent],
      providers: [
        { provide: ActivatedRoute, useValue: activatedRouteMock },
        { provide: LogbookItemDataService, useValue: logbookItemDataServiceSpy },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(DownloadComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    logbookItemDataServiceSpy.getFilesnippet.mockClear();
    logbookItemDataServiceSpy.getImage.mockClear();
  });

  it('should create', () => {
    const asyncFunc: () => Promise<void> = async () => {
      await new Promise((resolve) => resolve(undefined));
    };
    component.exportData = asyncFunc;
    component['downloadLink'].nativeElement = new NativeElementMock();
    expect(component).toBeTruthy();
  });

  it('should export data', async () => {
    component['downloadLink'].nativeElement = new NativeElementMock();
    logbookItemDataServiceSpy.getFilesnippet.mockClear();
    logbookItemDataServiceSpy.getImage.mockClear();

    await component.exportData();
    expect(component['logbookItemDataService'].getFilesnippet).toHaveBeenCalled();
    expect(component['logbookItemDataService'].getImage).toHaveBeenCalled();
  });

  it('says the download failed when the server sends no file', async () => {
    const link = new NativeElementMock();
    vi.spyOn(link, 'click');
    component['downloadLink'].nativeElement = link;
    logbookItemDataServiceSpy.getImage.mockResolvedValueOnce(null);
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    component.failed = false;

    await component.exportData();

    expect(component.failed).toBe(true);
    expect(link.click).not.toHaveBeenCalled();
  });
});

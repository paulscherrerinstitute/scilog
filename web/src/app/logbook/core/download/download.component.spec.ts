import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { DownloadComponent } from './download.component';

describe('DownloadComponent', () => {
  let params: BehaviorSubject<{ fileId: string }>;
  const service = {
    getFilesnippet$: vi.fn(),
    getImage$: vi.fn(),
  };
  beforeEach(() => {
    params = new BehaviorSubject({ fileId: '1234' });
    service.getFilesnippet$.mockReset().mockReturnValue(of({ id: '1234', fileExtension: 'png' }));
    service.getImage$.mockReset().mockReturnValue(of(new Blob()));
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test-download');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue(undefined);
    TestBed.configureTestingModule({
      imports: [DownloadComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { params } },
        { provide: LogbookItemDataService, useValue: service },
      ],
    });
  });

  it('downloads the requested file and releases its object URL', async () => {
    const blob = new Blob(['measurement']);
    service.getImage$.mockReturnValueOnce(of(blob));
    const clicked = vi.fn();
    vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked(this, this.href, this.download);
    });
    const fixture = TestBed.createComponent(DownloadComponent);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    expect(service.getFilesnippet$).toHaveBeenCalledExactlyOnceWith('1234');
    expect(service.getImage$).toHaveBeenCalledWith('1234');
    expect(fixture.nativeElement.querySelector('.download-link').download).toBe('1234.png');
    expect(clicked).toHaveBeenCalledExactlyOnceWith(
      fixture.nativeElement.querySelector('.download-link'),
      'blob:test-download',
      '1234.png',
    );
    expect(clicked.mock.calls[0][0]).toBe(fixture.nativeElement.querySelector('.download-link'));
    expect(vi.mocked(URL.createObjectURL).mock.calls[0][0]).toBe(blob);
    expect(clicked).toHaveBeenCalledBefore(vi.mocked(URL.revokeObjectURL));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-download');
  });

  it('records download failures without clicking the link', async () => {
    service.getFilesnippet$.mockReturnValueOnce(throwError(() => new Error('offline')));
    const fixture = TestBed.createComponent(DownloadComponent);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance['download'].error()).toBeTruthy();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  });

  it('cancels stale metadata reads on route changes and teardown', () => {
    const previous = new Subject<{ id: string }>();
    const next = new Subject<{ id: string }>();
    service.getFilesnippet$.mockReturnValueOnce(previous).mockReturnValueOnce(next);
    const fixture = TestBed.createComponent(DownloadComponent);
    fixture.autoDetectChanges();
    expect(previous.observed).toBe(true);
    params.next({ fileId: 'second' });
    TestBed.tick();
    expect(previous.observed).toBe(false);
    expect(next.observed).toBe(true);
    fixture.destroy();
    expect(next.observed).toBe(false);
    expect(service.getImage$).not.toHaveBeenCalled();
  });

  it('says the download failed when the server sends no file', async () => {
    service.getImage$.mockReturnValueOnce(of(null));
    const fixture = TestBed.createComponent(DownloadComponent);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain(
      'could not be downloaded',
    );
    expect(fixture.nativeElement.textContent).toContain('It may have been removed');
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  });
});

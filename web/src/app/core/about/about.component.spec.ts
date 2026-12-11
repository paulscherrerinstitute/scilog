import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AppConfigService } from 'src/app/app-config.service';
import { AboutComponent } from './about.component';

// A non-root API URL catches accidental requests to the frontend or loss of the API prefix.
const api = 'https://api.example/api/v1/';

describe('AboutComponent', () => {
  let fixture: ComponentFixture<AboutComponent>;
  let http: HttpTestingController;
  const label = () => fixture.nativeElement.querySelector('.about__version').textContent.trim();

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AboutComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AppConfigService,
          useValue: { getConfig: () => ({ lbBaseURL: api, help: 'https://docs.example/' }) },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AboutComponent);
    fixture.autoDetectChanges();
  });

  afterEach(() => http.verify());

  it('renders the fetched release without manual change detection', async () => {
    expect(label()).toBe('Loading version…');
    http.expectOne(`${api}health/live`).flush({ status: 'pass', releaseId: '8.7.6' });
    await fixture.whenStable();
    expect(label()).toBe('Version 8.7.6');
    expect(fixture.nativeElement.querySelector('nav a').href).toBe('https://docs.example/');
  });

  it.each([null, {}, { releaseId: '' }, { releaseId: 123 }])(
    'does not invent a version for an invalid health response: %j',
    async (body) => {
      http.expectOne(`${api}health/live`).flush(body);
      await fixture.whenStable();
      expect(label()).toBe('Version unavailable');
    },
  );

  it('keeps the popup usable when the backend fails', async () => {
    http
      .expectOne(`${api}health/live`)
      .flush('Offline', { status: 503, statusText: 'Unavailable' });
    await fixture.whenStable();
    expect(label()).toBe('Version unavailable');
    expect(fixture.nativeElement.querySelector('[aria-label="Close About SciLog"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelectorAll('nav a')).toHaveLength(2);
  });

  it('cancels the request when closed before the response arrives', () => {
    const request = http.expectOne(`${api}health/live`);
    fixture.destroy();
    expect(request.cancelled).toBe(true);
  });
});

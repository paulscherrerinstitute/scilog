import type { Mock } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AppConfigService } from '../../app-config.service';
import { ServerSettingsService } from '../config/server-settings.service';
import { AvatarLease, AvatarService } from './avatar.service';

// Each observer models a mounted component; releasing also drops its subscription.
describe('AvatarService', () => {
  const endpoint = 'https://scilog.example/api/v1/avatars';
  const image = new Blob(['avatar'], { type: 'image/png' });
  let service: AvatarService;
  let http: HttpTestingController;
  let createUrl: Mock;
  let revokeUrl: Mock;

  function observe(lease: AvatarLease) {
    const values: Array<string | null> = [];
    const subscription = lease.url.subscribe((value) => values.push(value));
    return {
      values,
      latest: () => values[values.length - 1],
      release: () => {
        subscription.unsubscribe();
        lease.release();
      },
    };
  }

  async function respond(email = 'alice@example.org', blob: Blob | null = image, status = 200) {
    const request = http.expectOne(
      (req) => req.url === endpoint && req.params.get('email') === email,
    );
    request.flush(blob, { status, statusText: status === 204 ? 'No Content' : 'OK' });
    await Promise.resolve();
    return request;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    let urlNumber = 0;
    createUrl = vi.fn(() => `blob:avatar-${++urlNumber}`);
    revokeUrl = vi.fn();
    const OriginalURL = URL;
    vi.stubGlobal(
      'URL',
      class extends OriginalURL {
        static createObjectURL = createUrl;
        static revokeObjectURL = revokeUrl;
      },
    );
    TestBed.configureTestingModule({
      providers: [
        AppConfigService,
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ServerSettingsService,
          useValue: { getServerAddress: () => 'https://scilog.example/api/v1/' },
        },
      ],
      teardown: { destroyAfterEach: true },
    });
    service = TestBed.inject(AvatarService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    service.ngOnDestroy();
    http.verify();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('fetches a normalized email as a binary GET and creates a blob URL', async () => {
    const avatar = observe(service.acquire(' Alice@Example.org '));
    const request = await respond();
    expect(request.request.method).toBe('GET');
    expect(request.request.responseType).toBe('blob');
    expect(avatar.latest()).toMatch(/^blob:/);
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(createUrl).toHaveBeenCalledWith(image);
    avatar.release();
  });

  it('keeps initials without requests or retries when Gravatar is disabled in config.json', async () => {
    const config = TestBed.inject(AppConfigService).loadAppConfig();
    http.expectOne('/assets/config.json').flush({ gravatarEnabled: false });
    await config;
    const first = observe(service.acquire('alice@example.org'));
    const second = observe(service.acquire('bob@example.org'));
    expect(first.latest()).toBeNull();
    expect(second.latest()).toBeNull();
    await vi.advanceTimersByTimeAsync(300000);
    http.expectNone((req) => req.url === endpoint);
    expect(createUrl).not.toHaveBeenCalled();
    first.release();
    second.release();
  });

  it('fetches avatars when Gravatar is explicitly enabled in config.json', async () => {
    const config = TestBed.inject(AppConfigService).loadAppConfig();
    http.expectOne('/assets/config.json').flush({ gravatarEnabled: true });
    await config;
    const avatar = observe(service.acquire('alice@example.org'));
    await respond();
    expect(avatar.latest()).toMatch(/^blob:/);
    avatar.release();
  });

  it('shares one pending request and blob URL between messages by the same author', async () => {
    const first = observe(service.acquire('Alice@example.org'));
    const second = observe(service.acquire(' alice@example.org '));
    await respond();
    const third = observe(service.acquire('alice@example.org'));
    expect(second.latest()).toBe(first.latest());
    expect(third.latest()).toBe(first.latest());
    http.expectNone((req) => req.url === endpoint);
    expect(createUrl).toHaveBeenCalledTimes(1);
    first.release();
    second.release();
    third.release();
  });

  it('keeps initials for absent emails and plain account names', () => {
    for (const author of [null, undefined, '', 'bec', 'a@@example.org', 'a b@example.org']) {
      const avatar = observe(service.acquire(author));
      expect(avatar.latest()).toBeNull();
      avatar.release();
    }
    http.expectNone((req) => req.url === endpoint);
  });

  it('caches genuine missing avatars without scheduling failure retries', async () => {
    const first = observe(service.acquire('alice@example.org'));
    await respond('alice@example.org', null, 204);
    expect(first.latest()).toBeNull();
    await vi.advanceTimersByTimeAsync(60000);
    http.expectNone((req) => req.url === endpoint);
    const refreshed = observe(service.acquire('alice@example.org'));
    await respond();
    expect(refreshed.latest()).toMatch(/^blob:/);
    first.release();
    refreshed.release();
  });

  it('shares one retry and updates mounted consumers after a temporary failure', async () => {
    const first = observe(service.acquire('alice@example.org'));
    const second = observe(service.acquire('alice@example.org'));
    http
      .expectOne((req) => req.url === endpoint)
      .flush(null, { status: 503, statusText: 'Unavailable' });
    await Promise.resolve();
    expect(first.latest()).toBeNull();
    expect(second.latest()).toBeNull();
    await vi.advanceTimersByTimeAsync(59999);
    http.expectNone((req) => req.url === endpoint);
    await vi.advanceTimersByTimeAsync(1);
    await respond();
    expect(first.latest()).toMatch(/^blob:/);
    expect(second.latest()).toBe(first.latest());
    expect(createUrl).toHaveBeenCalledTimes(1);
    first.release();
    second.release();
    await vi.advanceTimersByTimeAsync(60000);
    http.expectNone((req) => req.url === endpoint);
  });

  it('stops retrying when the last consumer leaves and can resume on reacquisition', async () => {
    const first = observe(service.acquire('alice@example.org'));
    const second = observe(service.acquire('alice@example.org'));
    http.expectOne((req) => req.url === endpoint).error(new ProgressEvent('error'));
    await Promise.resolve();
    first.release();
    await vi.advanceTimersByTimeAsync(60000);
    http.expectOne((req) => req.url === endpoint).error(new ProgressEvent('error'));
    await Promise.resolve();
    second.release();
    await vi.advanceTimersByTimeAsync(60000);
    http.expectNone((req) => req.url === endpoint);
    const reacquired = observe(service.acquire('alice@example.org'));
    await respond();
    expect(reacquired.latest()).toMatch(/^blob:/);
    reacquired.release();
  });

  it('rejects SVG content and cancels its retry when no consumer remains', async () => {
    const avatar = observe(service.acquire('alice@example.org'));
    await respond('alice@example.org', new Blob(['<svg/>'], { type: 'image/svg+xml' }));
    expect(avatar.latest()).toBeNull();
    expect(createUrl).not.toHaveBeenCalled();
    avatar.release();
    await vi.advanceTimersByTimeAsync(60000);
    http.expectNone((req) => req.url === endpoint);
  });

  it('refreshes after five minutes without revoking an image still used by a message', async () => {
    const first = observe(service.acquire('alice@example.org'));
    await respond();
    const oldUrl = first.latest();
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    const refreshed = observe(service.acquire('alice@example.org'));
    await respond();
    expect(refreshed.latest()).not.toBe(oldUrl);
    expect(revokeUrl).not.toHaveBeenCalledWith(oldUrl);
    first.release();
    expect(revokeUrl).toHaveBeenCalledTimes(1);
    expect(revokeUrl).toHaveBeenCalledWith(oldUrl);
    first.release();
    expect(revokeUrl).toHaveBeenCalledTimes(1);
    refreshed.release();
  });

  it('revokes unused evicted URLs but preserves actively displayed images', async () => {
    const first = observe(service.acquire('first@example.org'));
    await respond('first@example.org');
    const firstUrl = first.latest();
    let unusedUrl: string | null = null;
    for (let index = 0; index < 513; index++) {
      const avatar = observe(service.acquire(`${index}@example.org`));
      await respond(`${index}@example.org`);
      if (index === 0) unusedUrl = avatar.latest();
      avatar.release();
    }
    expect(revokeUrl).toHaveBeenCalledWith(unusedUrl);
    expect(revokeUrl).not.toHaveBeenCalledWith(firstUrl);
    first.release();
    expect(revokeUrl).toHaveBeenCalledWith(firstUrl);
  });

  it('revokes cached URLs and cancels retries when the service is destroyed', async () => {
    const avatar = observe(service.acquire('alice@example.org'));
    await respond();
    const url = avatar.latest();
    const failing = observe(service.acquire('offline@example.org'));
    http
      .expectOne((req) => req.params.get('email') === 'offline@example.org')
      .error(new ProgressEvent('error'));
    await Promise.resolve();
    service.ngOnDestroy();
    expect(revokeUrl).toHaveBeenCalledTimes(1);
    expect(revokeUrl).toHaveBeenCalledWith(url);
    await vi.advanceTimersByTimeAsync(60000);
    http.expectNone((req) => req.url === endpoint);
    avatar.release();
    failing.release();
  });

  it('does not allocate a blob URL after a pending lookup has been disposed', async () => {
    const avatar = observe(service.acquire('alice@example.org'));
    service.ngOnDestroy();
    await respond();
    expect(avatar.latest()).toBeNull();
    expect(createUrl).not.toHaveBeenCalled();
    avatar.release();
  });
  it('allows the backend worst-case queue budget before completing a healthy image', async () => {
    const avatar = observe(service.acquire('alice@example.org'));
    const request = http.expectOne((req) => req.url === endpoint);
    await vi.advanceTimersByTimeAsync(25000);
    expect(request.cancelled).toBe(false);
    request.flush(image);
    await Promise.resolve();
    expect(avatar.latest()).toMatch(/^blob:/);
    avatar.release();
  });

  it('still times out a stalled request and retries it for mounted consumers', async () => {
    const avatar = observe(service.acquire('alice@example.org'));
    const request = http.expectOne((req) => req.url === endpoint);
    await vi.advanceTimersByTimeAsync(30000);
    expect(request.cancelled).toBe(true);
    expect(avatar.latest()).toBeNull();
    await vi.advanceTimersByTimeAsync(60000);
    await respond();
    expect(avatar.latest()).toMatch(/^blob:/);
    avatar.release();
  });

  it('keeps one retry stream for a mounted author across cache eviction', async () => {
    const first = observe(service.acquire('pinned@example.org'));
    http
      .expectOne((req) => req.params.get('email') === 'pinned@example.org')
      .flush(null, { status: 503, statusText: 'Unavailable' });
    await Promise.resolve();
    for (let index = 0; index < 512; index++) {
      const avatar = observe(service.acquire(`${index}@example.org`));
      await respond(`${index}@example.org`);
      avatar.release();
    }
    const second = observe(service.acquire('pinned@example.org'));
    http.expectNone((req) => req.url === endpoint);
    await vi.advanceTimersByTimeAsync(60000);
    await respond('pinned@example.org');
    expect(first.latest()).toMatch(/^blob:/);
    expect(second.latest()).toBe(first.latest());
    first.release();
    expect(revokeUrl).not.toHaveBeenCalledWith(second.latest());
    second.release();
    expect(revokeUrl).toHaveBeenCalledWith(first.latest());
    await vi.advanceTimersByTimeAsync(60000);
    http.expectNone((req) => req.url === endpoint);
  });

  it('shares a pending evicted stream and preserves its identity when an older lease leaves', async () => {
    const old = observe(service.acquire('pinned@example.org'));
    await respond('pinned@example.org');
    await vi.advanceTimersByTimeAsync(300000);
    const current = observe(service.acquire('pinned@example.org'));
    const pending = http.expectOne((req) => req.params.get('email') === 'pinned@example.org');
    old.release();
    for (let index = 0; index < 512; index++) {
      const avatar = observe(service.acquire(`${index}@example.org`));
      await respond(`${index}@example.org`);
      avatar.release();
    }
    const next = observe(service.acquire('pinned@example.org'));
    http.expectNone((req) => req.url === endpoint);
    pending.flush(image);
    await Promise.resolve();
    expect(next.latest()).toMatch(/^blob:/);
    expect(current.latest()).toBe(next.latest());
    current.release();
    next.release();
  });
});

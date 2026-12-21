import type { Mock } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AppConfigService } from '../../app-config.service';
import { ServerSettingsService } from '../config/server-settings.service';
import { Observable } from 'rxjs';
import { AvatarService } from './avatar.service';

// Each observer models a mounted component; releasing also drops its subscription.
describe('AvatarService', () => {
  const endpoint = 'https://scilog.example/api/v1/avatars';
  const image = new Blob(['avatar'], { type: 'image/png' });
  let service: AvatarService;
  let http: HttpTestingController;
  let createUrl: Mock;
  let revokeUrl: Mock;

  function observe(url: Observable<string | null>) {
    const values: Array<string | null> = [];
    const subscription = url.subscribe((value) => values.push(value));
    return {
      values,
      latest: () => values[values.length - 1],
      release: () => {
        subscription.unsubscribe();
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
    http.verify();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('runs two requests at a time and skips queued authors whose views have gone', async () => {
    const avatars = ['a', 'b', 'c', 'd', 'e'].map((name) =>
      observe(service.urlFor(name + '@example.org')),
    );
    const [a, b, c, d, e] = avatars;
    const requests = http.match((req) => req.url === endpoint);
    expect(requests.map((req) => req.request.params.get('email'))).toEqual([
      'a@example.org',
      'b@example.org',
    ]);
    expect(d.values).toEqual([null]);
    c.release();
    a.release();
    expect(requests[0].cancelled).toBe(true);
    http.expectNone((req) => req.params.get('email') === 'e@example.org');
    await respond('d@example.org');
    await respond('e@example.org');
    expect(d.latest()).toMatch(/^blob:/);
    expect(e.latest()).toMatch(/^blob:/);
    b.release();
    d.release();
    e.release();
  });

  it('starts the timeout on dispatch and shares a queued request', async () => {
    const a = observe(service.urlFor('a@example.org'));
    const b = observe(service.urlFor('b@example.org'));
    const c = observe(service.urlFor('c@example.org'));
    const same = observe(service.urlFor('C@example.org'));
    await vi.advanceTimersByTimeAsync(20000);
    await respond('a@example.org');
    await respond('b@example.org');
    await vi.advanceTimersByTimeAsync(20000);
    await respond('c@example.org');
    expect(c.latest()).toMatch(/^blob:/);
    expect(same.latest()).toBe(c.latest());
    for (const avatar of [a, b, c, same]) avatar.release();
  });

  it('frees slots during retry delays and queues retries behind active requests', async () => {
    const a = observe(service.urlFor('a@example.org'));
    const b = observe(service.urlFor('b@example.org'));
    const c = observe(service.urlFor('c@example.org'));
    await respond('a@example.org', null, 503);
    await respond('c@example.org');
    await respond('b@example.org');
    await vi.advanceTimersByTimeAsync(45000);
    const d = observe(service.urlFor('d@example.org'));
    const e = observe(service.urlFor('e@example.org'));
    await vi.advanceTimersByTimeAsync(15000);
    http.expectNone((req) => req.params.get('email') === 'a@example.org');
    await respond('d@example.org');
    await respond('a@example.org');
    await respond('e@example.org');
    expect(a.latest()).toMatch(/^blob:/);
    for (const avatar of [a, b, c, d, e]) avatar.release();
  });

  it('fetches a normalized email as a binary GET and creates a blob URL', async () => {
    const avatar = observe(service.urlFor(' Alice@Example.org '));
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
    const first = observe(service.urlFor('alice@example.org'));
    const second = observe(service.urlFor('bob@example.org'));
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
    const avatar = observe(service.urlFor('alice@example.org'));
    await respond();
    expect(avatar.latest()).toMatch(/^blob:/);
    avatar.release();
  });

  it('shares one pending request and blob URL between messages by the same author', async () => {
    const first = observe(service.urlFor('Alice@example.org'));
    const second = observe(service.urlFor(' alice@example.org '));
    await respond();
    const third = observe(service.urlFor('alice@example.org'));
    expect(second.latest()).toBe(first.latest());
    expect(third.latest()).toBe(first.latest());
    http.expectNone((req) => req.url === endpoint);
    expect(createUrl).toHaveBeenCalledTimes(1);
    first.release();
    second.release();
    third.release();
  });

  it('keeps initials for empty or malformed identifiers', () => {
    for (const author of [null, undefined, '', ' BEC ', 'a@@example.org', 'a b@example.org']) {
      const avatar = observe(service.urlFor(author));
      expect(avatar.latest()).toBeNull();
      avatar.release();
    }
    http.expectNone((req) => req.url === endpoint);
  });

  it('caches genuine missing avatars without scheduling failure retries', async () => {
    const first = observe(service.urlFor('alice@example.org'));
    await respond('alice@example.org', null, 204);
    expect(first.latest()).toBeNull();
    await vi.advanceTimersByTimeAsync(59999);
    const cached = observe(service.urlFor('alice@example.org'));
    expect(cached.latest()).toBeNull();
    http.expectNone((req) => req.url === endpoint);
    cached.release();
    await vi.advanceTimersByTimeAsync(1);
    http.expectNone((req) => req.url === endpoint);
    const refreshed = observe(service.urlFor('alice@example.org'));
    await respond();
    expect(refreshed.latest()).toMatch(/^blob:/);
    first.release();
    refreshed.release();
  });

  it.each([400, 403, 404, 422, 501])('keeps initials without retrying HTTP %i', async (status) => {
    const avatar = observe(service.urlFor('alice@example.org'));
    await respond('alice@example.org', null, status);
    await vi.advanceTimersByTimeAsync(180000);
    http.expectNone((req) => req.url === endpoint);
    expect(avatar.latest()).toBeNull();
    avatar.release();
  });

  it('cancels the previous retry when a failed avatar unmounts and returns quickly', async () => {
    const first = observe(service.urlFor('alice@example.org'));
    await respond('alice@example.org', null, 503);
    first.release();
    await vi.advanceTimersByTimeAsync(1000);
    const back = observe(service.urlFor('alice@example.org'));
    await respond();
    await vi.advanceTimersByTimeAsync(60000);
    http.expectNone((req) => req.url === endpoint);
    expect(back.latest()).toMatch(/^blob:/);
    back.release();
  });

  it.each([408, 429, 500, 502, 503, 504])('shares one retry after HTTP %i', async (status) => {
    const first = observe(service.urlFor('alice@example.org'));
    const second = observe(service.urlFor('alice@example.org'));
    http
      .expectOne((req) => req.url === endpoint)
      .flush(null, { status, statusText: 'Temporary failure' });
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
    const first = observe(service.urlFor('alice@example.org'));
    const second = observe(service.urlFor('alice@example.org'));
    http.expectOne((req) => req.url === endpoint).error(new ProgressEvent('error'));
    await Promise.resolve();
    first.release();
    await vi.advanceTimersByTimeAsync(60000);
    http.expectOne((req) => req.url === endpoint).error(new ProgressEvent('error'));
    await Promise.resolve();
    second.release();
    await vi.advanceTimersByTimeAsync(60000);
    http.expectNone((req) => req.url === endpoint);
    const reacquired = observe(service.urlFor('alice@example.org'));
    await respond();
    expect(reacquired.latest()).toMatch(/^blob:/);
    reacquired.release();
  });

  it('rejects HTML content without retrying', async () => {
    const avatar = observe(service.urlFor('alice@example.org'));
    await respond('alice@example.org', new Blob(['<html/>'], { type: 'text/html' }));
    expect(avatar.latest()).toBeNull();
    expect(createUrl).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60000);
    http.expectNone((req) => req.url === endpoint);
    avatar.release();
  });

  it('refreshes after five minutes without revoking an image still used by a message', async () => {
    const first = observe(service.urlFor('alice@example.org'));
    await respond();
    const oldUrl = first.latest();
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    const refreshed = observe(service.urlFor('alice@example.org'));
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

  it('releases the URL 30 seconds after the last view leaves and supports resubscription', async () => {
    const stream = service.urlFor('alice@example.org');
    const first = observe(stream);
    const second = observe(stream);
    await respond();
    first.release();
    expect(revokeUrl).not.toHaveBeenCalled();
    second.release();
    await vi.advanceTimersByTimeAsync(29999);
    expect(revokeUrl).not.toHaveBeenCalledWith(first.latest());
    await vi.advanceTimersByTimeAsync(1);
    expect(revokeUrl).toHaveBeenCalledWith(first.latest());
    const next = observe(stream);
    await respond();
    expect(next.latest()).not.toBe(first.latest());
    next.release();
  });

  it('reuses the blob on a quick return and restarts the grace period on departure', async () => {
    const first = observe(service.urlFor('alice@example.org'));
    await respond();
    first.release();
    await vi.advanceTimersByTimeAsync(29999);
    const back = observe(service.urlFor(' Alice@Example.org '));
    expect(back.values).toEqual([first.latest()]);
    http.expectNone((req) => req.url === endpoint);
    expect(createUrl).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    back.release();
    await vi.advanceTimersByTimeAsync(29999);
    expect(revokeUrl).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(revokeUrl).toHaveBeenCalledExactlyOnceWith(first.latest());
  });

  it('does not extend freshness when a view leaves just before expiry', async () => {
    const first = observe(service.urlFor('alice@example.org'));
    await respond();
    await vi.advanceTimersByTimeAsync(299000);
    first.release();
    await vi.advanceTimersByTimeAsync(1000);
    expect(revokeUrl).toHaveBeenCalledWith(first.latest());
    const back = observe(service.urlFor('alice@example.org'));
    await respond();
    expect(back.latest()).not.toBe(first.latest());
    back.release();
  });

  it('cancels an in-flight request when the last view leaves', () => {
    const first = observe(service.urlFor('alice@example.org'));
    const second = observe(service.urlFor('alice@example.org'));
    const pending = http.expectOne((req) => req.url === endpoint);
    first.release();
    expect(pending.cancelled).toBe(false);
    second.release();
    expect(pending.cancelled).toBe(true);
  });

  it('revokes cached URLs and cancels retries when the service is destroyed', async () => {
    const avatar = observe(service.urlFor('alice@example.org'));
    await respond();
    const url = avatar.latest();
    avatar.release();
    expect(revokeUrl).not.toHaveBeenCalled();
    const failing = observe(service.urlFor('offline@example.org'));
    http
      .expectOne((req) => req.params.get('email') === 'offline@example.org')
      .error(new ProgressEvent('error'));
    await Promise.resolve();
    TestBed.resetTestingModule();
    expect(revokeUrl).toHaveBeenCalledTimes(1);
    expect(revokeUrl).toHaveBeenCalledWith(url);
    await vi.advanceTimersByTimeAsync(60000);
    http.expectNone((req) => req.url === endpoint);
    avatar.release();
    failing.release();
  });

  it('does not allocate a blob URL after a pending lookup has been disposed', async () => {
    const avatar = observe(service.urlFor('alice@example.org'));
    const pending = http.expectOne((req) => req.url === endpoint);
    TestBed.resetTestingModule();
    expect(pending.cancelled).toBe(true);
    expect(avatar.latest()).toBeNull();
    expect(createUrl).not.toHaveBeenCalled();
    avatar.release();
  });
  it('allows the backend worst-case queue budget before completing a healthy image', async () => {
    const avatar = observe(service.urlFor('alice@example.org'));
    const request = http.expectOne((req) => req.url === endpoint);
    await vi.advanceTimersByTimeAsync(25000);
    expect(request.cancelled).toBe(false);
    request.flush(image);
    await Promise.resolve();
    expect(avatar.latest()).toMatch(/^blob:/);
    avatar.release();
  });

  it('still times out a stalled request and retries it for mounted consumers', async () => {
    const avatar = observe(service.urlFor('alice@example.org'));
    const request = http.expectOne((req) => req.url === endpoint);
    await vi.advanceTimersByTimeAsync(30000);
    expect(request.cancelled).toBe(true);
    expect(avatar.latest()).toBeNull();
    await vi.advanceTimersByTimeAsync(60000);
    await respond();
    expect(avatar.latest()).toMatch(/^blob:/);
    avatar.release();
  });

  it('keeps one retry stream for a mounted author while other authors come and go', async () => {
    const first = observe(service.urlFor('pinned@example.org'));
    http
      .expectOne((req) => req.params.get('email') === 'pinned@example.org')
      .flush(null, { status: 503, statusText: 'Unavailable' });
    await Promise.resolve();
    for (let index = 0; index < 512; index++) {
      const avatar = observe(service.urlFor(`${index}@example.org`));
      await respond(`${index}@example.org`);
      avatar.release();
    }
    const second = observe(service.urlFor('pinned@example.org'));
    http.expectNone((req) => req.url === endpoint);
    await vi.advanceTimersByTimeAsync(60000);
    await respond('pinned@example.org');
    expect(first.latest()).toMatch(/^blob:/);
    expect(second.latest()).toBe(first.latest());
    first.release();
    expect(revokeUrl).not.toHaveBeenCalledWith(second.latest());
    second.release();
    await vi.advanceTimersByTimeAsync(60000);
    expect(revokeUrl).toHaveBeenCalledWith(first.latest());
    http.expectNone((req) => req.url === endpoint);
  });

  it('shares a pending refresh after the old view leaves', async () => {
    const old = observe(service.urlFor('pinned@example.org'));
    await respond('pinned@example.org');
    await vi.advanceTimersByTimeAsync(300000);
    const current = observe(service.urlFor('pinned@example.org'));
    const pending = http.expectOne((req) => req.params.get('email') === 'pinned@example.org');
    old.release();
    for (let index = 0; index < 512; index++) {
      const avatar = observe(service.urlFor(`${index}@example.org`));
      await respond(`${index}@example.org`);
      avatar.release();
    }
    const next = observe(service.urlFor('pinned@example.org'));
    http.expectNone((req) => req.url === endpoint);
    pending.flush(image);
    await Promise.resolve();
    expect(next.latest()).toMatch(/^blob:/);
    expect(current.latest()).toBe(next.latest());
    current.release();
    next.release();
  });
});

import {expect, sinon} from '@loopback/testlab';
import {AvatarService} from '../../services/avatar.service';

const HOUR = 60 * 60 * 1000;
const bytes = Buffer.from('avatar');
const image = {
  bytes,
  contentType: 'image/png',
  etag: '"6c0d659cdeda6737bde179c6b995536a9680f3ea04e4926f16deb31464b41a75"',
};
const png = () => new Response(bytes, {headers: {'Content-Type': 'image/png'}});

describe('AvatarService (unit)', () => {
  let service: AvatarService;
  let fetchStub: sinon.SinonStub;
  let now: number;

  beforeEach(() => {
    service = new AvatarService();
    now = 1000;
    sinon.stub(Date, 'now').callsFake(() => now);
    fetchStub = sinon.stub(globalThis, 'fetch').callsFake(async () => png());
  });

  afterEach(() => sinon.restore());

  it('normalizes and hashes emails, returning only image data', async () => {
    expect(await service.lookup(' MyEmailAddress@example.com ')).to.eql(image);
    expect(fetchStub.firstCall.args[0]).to.equal(
      'https://www.gravatar.com/avatar/' +
        '84059b07d4be67b806386c0aad8070a23f18836bbaae342275dc0a83414c32ee?s=96&d=404&r=g',
    );
    expect(fetchStub.firstCall.args[1]).not.to.have.property('headers');
  });

  it('shares pending downloads and cached images across requests', async () => {
    const first = service.lookup('alice@example.org');
    expect(service.lookup(' Alice@example.org ')).to.equal(first);
    expect(await first).to.eql(image);
    expect(await service.lookup('alice@example.org')).to.eql(image);
    expect(fetchStub.callCount).to.equal(1);
  });

  it('refreshes successful images after 24 hours', async () => {
    await service.lookup('alice@example.org');
    now += 24 * HOUR - 1;
    await service.lookup('alice@example.org');
    expect(fetchStub.callCount).to.equal(1);
    now++;
    await service.lookup('alice@example.org');
    expect(fetchStub.callCount).to.equal(2);
  });

  it('caches a missing avatar for one hour', async () => {
    fetchStub.callsFake(async () => new Response(null, {status: 404}));
    expect(await service.lookup('alice@example.org')).to.be.null();
    now += HOUR - 1;
    expect(await service.lookup('alice@example.org')).to.be.null();
    expect(fetchStub.callCount).to.equal(1);
    now++;
    await service.lookup('alice@example.org');
    expect(fetchStub.callCount).to.equal(2);
  });

  it('recovers from network errors after a short retry delay', async () => {
    fetchStub.rejects(new Error('connection refused'));
    await expect(service.lookup('alice@example.org')).to.be.rejectedWith(
      'Avatar lookup is temporarily unavailable',
    );
    now += 59999;
    await expect(service.lookup('alice@example.org')).to.be.rejectedWith(
      'Avatar lookup is temporarily unavailable',
    );
    expect(fetchStub.callCount).to.equal(1);
    now++;
    fetchStub.callsFake(async () => png());
    expect(await service.lookup('alice@example.org')).to.eql(image);
    expect(fetchStub.callCount).to.equal(2);
  });

  it('treats upstream errors as temporary failures rather than missing avatars', async () => {
    fetchStub.callsFake(async () => new Response('unavailable', {status: 503}));
    await expect(service.lookup('alice@example.org')).to.be.rejectedWith(
      'Avatar lookup is temporarily unavailable',
    );
    now += 60000;
    fetchStub.callsFake(async () => png());
    expect(await service.lookup('alice@example.org')).to.eql(image);
  });

  it('does not request images for malformed emails or account names', async () => {
    for (const value of [
      '',
      'bec',
      'a@@b',
      'a b@example.org',
      'a'.repeat(255),
    ]) {
      expect(await service.lookup(value)).to.be.null();
    }
    expect(fetchStub.callCount).to.equal(0);
  });

  it('rejects non-raster content and closes the unread body', async () => {
    const response = new Response('<svg/>', {
      headers: {'Content-Type': 'image/svg+xml'},
    });
    const cancel = sinon.spy(response.body!, 'cancel');
    fetchStub.resolves(response);
    await expect(service.lookup('alice@example.org')).to.be.rejectedWith(
      'Avatar lookup is temporarily unavailable',
    );
    expect(cancel.calledOnce).to.be.true();
  });

  it('rejects oversized images even without a content-length header', async () => {
    fetchStub.resolves(
      new Response(new Uint8Array(128 * 1024 + 1), {
        headers: {'Content-Type': 'image/png'},
      }),
    );
    await expect(service.lookup('alice@example.org')).to.be.rejectedWith(
      'Avatar lookup is temporarily unavailable',
    );
  });

  it('rejects an oversized declared content-length without reading the body', async () => {
    const response = new Response(bytes, {
      headers: {
        'Content-Type': 'image/png',
        'Content-Length': String(128 * 1024 + 1),
      },
    });
    const read = sinon.spy(response.body!, 'getReader');
    fetchStub.resolves(response);
    await expect(service.lookup('alice@example.org')).to.be.rejectedWith(
      'Avatar lookup is temporarily unavailable',
    );
    expect(read.called).to.be.false();
  });

  it('bounds cached images and fetches evicted authors again', async () => {
    for (let index = 0; index <= 512; index++)
      await service.lookup(`${index}@example.org`);
    await service.lookup('0@example.org');
    expect(fetchStub.callCount).to.equal(514);
  });

  it('queues a cold burst and shares one download for a queued author', async () => {
    const releases: Array<() => void> = [];
    fetchStub.callsFake(
      () =>
        new Promise<Response>(resolve => {
          releases.push(() => resolve(png()));
        }),
    );
    const pending = Array.from({length: 33}, (_, i) =>
      service.lookup(`${i}@example.org`),
    );
    const queued = pending[32];
    expect(service.lookup('32@example.org')).to.equal(queued);
    await Promise.resolve();
    expect(fetchStub.callCount).to.equal(32);
    let settled = false;
    const finished = queued.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).to.be.false();
    releases[0]();
    await pending[0];
    await Promise.resolve();
    expect(fetchStub.callCount).to.equal(33);
    releases.slice(1).forEach(release => release());
    const results = await Promise.all(pending);
    await finished;
    expect(results.every(result => result?.bytes.equals(bytes))).to.be.true();
  });

  it('bounds the queue and reports overflow as retryable without caching a miss', async () => {
    const releases: Array<() => void> = [];
    fetchStub.callsFake(
      () =>
        new Promise<Response>(resolve => {
          releases.push(() => resolve(png()));
        }),
    );
    const pending = Array.from({length: 160}, (_, i) =>
      service.lookup(`${i}@example.org`),
    );
    await Promise.resolve();
    expect(fetchStub.callCount).to.equal(32);
    await expect(service.lookup('overflow@example.org')).to.be.rejectedWith(
      'Avatar lookup is temporarily unavailable',
    );
    fetchStub.callsFake(async () => png());
    releases.forEach(release => release());
    await Promise.all(pending);
    expect(await service.lookup('overflow@example.org')).to.eql(image);
    expect(fetchStub.callCount).to.equal(161);
  });

  it('releases a failed download slot so the next queued author can load', async () => {
    const releases: Array<() => void> = [];
    let rejectFirst!: (error: Error) => void;
    fetchStub.onFirstCall().returns(
      new Promise<Response>((_resolve, reject) => {
        rejectFirst = reject;
      }),
    );
    fetchStub.callsFake(
      () =>
        new Promise<Response>(resolve => {
          releases.push(() => resolve(png()));
        }),
    );
    const pending = Array.from({length: 33}, (_, i) =>
      service.lookup(`${i}@example.org`),
    );
    const failed = expect(pending[0]).to.be.rejectedWith(
      'Avatar lookup is temporarily unavailable',
    );
    await Promise.resolve();
    rejectFirst(new Error('offline'));
    await failed;
    await Promise.resolve();
    expect(fetchStub.callCount).to.equal(33);
    releases.forEach(release => release());
    await Promise.all(pending.slice(1));
  });
});

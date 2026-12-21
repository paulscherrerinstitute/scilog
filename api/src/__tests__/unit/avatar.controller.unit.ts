import {AuthenticationComponent} from '@loopback/authentication';
import {
  JWTAuthenticationComponent,
  TokenServiceBindings,
} from '@loopback/authentication-jwt';
import {AuthorizationComponent} from '@loopback/authorization';
import {RestApplication} from '@loopback/rest';
import {securityId} from '@loopback/security';
import {
  Client,
  createRestAppClient,
  expect,
  givenHttpServerConfig,
  sinon,
} from '@loopback/testlab';
import {AvatarController} from '../../controllers/avatar.controller';
import {MySequence} from '../../sequence';
import {cookieToToken} from '../../express-handlers/cookie-to-token';
import {AvatarService} from '../../services/avatar.service';
import {JWTService} from '../../services/jwt-service';

describe('AvatarController (HTTP)', () => {
  let app: RestApplication;
  let client: Client;
  let token: string;
  let forbiddenToken: string;
  let fetchStub: sinon.SinonStub;

  before(async () => {
    app = new RestApplication({rest: givenHttpServerConfig()});
    app.component(AuthenticationComponent);
    app.component(JWTAuthenticationComponent);
    app.component(AuthorizationComponent);
    const tokens = new JWTService('avatar-test-secret', '600');
    app.bind(TokenServiceBindings.TOKEN_SERVICE).to(tokens);
    app.bind('middleware.sequence').to([cookieToToken]);
    app.sequence(MySequence);
    app.service(AvatarService);
    app.controller(AvatarController);
    token = await tokens.generateToken({
      [securityId]: 'viewer',
      id: 'viewer',
      roles: ['any-authenticated-user'],
    });
    forbiddenToken = await tokens.generateToken({
      [securityId]: 'other',
      id: 'other',
      roles: [],
    });
    await app.start();
    client = createRestAppClient(app);
  });

  after(async () => app.stop());

  beforeEach(() => {
    fetchStub = sinon
      .stub(globalThis, 'fetch')
      .callsFake(
        async () =>
          new Response('avatar', {headers: {'Content-Type': 'image/png'}}),
      );
  });

  afterEach(() => sinon.restore());

  it('rejects anonymous requests without contacting Gravatar', async () => {
    await client
      .get('/avatars')
      .query({email: 'anonymous@example.org'})
      .expect(401);
    expect(fetchStub.called).to.be.false();
  });

  it('rejects users without an allowed role', async () => {
    await client
      .get('/avatars')
      .set('Authorization', `Bearer ${forbiddenToken}`)
      .query({email: 'forbidden@example.org'})
      .expect(403);
    expect(fetchStub.called).to.be.false();
  });

  it('serves binary image bytes with private caching and shares the backend cache', async () => {
    for (let index = 0; index < 2; index++) {
      const result = await client
        .get('/avatars')
        .set('Authorization', `Bearer ${token}`)
        .query({email: 'http@example.org'})
        .expect(200)
        .expect('Cache-Control', 'private, max-age=300')
        .expect('Content-Type', 'image/png')
        .expect('X-Content-Type-Options', 'nosniff');
      expect(result.body).to.eql(Buffer.from('avatar'));
      expect(result.headers.vary).to.containEql('Authorization');
      expect(result.headers.vary).to.containEql('Cookie');
      expect(result.headers.etag).to.match(/^"[a-f0-9]{64}"$/);
    }
    expect(fetchStub.callCount).to.equal(1);
  });

  it('returns 304 without a body for a matching ETag, including weak and list validators', async () => {
    const result = await client
      .get('/avatars')
      .set('Authorization', `Bearer ${token}`)
      .query({email: 'conditional@example.org'})
      .expect(200);
    const etag = result.headers.etag;
    for (const validator of [
      etag,
      `W/${etag}`,
      `"different", W/${etag}`,
      '*',
    ]) {
      const unchanged = await client
        .get('/avatars')
        .set('Authorization', `Bearer ${token}`)
        .query({email: 'conditional@example.org'})
        .set('If-None-Match', validator)
        .expect(304)
        .expect('ETag', etag)
        .expect('Cache-Control', 'private, max-age=300');
      expect(unchanged.text ?? '').to.equal('');
    }
    expect(fetchStub.callCount).to.equal(1);
  });

  it('sends the image again for an outdated ETag', async () => {
    const result = await client
      .get('/avatars')
      .set('Authorization', `Bearer ${token}`)
      .query({email: 'stale@example.org'})
      .set('If-None-Match', '"outdated"')
      .expect(200);
    expect(result.body).to.eql(Buffer.from('avatar'));
  });

  it('requires authentication and authorization even for conditional requests', async () => {
    const result = await client
      .get('/avatars')
      .set('Authorization', `Bearer ${token}`)
      .query({email: 'secured@example.org'})
      .expect(200);
    await client
      .get('/avatars')
      .query({email: 'secured@example.org'})
      .set('If-None-Match', result.headers.etag)
      .expect(401);
    await client
      .get('/avatars')
      .set('Authorization', `Bearer ${forbiddenToken}`)
      .query({email: 'secured@example.org'})
      .set('If-None-Match', result.headers.etag)
      .expect(403);
    expect(fetchStub.callCount).to.equal(1);
  });

  it('validates the email query before making upstream requests', async () => {
    for (const query of [{}, {email: 'a'.repeat(255)}]) {
      await client
        .get('/avatars')
        .set('Authorization', `Bearer ${token}`)
        .query(query)
        .expect(400);
    }
    expect(fetchStub.called).to.be.false();
  });

  it('returns an uncacheable retryable response when Gravatar is unavailable', async () => {
    fetchStub.rejects(new Error('upstream unavailable'));
    await client
      .get('/avatars')
      .set('Authorization', `Bearer ${token}`)
      .query({email: 'offline@example.org'})
      .expect(503)
      .expect('Cache-Control', 'no-store')
      .expect('Retry-After', '60');
  });
  it('rejects cookie-only requests even when an avatar is cached', async () => {
    const result = await client
      .get('/avatars')
      .set('Authorization', `Bearer ${token}`)
      .query({email: 'cookie@example.org'})
      .expect(200);
    for (const cookieToken of [token, forbiddenToken]) {
      await client
        .get('/avatars')
        .set('Cookie', `id_token=${cookieToken}`)
        .query({email: 'cookie@example.org'})
        .expect(401);
      await client
        .get('/avatars')
        .set('Cookie', `id_token=${cookieToken}`)
        .set('If-None-Match', result.headers.etag)
        .query({email: 'cookie@example.org'})
        .expect(401);
    }
    const unchanged = await client
      .get('/avatars')
      .set('Authorization', `Bearer ${token}`)
      .set('Cookie', `id_token=${forbiddenToken}`)
      .set('If-None-Match', result.headers.etag)
      .query({email: 'cookie@example.org'})
      .expect(304);
    expect(unchanged.headers.vary).to.containEql('Authorization');
    expect(unchanged.headers.vary).to.containEql('Cookie');
    expect(fetchStub.callCount).to.equal(1);
  });

  it('keeps genuine missing images private and cacheable', async () => {
    fetchStub.resolves(new Response(null, {status: 404}));
    const result = await client
      .get('/avatars')
      .set('Authorization', `Bearer ${token}`)
      .query({email: 'missing@example.org'})
      .expect(204)
      .expect('Cache-Control', 'private, max-age=60');
    expect(result.headers.vary).to.containEql('Authorization');
    expect(result.headers.vary).to.containEql('Cookie');
  });
});

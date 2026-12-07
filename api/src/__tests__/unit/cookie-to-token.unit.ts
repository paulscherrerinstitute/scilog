import {
  Client,
  createClientForHandler,
  createRestAppClient,
  expect,
} from '@loopback/testlab';
import {RestApplication} from '@loopback/rest';
import {AuthenticationComponent} from '@loopback/authentication';
import {
  JWTAuthenticationComponent,
  TokenServiceBindings,
} from '@loopback/authentication-jwt';
import {securityId} from '@loopback/security';
import session from 'express-session';
import {OIDCController} from '../../controllers/oidc.controller';
import {JWTService} from '../../services/jwt-service';
import {MySequence} from '../../sequence';
import express from 'express';
import {cookieToToken} from '../../express-handlers/cookie-to-token';

/** Exercise cookie/header handling through real HTTP requests and responses. */
describe('OAuth logout cookie handoff', () => {
  const server = express();
  server.use(cookieToToken);
  server.get('/api/v1/private', (request, response) => {
    response.send(request.headers.authorization ?? 'missing');
  });
  server.get('/api/v1/auth/oidc/logout', (request, response) => {
    if (request.headers.authorization === 'Bearer valid-token')
      response.redirect('/logged-out');
    else response.sendStatus(401);
  });
  const client = createClientForHandler(server);
  const expiredCookie =
    'id_token=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT';

  it('preserves a new bearer token when an old handoff cookie remains', async () => {
    const response = await client
      .get('/api/v1/private')
      .set('Authorization', 'Bearer fresh-token')
      .set('Cookie', 'id_token=old-token')
      .expect(200);
    expect(response.text).to.equal('Bearer fresh-token');
  });

  it('does not authenticate ordinary API requests using the handoff cookie', async () => {
    const response = await client
      .get('/api/v1/private')
      .set('Cookie', 'id_token=valid-token')
      .expect(200);
    expect(response.text).to.equal('missing');
    expect(response.headers['set-cookie']).to.be.undefined();
  });

  it('authenticates a logout navigation and expires the handoff cookie', async () => {
    const response = await client
      .get('/api/v1/auth/oidc/logout')
      .set('Cookie', 'other=value; id_token=valid-token')
      .expect(302);
    expect(response.headers['set-cookie']).to.eql([expiredCookie]);
  });

  it('expires the cookie even when logout authentication rejects it', async () => {
    const response = await client
      .get('/api/v1/auth/oidc/logout')
      .set('Cookie', 'id_token=expired-token')
      .expect(401);
    expect(response.headers['set-cookie']).to.eql([expiredCookie]);
  });

  it('prefers explicit credentials on logout over a stale cookie', async () => {
    const response = await client
      .get('/api/v1/auth/oidc/logout')
      .set('Authorization', 'Bearer valid-token')
      .set('Cookie', 'id_token=old-token')
      .expect(302);
    expect(response.headers['set-cookie']).to.eql([expiredCookie]);
  });
});

describe('OIDC logout authentication and cookie cleanup', () => {
  let app: RestApplication;
  let client: Client;
  let token: string;
  let expired: string;

  before(async () => {
    app = new RestApplication({rest: {port: 0, host: '127.0.0.1'}});
    app.component(AuthenticationComponent);
    app.component(JWTAuthenticationComponent);
    const jwt = new JWTService('logout-test-secret', '3600');
    const profile = {[securityId]: 'test-user', roles: ['reader']};
    token = await jwt.generateToken(profile);
    expired = await new JWTService('logout-test-secret', '-1').generateToken(
      profile,
    );
    app.bind(TokenServiceBindings.TOKEN_SERVICE).to(jwt);
    app.bind('oidcOptions').to({
      endSessionEndpoint: 'https://identity.example/logout',
      postLogoutRedirectUri: 'https://web.example/login',
      clientID: 'test-client',
    });
    app.bind('middleware.sequence').to([
      cookieToToken,
      session({
        secret: 'logout-test-session-secret',
        resave: false,
        saveUninitialized: false,
      }),
    ]);
    app.sequence(MySequence);
    app.controller(OIDCController);
    await app.start();
    client = createRestAppClient(app);
  });

  after(async () => app?.stop());

  it('clears the handoff before an expired JWT is rejected', async () => {
    const response = await client
      .get('/auth/oidc/logout')
      .set('Cookie', `id_token=${expired}`)
      .expect(401);
    expect(response.headers['set-cookie']).to.eql([
      'id_token=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    ]);
  });

  it('uses a fresh bearer instead of an expired handoff and clears both logout cookies', async () => {
    const response = await client
      .get('/auth/oidc/logout')
      .set('Authorization', `Bearer ${token}`)
      .set('Cookie', `id_token=${expired}`)
      .expect(302);
    expect(response.headers['set-cookie']).to.eql([
      'id_token=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
      'connect.sid=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    ]);
  });

  it('preserves valid cookie authentication for logout navigation', async () => {
    await client
      .get('/auth/oidc/logout')
      .set('Cookie', `id_token=${token}`)
      .expect(302);
  });
});

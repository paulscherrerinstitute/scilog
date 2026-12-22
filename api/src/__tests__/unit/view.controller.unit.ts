import {TokenServiceBindings} from '@loopback/authentication-jwt';
import {securityId} from '@loopback/security';
import {
  Client,
  createRestAppClient,
  givenHttpServerConfig,
} from '@loopback/testlab';
import {SciLogDbApplication} from '../../application';
import {cookieToToken} from '../../express-handlers/cookie-to-token';

describe('ViewController (HTTP)', () => {
  let app: SciLogDbApplication;
  let client: Client;
  const view = {name: 'Test view', configuration: {}};

  before(async () => {
    app = new SciLogDbApplication({
      rest: givenHttpServerConfig(),
      sessionSecret: 'view-test-secret',
      databaseSeeding: false,
    });
    app
      .bind('datasources.config.mongo')
      .to({name: 'mongo', connector: 'memory'});
    // The in-memory datasource has no MongoDB URL for session storage.
    app.bind('middleware.sequence').to([cookieToToken]);
    await app.boot();
    await app.start();
    client = createRestAppClient(app);
  });

  after(async () => app.stop());

  async function bearer(roles: string[]) {
    const tokens = await app.get(TokenServiceBindings.TOKEN_SERVICE);
    const token = await tokens.generateToken({
      [securityId]: 'viewer',
      id: 'viewer',
      roles,
    });
    return `Bearer ${token}`;
  }

  it('requires authentication for every view operation', async () => {
    await client.get('/views').expect(401);
    await client.get('/views/count').expect(401);
    await client.get('/views/1').expect(401);
    await client.post('/views').send(view).expect(401);
    await client.patch('/views').send(view).expect(401);
    await client.patch('/views/1').send(view).expect(401);
    await client.delete('/views/1').expect(401);
  });

  it('rejects a token without the required role', async () => {
    await client
      .get('/views')
      .set('Authorization', await bearer([]))
      .expect(403);
  });

  it('allows an ordinary authenticated user to manage views', async () => {
    const auth = {Authorization: await bearer(['any-authenticated-user'])};
    const {body} = await client.post('/views').set(auth).send(view).expect(200);
    const path = `/views/${body.id}`;
    await client.get('/views').set(auth).expect(200);
    await client.get('/views/count').set(auth).expect(200);
    await client.get(path).set(auth).expect(200);
    await client.patch('/views').set(auth).send(view).expect(200);
    await client.patch(path).set(auth).send(view).expect(204);
    await client.delete(path).set(auth).expect(204);
  });
});

import {Client, expect} from '@loopback/testlab';
import {Suite} from 'mocha';
import {ObjectId} from 'mongodb';
import {SciLogDbApplication} from '../..';
import {testdb} from '../testdb.datasource';
import {
  clearDatabase,
  createAdminToken,
  createUserToken,
  setupApplication,
} from './test-helper';

describe('Stored entry HTML', function (this: Suite) {
  this.timeout(10000);
  let app: SciLogDbApplication;
  let client: Client;
  let token: string;
  let admin: string;

  before(async () => {
    ({app, client} = await setupApplication());
    admin = await createAdminToken(app, client);
    token = await createUserToken(app, client, ['entryHtml']);
  });

  after(async () => {
    await clearDatabase(app);
    await app.stop();
  });

  it('round-trips media and SDK text without accepting a client search index', async () => {
    const auth = 'Bearer ' + token;
    const textcontent =
      '<p>1&lt;x&lt;10 cm</p>' +
      '<figure class="media"><oembed url="https://www.youtube.com/watch?v=55555555555"></oembed></figure>';
    const {body} = await client
      .post('/paragraphs')
      .set('Authorization', auth)
      .send({ownerGroup: 'entryHtml', textcontent})
      .expect(200);
    const url = '/paragraphs/' + body.id;
    await client
      .patch(url)
      .set('Authorization', auth)
      .send({description: 'changed', htmlTextcontent: 'phantom'})
      .expect(204);
    await client
      .patch(url)
      .set('Authorization', auth)
      .send({textcontent: '<p>Range: 1<x<10 cm</p>'})
      .expect(422);
    const read = await client.get(url).set('Authorization', auth).expect(200);
    expect(read.body.textcontent).to.equal(textcontent);
    const stored = await testdb
      .connector!.db.collection('Basesnippet')
      .findOne({_id: new ObjectId(body.id)});
    expect(stored).to.containEql({
      description: 'changed',
      textcontent,
      htmlTextcontent: '1<x<10 cm',
    });
  });

  for (const route of ['paragraphs', 'basesnippets']) {
    it(`sanitizes /${route} writes, including admin edits, before persistence`, async () => {
      const url = '/' + route;
      const created = await client
        .post(url)
        .set('Authorization', 'Bearer ' + token)
        .send({
          ownerGroup: 'entryHtml',
          textcontent: '<p onclick="bad()">visible</p><script>hidden</script>',
        })
        .expect(200);
      expect(created.body.textcontent).to.equal('<p>visible</p>');
      const id = created.body.id;
      const stored = () =>
        testdb
          .connector!.db.collection('Basesnippet')
          .findOne({_id: new ObjectId(id)});
      expect(await stored()).to.containEql({
        textcontent: '<p>visible</p>',
        htmlTextcontent: 'visible',
      });
      await client
        .patch(url + '/' + id)
        .set('Authorization', 'Bearer ' + token)
        .send({
          textcontent:
            '<p class="overlay" style="text-align:center;position:fixed;">changed</p><style>hidden</style>',
        })
        .expect(204);
      expect(await stored()).to.containEql({
        textcontent: '<p style="text-align:center;">changed</p>',
        htmlTextcontent: 'changed',
      });
      await client
        .patch(url + '/' + id)
        .set('Authorization', 'Bearer ' + admin)
        .send({textcontent: '<img title="photo" onerror="bad()">'})
        .expect(204);
      expect(await stored()).to.containEql({
        textcontent: '<img title="photo">',
        htmlTextcontent: '',
      });
    });
  }
});

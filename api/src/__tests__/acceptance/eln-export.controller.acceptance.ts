import {Client, expect} from '@loopback/testlab';
import {Suite} from 'mocha';
import {SciLogDbApplication} from '../..';
import {clearDatabase, createUserToken, setupApplication} from './test-helper';
import {DatabaseHelper} from '../database.helpers';
import {listZipEntries} from '../zip.helpers';
import {ROCrate} from 'ro-crate';
import {ElnExportController} from '../../controllers';
import {ELN_ARCHIVE_ROOT} from '../../services';
import {FileRepository, ParagraphRepository} from '../../repositories';
import {LinkType} from '../../models';

describe('ElnExportController', function (this: Suite) {
  this.timeout(5000);
  let app: SciLogDbApplication;
  let client: Client;
  let token: string;
  let databaseHelper: DatabaseHelper;

  const LOGBOOK_OWNER_GROUP = 'roCrateAcceptance';

  const user = {
    email: 'test@loopback.io',
    firstName: 'Example',
    lastName: 'User',
    roles: [LOGBOOK_OWNER_GROUP, 'any-authenticated-user'],
  };

  before('setupApplication', async () => {
    ({app, client} = await setupApplication());
    await clearDatabase(app);
    databaseHelper = new DatabaseHelper(app);
    token = await createUserToken(app, client, undefined, user);
  });

  after(async () => {
    await clearDatabase(app);
    if (app != null) await app.stop();
  });

  const logbookSnippet = {
    ownerGroup: LOGBOOK_OWNER_GROUP,
    isPrivate: true,
    tags: ['tag1'],
    description: 'test description',
    name: 'aSearchableName',
    location: 'aLocation',
  };

  it('gets rocrate metadata for existing logbook', async () => {
    const logbook = await databaseHelper.givenLogbook(logbookSnippet, {
      currentUser: user,
    });
    await client
      .get(`/logbooks/export/${logbook.id}/eln/metadata`)
      .set('Authorization', 'Bearer ' + token)
      .set('Content-Type', 'application/json')
      .expect(200)
      .then(result => {
        // sanity checks that it's a valid ro-crate
        const crate = new ROCrate(result.body);
        expect(crate.root.name).to.equal(logbookSnippet.name);

        // check properties of logbook entity
        const logbookEntity = crate.getEntity(`./${logbook.id}/`);
        expect(crate.hasType(logbookEntity, 'Book')).to.be.true();
        expect(logbookEntity.description).to.equal(logbookSnippet.description);

        // check author is linked
        const authorEntity = crate.getEntity(logbookEntity.author['@id']);
        expect(crate.hasType(authorEntity, 'Person')).to.be.true();
        expect(authorEntity.email).to.equal(user.email);
      })
      .catch(error => {
        throw error;
      });
  });

  it('downloads rocrate archive for existing logbook', async () => {
    const logbook = await databaseHelper.givenLogbook(logbookSnippet, {
      currentUser: user,
    });
    await client
      .get(`/logbooks/export/${logbook.id}/eln`)
      .set('Authorization', 'Bearer ' + token)
      .responseType('blob')
      .expect(200)
      .expect('Content-Type', ElnExportController.ELN_MEDIA_TYPE)
      .expect(
        'Content-Disposition',
        `attachment; filename="${ELN_ARCHIVE_ROOT}-${logbook.id}.eln"`,
      )
      .then(async response => {
        const files = await listZipEntries(response.body);
        expect(files).to.containEql(
          `${ELN_ARCHIVE_ROOT}/ro-crate-metadata.json`,
        );
        expect(files).to.containEql(
          `${ELN_ARCHIVE_ROOT}/ro-crate-preview.html`,
        );
      })
      .catch(error => {
        throw error;
      });
  });

  it('throws 404 for non-existing logbook', async () => {
    await client
      .get('/logbooks/export/nosuchlogbook/eln/metadata')
      .set('Authorization', 'Bearer ' + token)
      .set('Content-Type', 'application/json')
      .expect(404);
  });

  it('throws 404 for non-existing logbook (download)', async () => {
    await client
      .get('/logbooks/export/nosuchlogbook/eln')
      .set('Authorization', 'Bearer ' + token)
      .set('Content-Type', 'application/json')
      .expect(404);
  });

  // A paragraph the user can read that references a file the user cannot must
  // yield 403, not 404. The file's readACL simply leaves the user out -- the
  // state scilog issue #847 produces by not propagating a logbook's accessGroup
  // changes to its files.
  it('throws 403 when the user cannot access an attached file', async () => {
    const logbook = await databaseHelper.givenLogbook(logbookSnippet, {
      currentUser: user,
    });

    const fileRepository = await app.getRepository(FileRepository);
    const paragraphRepository = await app.getRepository(ParagraphRepository);

    // a file whose readACL excludes the user: it exists, but the access hook
    // hides it from this user
    const inaccessibleFile = await fileRepository.create(
      {snippetType: 'image', readACL: ['someOtherGroup']},
      {currentUser: user},
    );

    // a paragraph the user can read (it inherits the logbook's readACL),
    // referencing the file the user cannot
    await paragraphRepository.create(
      {
        parentId: logbook.id,
        linkType: LinkType.PARAGRAPH,
        textcontent: 'Paragraph referencing a restricted file',
        files: [{fileId: inaccessibleFile.id}],
      },
      {currentUser: user},
    );

    await client
      .get(`/logbooks/export/${logbook.id}/eln/metadata`)
      .set('Authorization', 'Bearer ' + token)
      .set('Content-Type', 'application/json')
      .expect(403)
      .then(result => {
        expect(result.body.error.message).to.match(
          /do not have access to a file/,
        );
      });
  });
  it('exports a file with a stale readACL through the paragraph accessHash', async () => {
    const logbook = await databaseHelper.givenLogbook(logbookSnippet, {
      currentUser: user,
    });
    const fileRepository = await app.getRepository(FileRepository);
    const paragraphRepository = await app.getRepository(ParagraphRepository);
    const staleFile = await fileRepository.create(
      {
        snippetType: 'image',
        readACL: ['someOtherGroup'],
        accessHash: 'a'.repeat(128),
        _fileId: '5f1f1f1f1f1f1f1f1f1f1f1f',
        fileExtension: 'png',
      },
      {currentUser: user},
    );
    await paragraphRepository.create(
      {
        parentId: logbook.id,
        linkType: LinkType.PARAGRAPH,
        textcontent: 'Paragraph referencing a stale file',
        files: [{fileId: staleFile.id, accessHash: 'a'.repeat(128)}],
      },
      {currentUser: user},
    );

    const res = await client
      .get(`/logbooks/export/${logbook.id}/eln/metadata`)
      .set('Authorization', 'Bearer ' + token)
      .set('Content-Type', 'application/json')
      .expect(200);
    expect(JSON.stringify(res.body)).to.containEql('5f1f1f1f1f1f1f1f1f1f1f1f');
  });

  it('does not open a file whose accessHash does not match the entry', async () => {
    const logbook = await databaseHelper.givenLogbook(logbookSnippet, {
      currentUser: user,
    });
    const fileRepository = await app.getRepository(FileRepository);
    const paragraphRepository = await app.getRepository(ParagraphRepository);
    const otherFile = await fileRepository.create(
      {
        snippetType: 'image',
        readACL: ['someOtherGroup'],
        accessHash: 'b'.repeat(128),
      },
      {currentUser: user},
    );
    await paragraphRepository.create(
      {
        parentId: logbook.id,
        linkType: LinkType.PARAGRAPH,
        textcontent: 'Paragraph with a wrong hash',
        files: [{fileId: otherFile.id, accessHash: 'c'.repeat(128)}],
      },
      {currentUser: user},
    );

    await client
      .get(`/logbooks/export/${logbook.id}/eln/metadata`)
      .set('Authorization', 'Bearer ' + token)
      .set('Content-Type', 'application/json')
      .expect(403);
  });
  it("does not open a file through another file's accessHash", async () => {
    const logbook = await databaseHelper.givenLogbook(logbookSnippet, {
      currentUser: user,
    });
    const fileRepository = await app.getRepository(FileRepository);
    const paragraphRepository = await app.getRepository(ParagraphRepository);
    const restrictedFile = await fileRepository.create(
      {snippetType: 'image', readACL: ['someOtherGroup']},
      {currentUser: user},
    );
    await fileRepository.create(
      {
        snippetType: 'image',
        readACL: ['someOtherGroup'],
        accessHash: 'd'.repeat(128),
      },
      {currentUser: user},
    );
    await paragraphRepository.create(
      {
        parentId: logbook.id,
        linkType: LinkType.PARAGRAPH,
        textcontent: "Paragraph pairing one file's id with another's hash",
        files: [{fileId: restrictedFile.id, accessHash: 'd'.repeat(128)}],
      },
      {currentUser: user},
    );

    await client
      .get(`/logbooks/export/${logbook.id}/eln/metadata`)
      .set('Authorization', 'Bearer ' + token)
      .set('Content-Type', 'application/json')
      .expect(403);
  });
  it('leaves a soft-deleted file out of the export', async () => {
    const logbook = await databaseHelper.givenLogbook(logbookSnippet, {
      currentUser: user,
    });
    const fileRepository = await app.getRepository(FileRepository);
    const paragraphRepository = await app.getRepository(ParagraphRepository);
    const deletedFile = await fileRepository.create(
      {
        snippetType: 'image',
        readACL: ['someOtherGroup'],
        accessHash: 'e'.repeat(128),
        _fileId: '6e6e6e6e6e6e6e6e6e6e6e6e',
        fileExtension: 'png',
        deleted: true,
      },
      {currentUser: user},
    );
    await paragraphRepository.create(
      {
        parentId: logbook.id,
        linkType: LinkType.PARAGRAPH,
        textcontent: 'Paragraph referencing a deleted file',
        files: [{fileId: deletedFile.id, accessHash: 'e'.repeat(128)}],
      },
      {currentUser: user},
    );

    const res = await client
      .get(`/logbooks/export/${logbook.id}/eln/metadata`)
      .set('Authorization', 'Bearer ' + token)
      .set('Content-Type', 'application/json')
      .expect(200);
    expect(JSON.stringify(res.body)).not.to.containEql(
      '6e6e6e6e6e6e6e6e6e6e6e6e',
    );
  });
});

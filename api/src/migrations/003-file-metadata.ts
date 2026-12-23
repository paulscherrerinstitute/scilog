/**
 * Older uploads lack the byte count and SHA-256 digest that SciLog
 * includes in file exports. Both values must describe the stored bytes.
 *
 * For each image snippet with a missing or null `contentSize` or
 * `contentSha256`, stream the GridFS file referenced by `_fileId` and
 * recompute both fields. Fail the migration if the file cannot be read
 * or if the snippet no longer references the same file at write time.
 */

import {createHash} from 'crypto';
import {Db, GridFSBucket} from 'mongodb';
import type {Migration} from './migration';
import {planUpdates} from './apply-updates';

export default class FileMetadataMigration implements Migration {
  readonly breaking = false;

  wouldChange(db: Db): Promise<boolean> {
    return this.plan(db).wouldChange();
  }

  migrate(db: Db): Promise<number> {
    return this.plan(db).apply();
  }

  private plan(db: Db) {
    const snippets = db.collection('Basesnippet');
    const bucket = new GridFSBucket(db);
    const missing = {$or: [{contentSize: null}, {contentSha256: null}]};
    const cursor = snippets.find(
      {snippetType: 'image', ...missing},
      {projection: {_fileId: 1}},
    );
    return planUpdates(cursor, snippets, async ({_id, _fileId}) => {
      if (!_fileId) throw new Error(`Image ${_id} has no GridFS file ID`);
      const hash = createHash('sha256');
      let contentSize = 0;
      for await (const chunk of bucket.openDownloadStream(_fileId)) {
        hash.update(chunk);
        contentSize += chunk.length;
      }
      return {
        filter: {_id, _fileId, ...missing},
        update: {$set: {contentSize, contentSha256: hash.digest('hex')}},
      };
    });
  }
}

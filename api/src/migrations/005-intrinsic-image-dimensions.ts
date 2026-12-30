/**
 * Older entries lack intrinsic image dimensions, so the browser cannot
 * reserve space while images load. SDK entries can have a display width
 * on the figure without any style metadata on the file reference.
 *
 * Match image titles to file hashes independently of migration 002. Read
 * the first GridFS chunk and fill missing dimensions in the entry HTML.
 * Preserve display sizes, complete dimension pairs and attachment metadata.
 * Leave explicit height hints and unfamiliar widths untouched. Turning
 * a height attribute into inline CSS overrides the viewer's automatic
 * height and can distort the image. Skip unresolved or unsupported files.
 */

import {JSDOM} from 'jsdom';
import {Db, ObjectId} from 'mongodb';
import type {Filecontainer} from '../models';
import {readImageDimensions} from '../utils/image-dimensions';
import type {Migration} from './migration';
import {planUpdates} from './apply-updates';
import {imageFigure} from './image-figure';

type Entry = {textcontent: string; files: Filecontainer[]};

export default class IntrinsicImageDimensionsMigration implements Migration {
  readonly breaking = false;

  wouldChange(db: Db): Promise<boolean> {
    return this.plan(db).wouldChange();
  }

  migrate(db: Db): Promise<number> {
    return this.plan(db).apply();
  }

  private plan(db: Db) {
    const snippets = db.collection<Entry>('Basesnippet');
    const cursor = snippets.find(
      {
        textcontent: /<img\b/i,
        files: {$elemMatch: {fileId: {$ne: null}, fileHash: {$ne: null}}},
      },
      {projection: {textcontent: 1, files: 1}},
    );
    const parser = new new JSDOM('').window.DOMParser();
    return planUpdates(cursor, snippets, async ({_id, textcontent, files}) => {
      // Start the body explicitly so the parser preserves leading whitespace.
      const body = parser.parseFromString(
        '<body><remove></remove>' + textcontent,
        'text/html',
      ).body;
      body.firstElementChild?.remove();
      const images = Array.from(body.getElementsByTagName('img'));
      let changed = false;
      for (const file of files) {
        if (!file?.fileHash || !file.fileId) continue;
        const missing = images.filter(
          img => img.title === file.fileHash && !img.hasAttribute('height'),
        );
        if (!missing.length) continue;
        const size = await intrinsicSize(db, file.fileId);
        if (!size) continue;
        for (const img of missing) {
          if (!preserveDisplayWidth(img)) continue;
          img.width = size.width;
          img.height = size.height;
          changed = true;
        }
      }
      if (!changed) return;
      return {
        filter: {_id, textcontent, files},
        update: {$set: {textcontent: body.innerHTML}},
      };
    });
  }
}

// Read the raw attribute because jsdom reports zero for widths with units.
function preserveDisplayWidth(img: HTMLImageElement): boolean {
  const width = img.getAttribute('width')?.trim();
  if (!width) return true;
  const match = /^(\d+(?:\.\d+)?)(px|%)?$/i.exec(width);
  if (!match || Number(match[1]) <= 0) return false;

  // CKEditor stores block widths on the figure and inline widths on the image.
  const target = imageFigure(img) ?? img;
  if (img.style.width || target.style.width) return true;
  target.style.width = match[1] + (match[2] ?? 'px');
  if (!target.style.width) return false;
  target.classList.add('image_resized');
  return true;
}

async function intrinsicSize(db: Db, fileId: string) {
  if (!ObjectId.isValid(fileId)) return;
  const file = await db
    .collection('Basesnippet')
    .findOne(
      {_id: new ObjectId(fileId), snippetType: 'image'},
      {projection: {_fileId: 1}},
    );
  if (!file?._fileId) return;
  const chunk = await db
    .collection('fs.chunks')
    // eslint-disable-next-line @typescript-eslint/naming-convention -- GridFS chunk key
    .findOne({files_id: file._fileId, n: 0}, {promoteBuffers: true});
  if (!chunk?.data) return;
  return readImageDimensions(chunk.data);
}

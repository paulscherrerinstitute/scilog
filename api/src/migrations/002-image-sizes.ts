/**
 * Older clients stored image widths in `files[].style`. CKEditor reads
 * sizes from the HTML, so those widths can be lost when editing an entry.
 *
 * Match images by title and file hash. Move custom widths to the enclosing
 * image figure or inline image, preserve existing CSS widths and remove
 * legacy sizing artifacts. Move `style` to `legacyStyle` only when every
 * image for that file can be converted. Leave unmatched files alone.
 */

import {Filecontainer} from '../models';
import {JSDOM} from 'jsdom';
import {Db, ObjectId} from 'mongodb';
import type {Migration} from './migration';
import {planUpdates} from './apply-updates';

type FileStyle = Filecontainer['style'];
type SnippetDoc = {
  _id: ObjectId;
  textcontent?: string | null;
  files?: Filecontainer[];
};

// A number followed by % or px, as the editor writes it, or a bare number
// (rule 2).
const IMAGE_WIDTH = /^\d+(\.\d+)?(%|px)?$/;
const BARE_NUMBER = /^\d+(\.\d+)?$/;
// Widths the SDK (82.25%) and the web app (85%) stored when there was no size.
const DEFAULT_WIDTHS = ['82.25%', '85%'];
/**
 * Moves image sizes from `files[].style` into the snippet HTML
 * (`textcontent`), in the form the editor (CKEditor) writes them.
 *
 * Selects every snippet with a `files[].style`, of any `snippetType`.
 * For each file with a `style`, the rules below apply to every `<img>`
 * whose `title` is the file's `fileHash`. "Stored width" is
 * `files[].style.width`.
 *
 * The editor writes the width of a block image on its
 * `<figure class="image">`, and the width of an inline image (outside a
 * figure) on the `<img>`. "Target" is that figure or `<img>`.
 *
 * 1. The target already has a width: it stays, and no width is added.
 * 2. Otherwise, stored width is `px`, `%` or a bare number: the target
 *    gets `style="width:…"` and `class="image_resized"`. A bare number
 *    gets `px`, because the web app showed it as a `width` attribute on
 *    the `<img>`, where a bare number means pixels.
 * 3. Otherwise, stored width is empty, `82.25%` (SDK default) or `85%`
 *    (web app default): no width is added. The image shows at its own
 *    size.
 * 4. With any of rules 1–3: if the `<img>` has a `width` attribute in
 *    `%`, remove `width`, `height` and the `aspect-ratio` style. The web
 *    app wrote them, so they are not the natural size of the image.
 * 5. With any of rules 1–3: if the target has no width, remove its
 *    `image_resized` class. The web app removed the figure width when it
 *    saved an entry, but kept this class. With the editor's content
 *    styles, this class without a width makes the image as wide as the
 *    text.
 *
 * Any other image matches no rule, e.g. a target without a width and
 * with the stored width `auto`.
 *
 * A file is migrated only if all of its images match a rule. Its `style`
 * then moves to `legacyStyle`. Otherwise the file and its images stay as
 * they are, and the file keeps `style`. A file without an `<img>`, e.g.
 * an attachment, matches nothing and keeps `style`. So a second run
 * changes nothing.
 */
export default class ImageSizesMigration implements Migration {
  readonly breaking = true;

  wouldChange(db: Db): Promise<boolean> {
    return this.plan(db).wouldChange();
  }

  migrate(db: Db): Promise<number> {
    return this.plan(db).apply();
  }

  private plan(db: Db) {
    const snippets = db.collection<SnippetDoc>('Basesnippet');
    const parser = new new JSDOM('').window.DOMParser();
    const cursor = snippets.find(
      {'files.style': {$exists: true}},
      {projection: {textcontent: 1, files: 1}},
    );
    return planUpdates(cursor, snippets, doc => {
      const update = moveImageSizesToHtml(doc, parser);
      if (!update) return;
      return {
        filter: {
          _id: doc._id,
          textcontent: doc.textcontent ?? null,
          files: doc.files,
        },
        update: {$set: update},
      };
    });
  }
}

/**
 * Applies the rules of `migrate` to one snippet. Returns the
 * fields to update, or undefined if no file is migrated. `textcontent` is
 * only returned if the HTML changed.
 */
function moveImageSizesToHtml(
  doc: SnippetDoc,
  parser: DOMParser,
): {files: Filecontainer[]; textcontent?: string} | undefined {
  // `<remove>` starts the body, as in the web app's `parseInertHtml`.
  const body = parser.parseFromString(
    '<body><remove></remove>' + (doc.textcontent ?? ''),
    'text/html',
  ).body;
  body.firstElementChild?.remove();
  // Not `querySelectorAll` or `closest`: with one parser for all snippets,
  // jsdom's selector engine keeps every parsed document in memory.
  const images = Array.from(body.getElementsByTagName('img'));

  let filesChanged = false;
  let htmlChanged = false;
  const files = (doc.files ?? []).map((file): Filecontainer => {
    const style = file?.style;
    if (!style) return file;
    const migrations = images
      .filter(img => img.getAttribute('title') === file.fileHash)
      .map(img => planImageMigration(img, style));
    // Keep the file if it has no image, or if any image matches no rule.
    if (migrations.length === 0 || migrations.includes(undefined)) return file;
    // All images match: only now change the HTML.
    for (const apply of migrations) htmlChanged = apply!() || htmlChanged;
    filesChanged = true;
    const {style: legacyStyle, ...rest} = file;
    return {...rest, legacyStyle};
  });

  if (!filesChanged) return undefined;
  return htmlChanged ? {files, textcontent: body.innerHTML} : {files};
}

/**
 * Finds the rule of `migrate` that matches one image. Returns
 * undefined if no rule matches. Otherwise returns a function that applies
 * the rule to the HTML and returns whether the HTML changed.
 */
function planImageMigration(
  img: HTMLImageElement,
  style: NonNullable<FileStyle>,
): (() => boolean) | undefined {
  const width = style.width ?? '';
  const target = imageFigure(img) ?? img;
  const hasWidth = target.style.width !== ''; // rule 1
  const isWidth = IMAGE_WIDTH.test(width); // rule 2
  const isDefault = width === '' || DEFAULT_WIDTHS.includes(width); // rule 3
  // No rule matches, e.g. no target width and the stored width `auto`.
  if (!hasWidth && !isWidth && !isDefault) return undefined;
  return () => {
    let changed = false;
    // Rule 2.
    if (!hasWidth && !isDefault) {
      setWidth(target, width);
      changed = true;
    }
    // Rule 4.
    if (img.getAttribute('width')?.endsWith('%')) {
      removeSizeAttributes(img);
      changed = true;
    }
    // Rule 5.
    if (
      target.style.width === '' &&
      target.classList.contains('image_resized')
    ) {
      target.classList.remove('image_resized');
      if (target.classList.length === 0) target.removeAttribute('class');
      changed = true;
    }
    return changed;
  };
}

// The closest `<figure class="image">` around the image, as the editor
// writes a block image.
function imageFigure(img: HTMLImageElement): HTMLElement | undefined {
  for (let el = img.parentElement; el; el = el.parentElement) {
    if (el.localName === 'figure' && el.classList.contains('image')) return el;
  }
  return undefined;
}

// Sets the width as the editor does: `style="width:…"` and `image_resized`.
// A bare number gets `px` (rule 2).
function setWidth(element: HTMLElement, width: string) {
  element.style.width = BARE_NUMBER.test(width) ? `${width}px` : width;
  element.classList.add('image_resized');
}

function removeSizeAttributes(img: HTMLImageElement) {
  img.removeAttribute('width');
  img.removeAttribute('height');
  img.style.removeProperty('aspect-ratio');
  // `cssText` holds only valid declarations. This also drops an
  // `aspect-ratio` like `85%/220`, which is not valid CSS.
  if (img.style.length > 0) {
    img.setAttribute('style', img.style.cssText);
  } else {
    img.removeAttribute('style');
  }
}

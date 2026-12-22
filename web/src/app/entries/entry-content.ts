import { Filecontainer } from '@model/basesnippets';
import { v4 as uuid } from 'uuid';
import { parseInertHtml } from './parse-inert-html';

/** The HTML of an entry and the files it refers to, with the field names of `Paragraphs`. */
export interface EntryContent {
  textcontent: string;
  files: Filecontainer[];
}

/**
 * Turns the editor's HTML into entry content. `knownFiles` are the files the
 * HTML may refer to.
 *
 * - Returns null only for `''`.
 * - A `data:` image gets a random `fileHash`. A draft may retain its immutable File across retries.
 * - An `http` image belongs to the known file whose `accessHash`, or `fileId`
 *   if it has no `accessHash`, is the last segment of the URL path. The title
 *   distinguishes references sharing the same URL. Throws if the URL is
 *   not valid or no known file matches.
 * - Store the fileHash in the image title and leave src empty. The renderer
 *   resolves it for the current server when displaying the entry. Remove
 *   the renderer's image-only link when the editor keeps it inline.
 * - A link adds the known file whose `fileHash` is the link's path without
 *   the leading `/`, as in `file:<fileHash>`. The scheme is not checked.
 * - When `webBaseUrl` is supplied, a download link under that application's
 *   base URL also matches a known file by its `fileId`. Its href is restored
 *   to `file:<fileHash>` so rendered URLs do not replace stored references.
 *   External links and references to files outside `knownFiles` are unchanged.
 * - `files` lists the images in document order, then the links. A file can
 *   appear more than once. Known files are the same objects as in
 *   `knownFiles`.
 */
export function entryContentFromEditorHtml(
  html: string,
  knownFiles: Filecontainer[] = [],
  webBaseUrl?: string,
  draftImages?: Map<string, File>,
): EntryContent | null {
  if (html == '') return null;

  const span = parseInertHtml(html);
  const downloadBaseUrl = webBaseUrl ? new URL('download/', webBaseUrl) : undefined;

  const imgCollection = span.getElementsByTagName('img');
  if (draftImages?.size) {
    const sources = new Set(Array.from(imgCollection, (image) => image.src));
    for (const key of draftImages.keys()) if (!sources.has(key)) draftImages.delete(key);
  }

  let snippetFiles: Filecontainer[] = [];

  for (let index = 0; index < imgCollection.length; index++) {
    let img = imgCollection[index];
    let container: Filecontainer;
    if (img.src.startsWith('data:')) {
      // new image
      const type = img.src.split(',')[0].split(':')[1].split(';')[0];
      let file = draftImages?.get(img.src);
      if (!file) {
        file = new File([dataURItoBlob(img.src)], 'subFigure', { type });
        draftImages?.set(img.src, file);
      }
      container = {
        file: file,
        fileHash: uuid(),
        fileExtension: type,
      };
    } else if (img.src.startsWith('http')) {
      // check for existing file
      const imageId = new URL(img.src).pathname.split('/').pop();
      const matches = (file: Filecontainer) => (file.accessHash ?? file.fileId) === imageId;
      container =
        knownFiles.find((file) => file.fileHash === img.title && matches(file)) ??
        knownFiles.find(matches);
      if (!container) throw new Error(`No known file for image ${img.src}`);
    }

    if (container != undefined) {
      snippetFiles.push(container);
      if (container.fileHash) {
        const link = img.parentElement;
        if (
          link instanceof HTMLAnchorElement &&
          link.childNodes.length === 1 &&
          link.href === img.src
        ) {
          link.replaceWith(img);
        }
        img.title = container.fileHash;
        img.setAttribute('src', '');
      }
    }
  }

  let links = span.querySelectorAll('a');
  links.forEach((link) => {
    let f = knownFiles.find((file) => {
      return file.fileHash == link.pathname.substring(1);
    });
    if (!f && downloadBaseUrl) {
      try {
        const url = new URL(link.getAttribute('href'), webBaseUrl);
        if (url.origin === downloadBaseUrl.origin) {
          f = knownFiles.find(
            (file) =>
              file.fileId &&
              file.fileHash &&
              url.pathname === downloadBaseUrl.pathname + file.fileId,
          );
        }
      } catch {
        // Invalid links are left untouched, just like other unrelated links.
      }
      if (f) {
        link.setAttribute('href', `file:${f.fileHash}`);
        link.classList.add('fileLink');
      }
    }
    if (typeof f != 'undefined') {
      snippetFiles.push(f);
    }
  });

  return { textcontent: span.innerHTML, files: snippetFiles };
}

function dataURItoBlob(dataURI: string) {
  // convert base64/URLEncoded data component to raw binary data held in a string
  var byteString;
  if (dataURI.split(',')[0].indexOf('base64') >= 0) byteString = atob(dataURI.split(',')[1]);
  else byteString = unescape(dataURI.split(',')[1]);

  // separate out the mime component
  var mimeString = dataURI.split(',')[0].split(':')[1].split(';')[0];

  // write the bytes of the string to a typed array
  var ia = new Uint8Array(byteString.length);
  for (var i = 0; i < byteString.length; i++) {
    ia[i] = byteString.charCodeAt(i);
  }

  return new Blob([ia], { type: mimeString });
}

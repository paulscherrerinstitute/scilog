import {HttpErrors} from '@loopback/rest';
import createDOMPurify from 'dompurify';
import {JSDOM} from 'jsdom';
import {createEntrySanitizer} from './entry-html-policy';

// Reuse one inert window. No scripts or external resource loading are enabled.
const {window} = new JSDOM('');
export const sanitizeEntryBody = createEntrySanitizer(createDOMPurify(window));

export function sanitizeEntryHtml(html: string) {
  const body = sanitizeEntryBody(html);
  return {textcontent: body.innerHTML, htmlTextcontent: body.textContent ?? ''};
}

/** Older SDKs sent comparisons like 1<x<10 as markup. Inspect the original
 * input before sanitization can discard a malformed tag and its text. */
function validateEntryHtml(html: unknown): asserts html is string {
  if (typeof html !== 'string')
    throw new HttpErrors.BadRequest('textcontent must be a string');
  if (!html.includes('<')) return;

  const doc = new window.DOMParser().parseFromString(html, 'text/html');
  for (const element of Array.from(doc.querySelectorAll('*'))) {
    if (
      element.localName.includes('<') ||
      element.getAttributeNames().some(name => name.includes('<'))
    ) {
      throw new HttpErrors.UnprocessableEntity(
        'Malformed HTML. Escape literal < as &lt; in entry text.',
      );
    }
  }
}

/** Process HTML writes only. Metadata-only patches must leave the search index intact. */
export function prepareEntryContent(data?: {
  textcontent?: string | null;
  htmlTextcontent?: string;
}) {
  if (!data) return;
  if (data.textcontent === undefined) {
    // The index belongs to the server. Omit it from metadata-only updates.
    delete data.htmlTextcontent;
    return;
  }
  if (data.textcontent === null) {
    data.htmlTextcontent = '';
    return;
  }
  validateEntryHtml(data.textcontent);
  Object.assign(data, sanitizeEntryHtml(data.textcontent));
}

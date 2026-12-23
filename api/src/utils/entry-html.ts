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

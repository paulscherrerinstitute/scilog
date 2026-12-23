import {filterClasses, filterStyles} from './entry-formatting';
import type {DOMPurify, UponSanitizeAttributeHookEvent} from 'dompurify';

// Start with DOMPurify defaults. Keep supported editor formatting and allow the
// semantic media element, with its URL checked by the attribute rules below.
const config = {
  RETURN_DOM: true as const,
  FORBID_TAGS: ['style', 'form', 'input', 'button', 'select', 'textarea'],
  ADD_TAGS: ['oembed'],
  ADD_ATTR: isMediaUrl,
};

// Keep attachment and media references editable until the renderer resolves them.
const cleanups = {
  uponSanitizeAttribute: [
    filterClasses,
    filterStyles,
    keepAttachmentId,
    validateMediaUrl,
  ],
  afterSanitize: [removeInvalidMedia],
};

export function createEntrySanitizer(purify: DOMPurify) {
  for (const rule of cleanups.uponSanitizeAttribute)
    purify.addHook('uponSanitizeAttribute', rule);

  return (html: string) => {
    const body = purify.sanitize(html, config);
    if (!body) throw new Error('Could not sanitize entry HTML');
    for (const rule of cleanups.afterSanitize) rule(body);
    return body;
  };
}

// Preserve opaque attachment IDs for resolution before display, never paths.
function keepAttachmentId(node: Element, attr: UponSanitizeAttributeHookEvent) {
  if (
    attr.attrName === 'href' &&
    /^file:[a-zA-Z0-9_-]+$/.test(attr.attrValue) &&
    (node.localName === 'a' ||
      (node.localName === 'div' && node.classList.contains('fileLink')))
  ) {
    attr.forceKeepAttr = true;
  }
}

function isMediaUrl(attr: string, tag: string) {
  return tag === 'oembed' && attr === 'url';
}

function validateMediaUrl(node: Element, attr: UponSanitizeAttributeHookEvent) {
  if (!isMediaUrl(attr.attrName, node.localName)) return;
  try {
    const url = new URL(attr.attrValue);
    attr.keepAttr =
      !url.username &&
      !url.password &&
      ['https:', 'http:'].includes(url.protocol);
  } catch {
    attr.keepAttr = false;
  }
}

// Preserve valid references for CKEditor to reopen.
function removeInvalidMedia(body: Element) {
  for (const embed of Array.from(body.getElementsByTagName('oembed'))) {
    if (!embed.getAttribute('url')) embed.remove();
  }
}

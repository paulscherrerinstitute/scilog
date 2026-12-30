import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {Paragraph} from '../models';
import {sanitizeEntryBody} from '../utils/entry-html';

const timestamp = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function fontFace(family: string) {
  const path = require.resolve(
    `@fontsource-variable/${family}/files/${family}-latin-wght-normal.woff2`,
  );
  return `@font-face {font-family: ${family}; font-weight: 100 900;
    src: url(data:font/woff2;base64,${readFileSync(path, 'base64')}) format('woff2')}`;
}

// Resolve resources relative to the installed API, including in the production image.
let stylesheet: string | undefined;
function printStyles() {
  return (stylesheet ??= [
    fontFace('figtree'),
    fontFace('spline-sans-mono'),
    readFileSync(join(__dirname, 'pdf.css'), 'utf8'),
  ].join('\n'));
}

// Print the destination instead of loading a preview. Attachment bundling has
// already consumed resolved file IDs, so remaining IDs must stay inert.
function renderPrintLinks(content: HTMLElement) {
  for (const embed of Array.from(content.getElementsByTagName('oembed'))) {
    const url = embed.getAttribute('url');
    if (!url) continue;
    const link = content.ownerDocument.createElement('a');
    link.setAttribute('href', url);
    link.textContent = url;
    embed.replaceWith(link);
  }
  for (const node of Array.from(content.querySelectorAll('[href]'))) {
    if (node.getAttribute('href')?.trim().startsWith('file:'))
      node.removeAttribute('href');
  }
}

type PrepareContent = (entry: Paragraph, content: HTMLElement) => void;

/** One independent document per chunk. Entry numbers refer to the whole export. */
export function logbookHtml(
  entries: Paragraph[],
  offset: number,
  title: string,
  prepare: PrepareContent,
  exportedAt = new Date(),
) {
  const {document} = new JSDOM(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body></body></html>',
  ).window;
  function element(tag: string, text?: string) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function entryBlock(
    entry: Paragraph,
    number: string,
    kind: 'article' | 'aside' | 'blockquote',
  ) {
    const node = element(kind);
    const author = entry.createdBy || 'Unknown';
    const at = author.indexOf('@');
    const name = element('strong', at > 0 ? author.slice(0, at) : author);
    if (at > 0) name.append(element('span', author.slice(at)));
    const header = element('header');
    const byline = element('div');
    byline.className = 'byline';
    byline.append(
      element('small', kind === 'blockquote' ? 'In reply to' : '#' + number),
      name,
      element('time', timestamp.format(entry.createdAt)),
    );
    header.append(byline);
    const content = element('section');
    const body = sanitizeEntryBody(entry.textcontent ?? '');
    while (body.firstChild) content.appendChild(body.firstChild);
    prepare(entry, content);
    renderPrintLinks(content);
    node.append(header, content);
    if (entry.tags?.length) {
      const tags = element('footer');
      for (const tag of entry.tags) tags.append(element('span', tag));
      node.append(tags);
    }
    return {node, content};
  }

  document.title = title;
  const date = exportedAt.toLocaleDateString('en-GB', {dateStyle: 'medium'});
  // Quote arbitrary logbook names as CSS strings, including the HTML style end tag.
  const label = Array.from(
    title,
    char => '\\' + char.codePointAt(0)!.toString(16) + ' ',
  ).join('');
  const margins = `@page {
    @top-right {content: "${label}"}
    @bottom-left {content: "Exported ${date}"}
  }`;
  document.head.append(element('style', printStyles() + margins));
  if (!entries.length)
    document.body.append(element('p', 'No entries in this export.'));
  entries.forEach((entry, index) => {
    const number = String(offset + index + 1);
    const {node: article, content} = entryBlock(entry, number, 'article');
    let childIndex = 0;
    for (const child of (entry.subsnippets ?? []) as Paragraph[]) {
      if (child.linkType === 'quote') {
        content.before(entryBlock(child, number, 'blockquote').node);
      } else {
        childIndex++;
        const nested = entryBlock(
          child,
          number + '.' + childIndex,
          'aside',
        ).node;
        if (child.linkType === 'comment') nested.className = 'comment';
        article.append(nested);
      }
    }
    document.body.append(article);
  });
  return '<!doctype html>' + document.documentElement.outerHTML;
}

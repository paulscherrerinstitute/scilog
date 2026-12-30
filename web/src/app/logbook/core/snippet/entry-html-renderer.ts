const renderers = [renderMediaLinks, prepareLinks];

/** Prepare sanitized entry content for the browser after attachment resolution. */
export function renderEntryHtml(body: Element) {
  for (const render of renderers) render(body);
  return body.innerHTML;
}

// Readers get links without loading third-party content or provider HTML.
function renderMediaLinks(body: Element) {
  for (const embed of Array.from(body.getElementsByTagName('oembed'))) {
    const url = embed.getAttribute('url');
    const destination = url && URL.canParse(url) ? new URL(url) : null;
    if (
      !destination ||
      destination.username ||
      destination.password ||
      !['http:', 'https:'].includes(destination.protocol)
    ) {
      embed.remove();
      continue;
    }
    const link = body.ownerDocument.createElement('a');
    link.setAttribute('href', url);
    link.textContent = url;
    embed.replaceWith(link);
  }
}

function prepareLinks(body: Element) {
  for (const node of Array.from(body.querySelectorAll('a[href]'))) {
    if (node.getAttribute('href')?.startsWith('#')) continue;
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
}

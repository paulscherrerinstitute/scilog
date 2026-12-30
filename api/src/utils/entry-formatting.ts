import type {UponSanitizeAttributeHookEvent} from 'dompurify';

// These are serialized content classes. Editor UI classes never belong to entries.
const classes = new Map<string, string[]>([
  [
    'figure',
    [
      'image',
      'image_resized',
      'image-style-side',
      'image-style-align-left',
      'image-style-align-center',
      'image-style-align-right',
      'image-style-block-align-left',
      'image-style-block-align-center',
      'image-style-block-align-right',
      'table',
      'table-style-align-left',
      'table-style-align-center',
      'table-style-align-right',
      'table-style-block-align-left',
      'table-style-block-align-right',
      'media',
    ],
  ],
  [
    'img',
    [
      'image_resized',
      'image-inline',
      'image-style-align-left',
      'image-style-align-right',
    ],
  ],
  ['span', ['text-tiny', 'text-small', 'text-big', 'text-huge', 'mention']],
  [
    'mark',
    [
      'marker-yellow',
      'marker-green',
      'marker-pink',
      'marker-blue',
      'pen-red',
      'pen-green',
    ],
  ],
  ['a', ['fileLink']],
  ['div', ['fileLink']],
  [
    'code',
    [
      'python',
      'matlab',
      'bash',
      'julia',
      'cpp',
      'css',
      'html',
      'js',
      'typescript',
      'c',
      'markup',
      'docker',
      'json',
      'yaml',
    ].map(language => 'language-' + language),
  ],
]);

export function filterClasses(
  node: Element,
  attr: UponSanitizeAttributeHookEvent,
) {
  if (attr.attrName !== 'class') return;
  const allowed = classes.get(node.localName);
  attr.attrValue = attr.attrValue
    .split(/\s+/)
    .filter(name => allowed?.includes(name))
    .join(' ');
  if (!attr.attrValue) attr.keepAttr = false;
}

// Accept only complete, simple values. No resource URLs, variables, escapes or priorities.
const dimension = /^(?:\d+(?:\.\d+)?|\.\d+)(?:px|%|em|rem|pt)$/i;
const color =
  /^(?:#[\da-f]{3,4}|#[\da-f]{6}|#[\da-f]{8}|[a-z]+|(?:rgba?|hsla?)\([\d.,% /+-]+\))$/i;
const borderStyle =
  /^(?:none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset)$/i;
const borderWidth = /^(?:0|thin|medium|thick|\d+(?:\.\d+)?(?:px|pt|em))$/i;
function border(value: string) {
  // Treat a functional color (including its spaces) as one component.
  const parts = value
    .replace(/(?:rgba?|hsla?)\([\d.,% /+-]+\)/gi, 'black')
    .split(/\s+/);
  return (
    parts.length <= 3 &&
    parts.every(
      part =>
        borderWidth.test(part) || borderStyle.test(part) || color.test(part),
    )
  );
}

const styleRules = new Map<
  string,
  [string[], RegExp | ((value: string) => boolean)]
>([
  [
    'text-align',
    [
      ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'td', 'th'],
      /^(?:left|right|center|justify)$/i,
    ],
  ],
  ['color', [['span', 'img'], color]],
  ['background-color', [['span', 'table', 'td', 'th'], color]],
  [
    'font-family',
    [
      ['span'],
      /^(?:Ubuntu,\s*Arial,\s*sans-serif|['"]?Ubuntu Mono['"]?,\s*['"]?Courier New['"]?,\s*Courier,\s*monospace)$/i,
    ],
  ],
  ['width', [['figure', 'img', 'table', 'td', 'th', 'col'], dimension]],
  ['height', [['figure', 'img', 'table', 'td', 'th'], dimension]],
  ['aspect-ratio', [['img'], /^\d+\s*\/\s*\d+$/]],
  ['float', [['figure'], /^(?:left|right)$/]],
  [
    'list-style-type',
    [
      ['ol', 'ul'],
      /^(?:disc|circle|square|decimal|decimal-leading-zero|(?:lower|upper)-(?:roman|latin|alpha))$/,
    ],
  ],
  ['border', [['table', 'td', 'th'], border]],
  ['border-color', [['table', 'td', 'th'], color]],
  ['border-style', [['table', 'td', 'th'], borderStyle]],
  ['border-width', [['table', 'td', 'th'], borderWidth]],
]);

export function filterStyles(
  node: Element,
  attr: UponSanitizeAttributeHookEvent,
) {
  if (attr.attrName !== 'style') return;
  // The allowed grammar has no quoted semicolons. Preserve accepted declarations
  // verbatim so browser and server CSS serialization cannot alter editor values.
  const declarations = attr.attrValue.split(';').filter(declaration => {
    const colon = declaration.indexOf(':');
    if (colon < 1) return false;
    const rule = styleRules.get(
      declaration.slice(0, colon).trim().toLowerCase(),
    );
    if (!rule?.[0].includes(node.localName)) return false;
    const value = declaration.slice(colon + 1).trim();
    const validate = rule[1];
    return typeof validate === 'function'
      ? validate(value)
      : validate.test(value);
  });
  if (!declarations.length) attr.keepAttr = false;
  else
    attr.attrValue =
      declarations.join(';').trim() + (attr.attrValue.endsWith(';') ? ';' : '');
}

import {expect} from '@loopback/testlab';
import * as fc from 'fast-check';
import {Suite} from 'mocha';
import {sanitizeEntryBody} from '../../utils/entry-html';

// fast-check reports the seed and shrunk counterexample on failure.
const seed = process.env.ENTRY_HTML_FUZZ_SEED;
if (
  seed !== undefined &&
  (!/^-?\d+$/.test(seed) || Number(seed) !== (Number(seed) | 0))
) {
  throw new Error('ENTRY_HTML_FUZZ_SEED must be a signed 32-bit integer');
}
const options = {
  numRuns: 200,
  seed: seed === undefined ? undefined : Number(seed),
};
const identifier = fc.stringMatching(/^[a-zA-Z0-9_-]{1,32}$/);
const text = fc
  .array(
    fc.oneof(
      fc.string(),
      fc.constantFrom('1<x<10', 'µm', '雪', '&lt;', '🧪', '>', '\n'),
    ),
    {
      minLength: 1,
      maxLength: 8,
    },
  )
  .map(parts => parts.join(''));

function escapeText(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

describe('Entry HTML properties', function (this: Suite) {
  this.timeout(15000);

  it('preserves escaped text, formatting and file IDs across repeated saves', () => {
    const block = fc.record({
      tag: fc.constantFrom('strong', 'em', 'code', 'span', 'sub', 'sup'),
      value: text,
      id: identifier,
    });
    fc.assert(
      fc.property(fc.array(block, {minLength: 1, maxLength: 5}), blocks => {
        const html = blocks
          .map(
            ({tag, value, id}) =>
              `<p><${tag}>${escapeText(value)}</${tag}><a class="fileLink" href="file:${id}">file</a></p>`,
          )
          .join('');
        const body = sanitizeEntryBody(html);
        expect(body.textContent).to.equal(
          blocks.map(b => b.value + 'file').join(''),
        );
        expect(
          Array.from(body.children, p => p.firstElementChild?.localName),
        ).to.eql(blocks.map(b => b.tag));
        expect(
          Array.from(body.getElementsByTagName('a'), a =>
            a.getAttribute('href'),
          ),
        ).to.eql(blocks.map(b => 'file:' + b.id));
        expect(sanitizeEntryBody(body.innerHTML).innerHTML).to.equal(
          body.innerHTML,
        );
      }),
      options,
    );
  });

  it('retains editor geometry and strips unrelated classes and CSS on every save', () => {
    fc.assert(
      fc.property(
        fc.integer({min: 1, max: 100}),
        identifier,
        fc.constantFrom('left', 'right'),
        (width, name, alignment) => {
          const cls =
            'image image_resized image-style-block-align-' + alignment;
          const body = sanitizeEntryBody(
            `<figure class="other-${name} ${cls}" style="background-image:url(${name});width:${width}%;position:fixed;"></figure>`,
          );
          expect(body.innerHTML).to.equal(
            `<figure class="${cls}" style="width:${width}%;"></figure>`,
          );
          expect(sanitizeEntryBody(body.innerHTML).innerHTML).to.equal(
            body.innerHTML,
          );
        },
      ),
      options,
    );
  });

  it('keeps attachment IDs only on supported elements and rejects paths', () => {
    fc.assert(
      fc.property(identifier, identifier, (id, name) => {
        const html =
          `<div class="fileLink" href="file:${id}">${name}</div>` +
          `<div href="file:${id}">${name}</div>` +
          `<a href="file:${id}/${name}">${name}</a>` +
          `<a class="fileLink" href="file:///${id}">${name}</a>`;
        const body = sanitizeEntryBody(html);
        expect(body.textContent).to.equal(name.repeat(4));
        expect(body.firstElementChild?.getAttribute('href')).to.equal(
          'file:' + id,
        );
        expect(body.querySelectorAll('[href]').length).to.equal(1);
      }),
      options,
    );
  });

  it('keeps valid media in order and drops invalid references and active markup', () => {
    const media = fc.record({
      prefix: fc.constantFrom(
        'https://',
        'http://',
        'file:///',
        'https://user@',
        'data:',
        'relative/',
      ),
      id: identifier,
    });
    fc.assert(
      fc.property(fc.array(media, {minLength: 1, maxLength: 6}), items => {
        const urls = items.map(({prefix, id}) => prefix + 'example.org/' + id);
        const html = urls
          .map(
            url =>
              `<figure onclick="unused()"><oembed url="${url}"></oembed><script>unused()</script></figure>`,
          )
          .join('');
        const body = sanitizeEntryBody(html);
        expect(body.querySelector('script, [onclick]')).to.be.null();
        expect(
          Array.from(body.getElementsByTagName('oembed'), e =>
            e.getAttribute('url'),
          ),
        ).to.eql(urls.filter(url => /^https?:\/\/example\.org\//.test(url)));
        expect(sanitizeEntryBody(body.innerHTML).innerHTML).to.equal(
          body.innerHTML,
        );
      }),
      options,
    );
  });
});

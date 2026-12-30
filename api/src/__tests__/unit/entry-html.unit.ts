import {expect} from '@loopback/testlab';
import {prepareEntryContent, sanitizeEntryHtml} from '../../utils/entry-html';

describe('Entry HTML', () => {
  it('preserves CKEditor alignment on text, cells, tables and images', () => {
    for (const value of ['left', 'center', 'right', 'justify']) {
      const text = `<p style="text-align:${value};">text</p>`;
      const html =
        text + '<table><tbody><tr><td>' + text + '</td></tr></tbody></table>';
      expect(sanitizeEntryHtml(html).textcontent).to.equal(html);
    }
    // A centered block image and a left-aligned table use the default class.
    for (const name of [
      'image',
      'image image-style-block-align-left',
      'image image-style-block-align-right',
      'table',
      'table table-style-align-center',
      'table table-style-block-align-right',
    ]) {
      const html = `<figure class="${name}"></figure>`;
      expect(sanitizeEntryHtml(html).textcontent).to.equal(html);
    }
  });

  it('keeps editor formatting, image geometry and attachment identifiers across saves', () => {
    const html =
      '<figure class="table table-style-block-align-right"><table><tbody><tr><td>' +
      '<p style="text-align:center;"><span style="color:hsl(0, 75%, 60%);">red</span></p>' +
      '<figure class="image image_resized image-style-block-align-left" style="width:35%;">' +
      '<img src="" title="photo-1" width="1000" height="600" style="aspect-ratio:1000/600;">' +
      '</figure></td></tr></tbody></table></figure>' +
      '<a class="fileLink" href="file:abc-123">data.csv</a>' +
      '<pre><code class="language-html">&lt;script&gt;</code></pre>';
    const saved = sanitizeEntryHtml(html);
    expect(saved.textcontent).to.equal(html);
    expect(saved.htmlTextcontent).to.equal('reddata.csv<script>');
    expect(sanitizeEntryHtml(saved.textcontent)).to.eql(saved);
  });

  it('removes active markup and unsafe links while preserving allowed styles', () => {
    const saved = sanitizeEntryHtml(
      '<style>body{display:none}</style><script>hidden</script>' +
        '<form><input><button>Submit</button></form><iframe src="https://example.org"></iframe>' +
        '<a href="javascript:alert(1)">a</a><a href="file:///tmp/local">b</a>' +
        '<img src="a.png" onerror="alert(1)" style="position:fixed;width:50%;background-image:url(x);">',
    );
    expect(saved.textcontent).to.equal(
      'Submit<a>a</a><a>b</a><img src="a.png" style="width:50%;">',
    );
    expect(saved.htmlTextcontent).to.equal('Submitab');
  });

  it('filters classes by element and keeps the supported declarations in mixed styles', () => {
    const saved = sanitizeEntryHtml(
      '<figure class="image sl-zoom image-style-block-align-right" style="position:fixed;width:32.5%;z-index:999">' +
        '<img class="fileLink image_resized" style="width:320px;aspect-ratio:800/600;"></figure>' +
        '<p class="image marker-yellow" style="text-align:center;width:100%;color:red;">text</p>' +
        '<span style="color:var(--color);background-color:url(x);font-family:unknown">more</span>' +
        '<pre><code class="language-python extra">pass</code></pre>',
    );
    expect(saved.textcontent).to.equal(
      '<figure class="image image-style-block-align-right" style="width:32.5%">' +
        '<img class="image_resized" style="width:320px;aspect-ratio:800/600;"></figure>' +
        '<p style="text-align:center;">text</p><span>more</span>' +
        '<pre><code class="language-python">pass</code></pre>',
    );
    expect(sanitizeEntryHtml(saved.textcontent)).to.eql(saved);
  });

  it('rejects unsupported values even for allowed properties', () => {
    const html =
      '<p style="text-align:center!important">text</p>' +
      '<figure style="width:calc(100% - 3px);height:-1px;float:inherit"></figure>' +
      '<table style="border:1px solid url(x);background-color:var(--other)"><tbody></tbody></table>';
    expect(sanitizeEntryHtml(html).textcontent).to.equal(
      '<p>text</p><figure></figure><table><tbody></tbody></table>',
    );
  });

  it('preserves link destinations without imposing a display target', () => {
    const html = '<a href="https://example.org">link</a><a href="#top">top</a>';
    expect(sanitizeEntryHtml(html).textcontent).to.equal(html);
  });

  it('keeps CKEditor media editable across saves', () => {
    const url = 'https://www.youtube.com/watch?v=55555555555';
    const html = `<figure class="media"><oembed url="${url}"></oembed></figure>`;
    const saved = sanitizeEntryHtml(html);
    expect(saved.textcontent).to.equal(html);
    expect(sanitizeEntryHtml(saved.textcontent)).to.eql(saved);
  });

  it('keeps only opaque attachment IDs on supported API elements', () => {
    const valid = '<div class="fileLink" href="file:abc_123">data</div>';
    const invalid =
      '<div href="file:abc">other</div><a href="file:../local">path</a>';
    expect(sanitizeEntryHtml(valid + invalid).textcontent).to.equal(
      valid + '<div>other</div><a>path</a>',
    );
  });

  it('discards invalid media references', () => {
    for (const url of ['javascript:bad()', 'file:///local', 'not a URL']) {
      const html = `<oembed url="${url}"></oembed>`;
      expect(sanitizeEntryHtml(html).textcontent).to.equal('');
    }
  });

  it('rejects malformed comparisons only on writes and leaves the input intact', () => {
    const html = '<p>Range: 1<x<10 cm</p>';
    const data = {textcontent: html};
    expect(() => prepareEntryContent(data)).to.throw(/Malformed HTML/);
    expect(data).to.eql({textcontent: html});
    expect(sanitizeEntryHtml(html).htmlTextcontent).to.match(/^Range: 1/);
  });

  it('accepts escaped comparisons and literal angle brackets in attribute values', () => {
    const textcontent = '<p title="a<b">1&lt;x&lt;10 cm</p>';
    const data = {textcontent};
    prepareEntryContent(data);
    expect(data).to.eql({textcontent, htmlTextcontent: '1<x<10 cm'});
  });

  it('discards a supplied search field on metadata patches and clears it with the HTML', () => {
    const data = {htmlTextcontent: 'old'};
    prepareEntryContent(data);
    expect(data).to.eql({});
    const cleared = {...data, textcontent: null};
    prepareEntryContent(cleared);
    expect(cleared.htmlTextcontent).to.equal('');
  });

  [
    {input: undefined, expected: undefined},
    {input: {textcontent: undefined}, expected: {textcontent: undefined}},
    {
      input: {textcontent: '<p></p>'},
      expected: {textcontent: '<p></p>', htmlTextcontent: ''},
    },
    {
      input: {textcontent: '<p>a</p>'},
      expected: {textcontent: '<p>a</p>', htmlTextcontent: 'a'},
    },
    {
      input: {textcontent: '<p><div>abc</div>def</p>'},
      expected: {
        textcontent: '<p></p><div>abc</div>def<p></p>',
        htmlTextcontent: 'abcdef',
      },
    },
    {
      input: {textcontent: '<p>def</p><div>ghi</div>'},
      expected: {
        textcontent: '<p>def</p><div>ghi</div>',
        htmlTextcontent: 'defghi',
      },
    },
    {
      input: {textcontent: '<p>h &hearts;</p>'},
      expected: {textcontent: '<p>h ♥</p>', htmlTextcontent: 'h ♥'},
    },
  ].forEach((t, i) => {
    it(`Should test prepareEntryContent ${i}`, () => {
      prepareEntryContent(t.input);
      expect(t.input).to.be.eql(t.expected);
    });
  });
});

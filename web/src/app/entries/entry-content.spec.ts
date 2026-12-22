import { entryContentFromEditorHtml } from './entry-content';

// Decodes to the bytes 00 01 02 FF.
const IMAGE_DATA_URI = 'data:image/png;base64,AAEC/w==';
const NEW_IMAGE_FIGURE = `<figure class="image"><img src="${IMAGE_DATA_URI}"></figure>`;

function parseBody(html: string) {
  return new DOMParser().parseFromString(html, 'text/html').body;
}

describe('entryContentFromEditorHtml', () => {
  describe('new images', () => {
    it('preserves image identity for retries within the same draft only', () => {
      const images = new Map<string, File>();
      const prepare = (cache: Map<string, File>) =>
        entryContentFromEditorHtml(NEW_IMAGE_FIGURE, [], document.baseURI, cache).files[0].file;
      const first = prepare(images);
      expect(first).toBeInstanceOf(File);
      expect(prepare(images)).toBe(first);
      expect(prepare(new Map())).not.toBe(first);
      entryContentFromEditorHtml('<p>removed</p>', [], document.baseURI, images);
      expect(images.size).toBe(0);
    });
    it('turns a data: image into a new file', () => {
      const content = entryContentFromEditorHtml(NEW_IMAGE_FIGURE);

      const file = content.files[0];
      expect(file.file).toBeInstanceOf(File);
      expect(file.file.type).toBe('image/png');
      // The upload in remote-data.service takes the extension from this MIME type.
      expect(file.fileExtension).toBe('image/png');
      expect(file.fileHash).toBeTruthy();
      const img = parseBody(content.textcontent).querySelector('img');
      expect(img.getAttribute('src')).toBe('');
      expect(img.title).toBe(file.fileHash);
    });

    it('stores the decoded bytes of a base64 data: image', async () => {
      const content = entryContentFromEditorHtml(NEW_IMAGE_FIGURE);

      const bytes = new Uint8Array(await content.files[0].file.arrayBuffer());
      expect(Array.from(bytes)).toEqual([0, 1, 2, 255]);
    });

    it('stores the decoded bytes of a URL-encoded data: image', async () => {
      const content = entryContentFromEditorHtml(
        '<figure class="image"><img src="data:image/png,%00%01%FF"></figure>',
      );

      const bytes = new Uint8Array(await content.files[0].file.arrayBuffer());
      expect(Array.from(bytes)).toEqual([0, 1, 255]);
    });

    it('keeps the figure width in the HTML', () => {
      const content = entryContentFromEditorHtml(
        `<figure class="image image_resized" style="width:79%;"><img src="${IMAGE_DATA_URI}"></figure>`,
      );

      expect(content.files[0].style).toBeUndefined();
      const figure = parseBody(content.textcontent).querySelector('figure');
      expect(figure.style.width).toBe('79%');
    });

    it('gives each new image its own file', () => {
      const content = entryContentFromEditorHtml(NEW_IMAGE_FIGURE + NEW_IMAGE_FIGURE);

      const hashes = content.files.map((file) => file.fileHash);
      expect(hashes).toHaveLength(2);
      expect(hashes[0]).not.toBe(hashes[1]);
      const titles = Array.from(parseBody(content.textcontent).querySelectorAll('img')).map(
        (img) => img.title,
      );
      expect(titles).toEqual(hashes);
    });
  });

  describe('existing images', () => {
    it('keeps the file reference without saving the rendered access URL', () => {
      const src = 'http://localhost/images/abc';
      const content = entryContentFromEditorHtml(
        `<figure class="image"><img src="${src}"></figure>`,
        [{ fileHash: 'h1', accessHash: 'abc' }],
      );

      expect(content.files[0].fileHash).toBe('h1');
      const img = parseBody(content.textcontent).querySelector('img');
      expect(img.title).toBe('h1');
      expect(img.getAttribute('src')).toBe('');
    });

    it('removes the rendered link around an inline image without changing its file reference', () => {
      const src = 'https://scilog.example/api/v1/images/abc';
      const file = { fileHash: 'h1', accessHash: 'abc' };
      const content = entryContentFromEditorHtml(
        `<p>Plot <a target="_blank" rel="noopener noreferrer" href="${src}"><img src="${src}"></a></p>`,
        [file],
      );

      expect(content.files).toEqual([file]);
      expect(content.textcontent).toBe('<p>Plot <img src="" title="h1"></p>');
    });

    it('preserves links to other destinations and links that also contain text', () => {
      const src = 'https://scilog.example/api/v1/images/abc';
      const content = entryContentFromEditorHtml(
        `<p><a href="https://example.org/"><img src="${src}"></a>` +
          `<a href="${src}">Plot <img src="${src}"></a></p>`,
        [{ fileHash: 'h1', accessHash: 'abc' }],
      );

      const links = parseBody(content.textcontent).querySelectorAll('a');
      expect(Array.from(links, (link) => link.href)).toEqual(['https://example.org/', src]);
      expect(links[1].textContent).toBe('Plot ');
    });

    it('preserves the order of distinct references to the same uploaded image', () => {
      const first = { fileHash: 'first', accessHash: 'shared' };
      const second = { fileHash: 'second', accessHash: 'shared' };
      const src = 'https://scilog.example/images/shared';
      const content = entryContentFromEditorHtml(
        `<figure><img src="${src}" title="second"></figure><p><img src="${src}" title="first"></p>`,
        [first, second],
      );

      expect(content.files).toEqual([second, first]);
      const images = parseBody(content.textcontent).querySelectorAll('img');
      expect(Array.from(images, (img) => img.title)).toEqual(['second', 'first']);
    });

    it('ignores a stale title that points to a different image', () => {
      const current = { fileHash: 'current', accessHash: 'new' };
      const content = entryContentFromEditorHtml(
        '<img src="https://scilog.example/images/new" title="previous">',
        [{ fileHash: 'previous', accessHash: 'old' }, current],
      );

      expect(content.files).toEqual([current]);
      expect(parseBody(content.textcontent).querySelector('img').title).toBe('current');
    });

    it('links an image to a known file without accessHash by its fileId', () => {
      const content = entryContentFromEditorHtml(
        '<figure class="image"><img src="http://localhost/images/id1"></figure>',
        [{ fileHash: 'h1', fileId: 'id1' }],
      );

      expect(content.files.map((file) => file.fileHash)).toEqual(['h1']);
    });

    it('links an image to the file with the whole id, not one that is part of it', () => {
      const content = entryContentFromEditorHtml(
        '<figure class="image"><img src="http://localhost/images/abcdef"></figure>',
        [
          { fileHash: 'h1', accessHash: 'abc' },
          { fileHash: 'h2', accessHash: 'abcdef' },
        ],
      );

      expect(content.files.map((file) => file.fileHash)).toEqual(['h2']);
    });

    it('keeps the figure width in the HTML and leaves the known file unchanged', () => {
      const knownFile = { fileHash: 'h1', accessHash: 'abc', style: { width: '20%', height: '' } };
      const knownFileBefore = structuredClone(knownFile);
      const content = entryContentFromEditorHtml(
        '<figure class="image image_resized" style="width:50%;"><img src="http://localhost/images/abc"></figure>',
        [knownFile],
      );

      expect(content.files[0]).toBe(knownFile);
      expect(knownFile).toEqual(knownFileBefore);
      const figure = parseBody(content.textcontent).querySelector('figure');
      expect(figure.style.width).toBe('50%');
    });

    it('throws for an http image that matches no known file', () => {
      const src = 'https://example.com/plot.png';

      expect(() =>
        entryContentFromEditorHtml(`<figure class="image"><img src="${src}"></figure>`),
      ).toThrowError(new Error(`No known file for image ${src}`));
    });
  });

  describe('links', () => {
    const savedFile = { fileHash: 'attachment-hash', fileId: 'attachment-id' };

    for (const classes of ['', 'notes']) {
      it(`marks a converted download link for rendering while preserving its classes: ${classes}`, () => {
        const content = entryContentFromEditorHtml(
          `<p><a class="${classes}" href="/app/download/attachment-id">notes.txt</a></p>`,
          [savedFile],
          'https://scilog.example/app/',
        );

        const link = parseBody(content.textcontent).querySelector('a');
        expect(link.classList.contains('fileLink')).toBe(true);
        if (classes) expect(link.classList.contains(classes)).toBe(true);
        expect(link.getAttribute('href')).toBe('file:attachment-hash');
        expect(content.files).toEqual([savedFile]);
      });
    }

    for (const href of [
      'https://scilog.example/app/download/attachment-id',
      '/app/download/attachment-id',
      'download/attachment-id',
    ]) {
      it(`preserves a rendered attachment link: ${href}`, () => {
        const original = structuredClone(savedFile);
        const content = entryContentFromEditorHtml(
          `<p><a class="fileLink" href="${href}">notes.txt</a></p>`,
          [savedFile],
          'https://scilog.example/app/',
        );

        expect(content.files).toEqual([savedFile]);
        expect(content.files[0]).toBe(savedFile);
        expect(savedFile).toEqual(original);
        const link = parseBody(content.textcontent).querySelector('a');
        expect(link.getAttribute('href')).toBe('file:attachment-hash');
        expect(link.textContent).toBe('notes.txt');
        const roundTrip = entryContentFromEditorHtml(content.textcontent, content.files);
        expect(roundTrip.files).toEqual(content.files);
        expect(roundTrip.textcontent).toBe(content.textcontent);
      });
    }

    for (const href of [
      'https://elsewhere.example/app/download/attachment-id',
      'https://scilog.example/another-app/download/attachment-id',
      'https://scilog.example/app/download/attachment-id-extra',
      'https://scilog.example/app/download/unknown',
      'https://scilog.example/app/download/',
      'http://[invalid',
    ]) {
      it(`leaves unrelated or unknown links unchanged: ${href}`, () => {
        const content = entryContentFromEditorHtml(
          `<p><a href="${href}">reference</a></p>`,
          [savedFile],
          'https://scilog.example/app/',
        );

        expect(content.files).toEqual([]);
        expect(parseBody(content.textcontent).querySelector('a').getAttribute('href')).toBe(href);
      });
    }

    it('does not preserve a removed attachment or attach a file without its identity', () => {
      const content = entryContentFromEditorHtml(
        '<p><a href="/download/unknown">unknown.txt</a></p>',
        [savedFile, { fileId: 'unknown' }],
        'https://scilog.example/',
      );

      expect(content.files).toEqual([]);
    });

    it('adds the known file that a file: link points to', () => {
      const content = entryContentFromEditorHtml('<p><a href="file:myHash">myFile.pdf</a></p>', [
        { fileHash: 'myHash' },
      ]);

      expect(content.files.map((file) => file.fileHash)).toEqual(['myHash']);
    });

    it('adds no file for a link to an unknown file', () => {
      const content = entryContentFromEditorHtml('<p><a href="file:otherHash">other.pdf</a></p>', [
        { fileHash: 'myHash' },
      ]);

      expect(content.files).toEqual([]);
    });
  });

  describe('other HTML', () => {
    it('returns null for empty editor data', () => {
      expect(entryContentFromEditorHtml('')).toBeNull();
    });

    it('keeps HTML without images or links unchanged', () => {
      const html = '<p>Some <strong>text</strong></p>';

      expect(entryContentFromEditorHtml(html).textcontent).toBe(html);
    });
  });
});

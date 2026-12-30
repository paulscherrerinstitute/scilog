import {expect} from '@loopback/testlab';
import {Suite} from 'mocha';
import {createSandbox, SinonSandbox, match} from 'sinon';

import {ExportService} from '../../services/export-snippets.service';
import {LinkType, Paragraph} from '../../models';
import {Server} from '@loopback/rest';
import {JSDOM} from 'jsdom';
import {logbookHtml} from '../../services/logbook-pdf-template';
import type {Browser, Page} from 'puppeteer';
import fspromise from 'fs/promises';
import fs from 'fs';

describe('Export service unit', function (this: Suite) {
  let sandbox: SinonSandbox;

  let exportService: ExportService;
  const textcontent = '<img src="" title="123"><img src="" title="456">';
  const date = new Date(2023, 3, 13, 11, 13, 15);
  const subsnippets = [
    new Paragraph({
      linkType: LinkType.COMMENT,
      textcontent: '<p>a comment</p>',
      createdAt: date,
      createdBy: 'test',
    }),
    new Paragraph({
      linkType: LinkType.QUOTE,
      textcontent: '<p>a quote</p>',
      createdAt: date,
      createdBy: 'test',
    }),
    new Paragraph({
      linkType: LinkType.PARAGRAPH,
      textcontent: '<p>a paragraph sub</p>',
      createdAt: date,
      createdBy: 'test',
    }),
  ];
  const paragraph = new Paragraph({
    textcontent: textcontent,
    files: [
      {fileHash: '123', accessHash: 'abc'},
      {fileHash: '456', accessHash: 'def'},
      {fileHash: '789', accessHash: 'ghi'},
    ],
    tags: ['tag1', 'tag2'],
    createdAt: date,
    createdBy: 'test',
    linkType: LinkType.PARAGRAPH,
  });

  function textContentToHTML(p: Paragraph) {
    return new JSDOM(p.textcontent).window.document.body;
  }

  beforeEach(() => {
    exportService = new ExportService({url: 'http://localhost:3000'} as Server);

    sandbox = createSandbox();
  });

  afterEach(() => {
    sandbox.restore();
  });

  it('prints an empty logbook with a title and no invented entries', () => {
    const doc = new JSDOM(
      logbookHtml([], 0, 'Empty log', exportService['prepareContent']),
    ).window.document;
    expect(doc.title).to.equal('Empty log');
    expect(doc.body.textContent).to.containEql('No entries');
    expect(doc.querySelector('article')).to.be.null();
  });

  it('renders metadata, quotes, comments and replies without duplicating the entry', () => {
    const html = logbookHtml(
      [new Paragraph({...paragraph, subsnippets})],
      0,
      'Test log',
      exportService['prepareContent'],
    );
    const doc = new JSDOM(html).window.document;
    expect(doc.title).to.equal('Test log');
    expect(doc.querySelectorAll('article')).to.have.length(1);
    expect(
      doc.querySelector('article > header time')?.textContent,
    ).to.containEql('13 Apr 2023');
    expect(doc.querySelector('article > header strong')?.textContent).to.equal(
      'test',
    );
    expect(doc.querySelector('blockquote section')?.textContent).to.equal(
      'a quote',
    );
    expect(doc.querySelector('aside.comment section')?.textContent).to.equal(
      'a comment',
    );
    expect(doc.querySelector('aside:last-child section')?.textContent).to.equal(
      'a paragraph sub',
    );
    expect(
      Array.from(
        doc.querySelectorAll('article > footer span'),
        e => e.textContent,
      ),
    ).to.eql(['tag1', 'tag2']);
    expect(
      Array.from(doc.querySelectorAll('article > section img'), e =>
        e.getAttribute('src'),
      ),
    ).to.eql([
      'http://localhost:3000/images/abc',
      'http://localhost:3000/images/def',
    ]);
    expect(
      Array.from(doc.querySelectorAll('header small'), e => e.textContent),
    ).to.eql(['#1', 'In reply to', '#1.1', '#1.2']);
  });

  it('prints a media reference as a readable link', () => {
    const url = 'https://www.youtube.com/watch?v=55555555555';
    const entry = new Paragraph({
      ...paragraph,
      textcontent: `<figure class="media"><oembed url="${url}"></oembed></figure>`,
    });
    const doc = new JSDOM(
      logbookHtml([entry], 0, 'Measurement', exportService['prepareContent']),
    ).window.document;
    const link = doc.querySelector('section figure.media a');
    expect(link?.textContent).to.equal(url);
    expect(link?.getAttribute('href')).to.equal(url);
    expect(link?.hasAttribute('target')).to.be.false();
    expect(doc.querySelector('oembed, iframe')).to.be.null();
  });

  it('treats metadata as text and sanitizes legacy HTML before printing', () => {
    const label = '<b>raw & untrusted</b>';
    const entry = new Paragraph({
      ...paragraph,
      createdBy: label,
      tags: [label],
      textcontent:
        '<p onclick="bad()" class="overlay" style="position:fixed;text-align:right;">keep</p><script>bad()</script><style>body{display:none}</style>',
    });
    const doc = new JSDOM(
      logbookHtml([entry], 0, label, exportService['prepareContent']),
    ).window.document;
    expect(doc.title).to.equal(label);
    for (const selector of ['header strong', 'footer span'])
      expect(doc.querySelector(selector)?.textContent).to.equal(label);
    expect(doc.querySelector('section')?.innerHTML).to.equal(
      '<p style="text-align:right;">keep</p>',
    );
    expect(doc.body.querySelector('b,script,style')).to.be.null();
  });

  it('keeps quoted titles and style end tags inside the running title', () => {
    const title = 'Phase "β" </style><b>test</b>';
    const doc = new JSDOM(
      logbookHtml([paragraph], 2000, title, exportService['prepareContent']),
    ).window.document;
    expect(doc.title).to.equal(title);
    expect(doc.querySelector('b')).to.be.null();
    expect(doc.querySelector('header small')?.textContent).to.equal('#2001');
  });

  it('preserves attachment links through sanitization and image resolution', () => {
    const entry = new Paragraph({
      ...paragraph,
      textcontent: '<a class="fileLink" href="file:123">data.csv</a>',
    });
    const doc = new JSDOM(
      logbookHtml([entry], 0, 'Log', exportService['prepareContent']),
    ).window.document;
    expect(doc.querySelector('filelink')?.textContent).to.equal(
      'attachments/data.csv',
    );
    expect(exportService.attachments).to.eql([['data.csv', 'abc']]);
  });

  it('prints unresolved attachments as labels without local links', () => {
    const entry = new Paragraph({
      ...paragraph,
      textcontent: '<a class="fileLink" href="file:missing">missing.csv</a>',
    });
    const doc = new JSDOM(
      logbookHtml([entry], 0, 'Log', exportService['prepareContent']),
    ).window.document;
    expect(doc.querySelector('section')?.textContent).to.equal('missing.csv');
    expect(doc.querySelector('section [href]')).to.be.null();
    expect(exportService.attachments).to.eql([]);
  });

  const testsExport = [
    [5, 4],
    [20, 1],
  ];
  testsExport.forEach(([i, o]) => {
    it(`exportToPdf ${i}`, async () => {
      const clock = sandbox.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout'],
      });
      exportService.batchSize = i;
      const paragraphs = Array.from({length: 18}, () => paragraph).flat();
      sandbox
        .stub(exportService, 'launchBrowser')
        .resolves({close: sandbox.stub().resolves()} as unknown as Browser);
      const htmlToPDF = sandbox.stub(
        exportService,
        <keyof ExportService>'htmlToPDF',
      );
      sandbox.stub(exportService, <keyof ExportService>'mergePDFs');
      const exportFile = await exportService['exportToPdf'](
        paragraphs,
        {exportFile: 'dir/file.pdf', exportDir: 'dir'},
        {authorization: 'Bearer XXXX'},
        'aTitle',
      );
      const documents = htmlToPDF.args.map(
        args => new JSDOM(String(args[2])).window.document,
      );
      for (const doc of documents) expect(doc.title).to.equal('aTitle');
      expect(
        documents.flatMap(doc =>
          Array.from(
            doc.querySelectorAll('article > header small'),
            e => e.textContent,
          ),
        ),
      ).to.eql(paragraphs.map((_, index) => '#' + (index + 1)));
      expect(exportService.authorizationHeader).to.be.eql({
        authorization: 'Bearer XXXX',
      });
      expect(htmlToPDF.callCount).to.be.eql(o);
      expect(exportFile).to.be.eql('dir/file.pdf');
      expect(clock.countTimers()).to.equal(0);
    });
  });

  it('closes Chromium when PDF rendering fails', async () => {
    const clock = sandbox.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    });
    const close = sandbox.stub().resolves();
    sandbox
      .stub(exportService, 'launchBrowser')
      .resolves({close} as unknown as Browser);
    const failure = new Error('PDF rendering failed');
    sandbox
      .stub(exportService, <keyof ExportService>'htmlToPDF')
      .rejects(failure);
    let caught: unknown;
    try {
      await exportService.exportToPdf(
        [paragraph],
        {exportFile: 'unused.pdf', exportDir: 'unused'},
        {},
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).to.equal(failure);
    expect(close.callCount).to.equal(1);
    expect(clock.countTimers()).to.equal(0);
  });

  it('preserves rendering failure when Chromium cleanup also fails', async () => {
    const failure = new Error('PDF rendering failed');
    const cleanupFailure = new Error('Chromium cleanup failed');
    const close = sandbox.stub().rejects(cleanupFailure);
    const report = sandbox.stub(console, 'error');
    sandbox
      .stub(exportService, 'launchBrowser')
      .resolves({close} as unknown as Browser);
    sandbox
      .stub(exportService, <keyof ExportService>'htmlToPDF')
      .rejects(failure);

    let caught: unknown;
    try {
      await exportService.exportToPdf(
        [paragraph],
        {exportFile: 'unused.pdf', exportDir: 'unused'},
        {},
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).to.equal(failure);
    expect(close.callCount).to.equal(1);
    expect(
      report.calledOnceWithExactly(
        'Failed to close Chromium after PDF rendering failed',
        cleanupFailure,
      ),
    ).to.be.true();
  });

  it('propagates Chromium cleanup failure after successful rendering', async () => {
    const failure = new Error('Chromium cleanup failed');
    const close = sandbox.stub().rejects(failure);
    sandbox
      .stub(exportService, 'launchBrowser')
      .resolves({close} as unknown as Browser);
    sandbox.stub(exportService, <keyof ExportService>'htmlToPDF').resolves();
    const merge = sandbox.stub(exportService, <keyof ExportService>'mergePDFs');

    let caught: unknown;
    try {
      await exportService.exportToPdf(
        [paragraph],
        {exportFile: 'unused.pdf', exportDir: 'unused'},
        {},
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).to.equal(failure);
    expect(close.callCount).to.equal(1);
    expect(merge.called).to.be.false();
  });

  it('closes Chromium after a chunk fails while another chunk is blocked', async () => {
    const close = sandbox.stub().resolves();
    sandbox
      .stub(exportService, 'launchBrowser')
      .resolves({close} as unknown as Browser);
    exportService.batchSize = 1;
    const failure = new Error('first chunk failed');
    const render = sandbox.stub(
      exportService,
      <keyof ExportService>'htmlToPDF',
    );
    render.onFirstCall().rejects(failure);
    render.onSecondCall().returns(new Promise<void>(() => {}));
    const outcome = exportService
      .exportToPdf(
        [paragraph, paragraph],
        {exportFile: 'unused.pdf', exportDir: 'unused'},
        {},
      )
      .then(
        () => 'resolved',
        error => error,
      );
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        outcome,
        new Promise(resolve => {
          timer = setTimeout(() => resolve('blocked'), 100);
        }),
      ]);
      expect(result).to.equal(failure);
      expect(close.callCount).to.equal(1);
    } finally {
      clearTimeout(timer);
    }
  });

  it('closes Chromium when a PDF render exceeds twelve minutes', async () => {
    const clock = sandbox.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    });
    const close = sandbox.stub().resolves();
    sandbox
      .stub(exportService, 'launchBrowser')
      .resolves({close} as unknown as Browser);
    sandbox
      .stub(exportService, <keyof ExportService>'htmlToPDF')
      .returns(new Promise<void>(() => {}));
    const merge = sandbox.stub(exportService, <keyof ExportService>'mergePDFs');
    const outcome = exportService
      .exportToPdf(
        [paragraph],
        {exportFile: 'unused.pdf', exportDir: 'unused'},
        {},
      )
      .then(
        () => undefined,
        error => error,
      );

    await clock.tickAsync(12 * 60 * 1000 - 1);
    expect(close.called).to.be.false();
    await clock.tickAsync(1);
    const failure = await outcome;
    expect(failure).to.be.instanceOf(Error);
    expect(failure.message).to.equal(
      'PDF rendering exceeded the 12-minute timeout',
    );
    expect(close.callCount).to.equal(1);
    expect(merge.called).to.be.false();
    expect(clock.countTimers()).to.equal(0);
  });

  it('prints CSS page sizes and backgrounds with scripting disabled', async () => {
    const setJavaScriptEnabled = sandbox.stub().resolves();
    const setNavigationTimeout = sandbox.stub();
    const pdf = sandbox.stub().resolves();
    const page: Partial<Page> = {
      setDefaultNavigationTimeout: setNavigationTimeout,
      setContent: sandbox.stub().resolves(),
      setJavaScriptEnabled,
      emulateMediaType: sandbox.stub().resolves(),
      pdf,
    };
    const browser = {
      newPage: sandbox.stub().resolves(page),
    } as unknown as Browser;

    await exportService['htmlToPDF'](browser, 'file.pdf', '<html></html>');

    expect(
      setNavigationTimeout.calledOnceWithExactly(12 * 60 * 1000),
    ).to.be.true();
    expect(pdf.firstCall.args[0].timeout).to.equal(12 * 60 * 1000);

    expect(setJavaScriptEnabled.calledOnceWithExactly(false)).to.be.true();
    expect(pdf.firstCall.args[0].preferCSSPageSize).to.be.true();
    expect(pdf.firstCall.args[0].printBackground).to.be.true();
  });

  it('code', () => {
    const textElement = textContentToHTML({
      textcontent: `<pre><code class="language-python">def foo():
    return 1</code></pre>`,
    } as Paragraph);
    const code = exportService['code'](textElement);
    expect(code.innerHTML).to.be
      .eql(`<pre class="language-python" tabindex="0"><code class="language-python"><span class="token keyword">def</span> <span class="token function">foo</span><span class="token punctuation">(</span><span class="token punctuation">)</span><span class="token punctuation">:</span>
    <span class="token keyword">return</span> <span class="token number">1</span></code></pre>`);
  });

  const tests = [
    ['<p>not a table</p>', '<p>not a table</p>'],
    [
      '<figure class="table"><table><tbody><tr><td>a</td></tr></tbody></table></figure><p>&nbsp;</p>',
      '<figure class="table"><table><tbody><tr><td>a</td></tr></tbody></table></figure><p>&nbsp;</p>',
    ],
    [
      '<figure class="table"><table><tbody><tr><td>a</td></tr></tbody></table></figure>',
      '<figure class="table"><table><tbody><tr><td>a</td></tr></tbody></table></figure>',
    ],
    [
      '<figure class="table"><table><tbody><tr><td>someLongsomeLongsomeLongsomeLongsomeLongsomeLong</td><td>someLongsomeLongsomeLongsomeLongsomeLongsomeLongsomeLongsomeLong</td></tr><tr><td>1</td><td>1</td></tr></tbody></table></figure>',
      '<figure class="table"><table class="table-landscape"><tbody><tr><td>someLongsomeLongsomeLongsomeLongsomeLongsomeLong</td><td>someLongsomeLongsomeLongsomeLongsomeLongsomeLongsomeLongsomeLong</td></tr><tr><td>1</td><td>1</td></tr></tbody></table></figure>',
    ],
    [
      '<figure class="table"><table><tbody><tr><td>someLongsomeLongsomeLongsomeLongsomeLongsomeLong</td><td>someLongsomeLongsomeLongsomeLongsomeLongsomeLongsomeLongsomeLong</td></tr><tr><td>1</td><td>1</td></tr></tbody></table></figure><p>&nbsp;</p>',
      '<figure class="table"><table class="table-landscape"><tbody><tr><td>someLongsomeLongsomeLongsomeLongsomeLongsomeLong</td><td>someLongsomeLongsomeLongsomeLongsomeLongsomeLongsomeLongsomeLong</td></tr><tr><td>1</td><td>1</td></tr></tbody></table></figure><p>&nbsp;</p>',
    ],
  ];
  tests.forEach((t, i) => {
    it(`table ${i}`, () => {
      const element = textContentToHTML({textcontent: t[0]} as Paragraph);
      expect(exportService['table'](element).innerHTML).to.be.eql(t[1]);
    });
  });

  [
    {input: [{files: []}], expected: ['', []]},
    {
      input: [
        {files: [{fileHash: 'hash123', accessHash: 'accessHash1'}]},
        '<div class="notFileLink" href="hash456">notFileLink</div>',
      ],
      expected: [
        '<div class="notFileLink" href="hash456">notFileLink</div>',
        [],
      ],
    },
    {
      input: [
        {files: [{fileHash: 'hash123', accessHash: 'accessHash1'}]},
        '<div class="fileLink" href="hash456">anotherHref</div>',
      ],
      expected: ['<div class="fileLink" href="hash456">anotherHref</div>', []],
    },
    {
      input: [
        {files: [{fileHash: 'hash123', accessHash: 'accessHash2'}]},
        '<div class="fileLink" href="file:hash123">someFile.pdf</div>',
      ],
      expected: [
        '<filelink>attachments/someFile.pdf</filelink>',
        [['someFile.pdf', 'accessHash2']],
      ],
    },
    {
      input: [
        {files: [{fileHash: 'hash123', accessHash: 'accessHash2'}]},
        '<div class="fileLink" href="file:hash123">someFile_>_.pdf</div>',
      ],
      expected: [
        '<filelink>attachments/someFile_&gt;_.pdf</filelink>',
        [['someFile_>_.pdf', 'accessHash2']],
      ],
    },
    {
      input: [
        {files: []},
        '<div class="fileLink" href="https://some/download/111fd07c4f1f010a51e32b36">someFile.pdf</div>',
      ],
      expected: [
        '<filelink>attachments/someFile.pdf</filelink>',
        [['someFile.pdf', '111fd07c4f1f010a51e32b36']],
      ],
    },
    {
      input: [
        {files: []},
        '<div class="fileLink" href="https://some/download/1">someFile.pdf</div>',
      ],
      expected: [
        '<div class="fileLink" href="https://some/download/1">someFile.pdf</div>',
        [],
      ],
    },
  ].forEach((t, i) => {
    it(`attachment ${i}`, async () => {
      const element = textContentToHTML({textcontent: t.input[1]} as Paragraph);
      expect(
        exportService['attachment'](t.input[0] as Paragraph, element).innerHTML,
      ).to.be.eql(t.expected[0]);
      expect(exportService.attachments).to.be.eql(t.expected[1]);
    });
  });

  it('downloadAttachment', async () => {
    const responseSpy = sandbox
      .stub(global, 'fetch')
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .resolves({arrayBuffer: async () => '' as any} as Response);
    sandbox.stub(Buffer, 'from');
    exportService.authorizationHeader = {authorization: 'Bearer XXXX'};
    const writeFileSpy = sandbox.stub(fspromise, 'writeFile');
    await exportService['downloadAttachment']('someDir', ['a', 'b']);
    expect(writeFileSpy.calledWith('someDir/a', match.any)).to.be.eql(true);
    expect(
      responseSpy.calledWith('http://localhost:3000/images/b', {
        headers: {authorization: 'Bearer XXXX'},
      }),
    ).to.be.eql(true);
  });

  [
    {input: [], expected: ['dir/file.pdf', 0, false]},
    {input: ['a', 'b'], expected: ['dir.gz', 2, true]},
  ].forEach((t, i) => {
    it(`zipAttachments ${i}`, async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      exportService.attachments = t.input as any;
      const tarSpy = sandbox.stub();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      exportService.createTar = tarSpy as any;
      sandbox.stub(fs, 'mkdirSync');

      const downloadAttachmentSpy = sandbox.stub(
        exportService,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        <any>'downloadAttachment',
      );
      const zip = await exportService['zipAttachments']({
        exportFile: 'dir/file.pdf',
        exportDir: 'dir',
      });
      expect(zip).to.be.eql(t.expected[0]);
      expect(downloadAttachmentSpy.callCount).to.be.eql(t.expected[1]);
      expect(
        tarSpy.calledWith({gzip: true, file: 'dir.gz', C: 'dir'}, [
          'attachments',
          'file.pdf',
        ]),
      ).to.eql(t.expected[2]);
    });
  });

  [
    {input: [null], expected: undefined},
    {input: ['some'], expected: undefined},
    {input: ['https://abc'], expected: undefined},
    {input: ['http://abc'], expected: undefined},
    {input: ['http://abc/download'], expected: undefined},
    {input: ['http://abc/download/123'], expected: undefined},
    {
      input: ['http://abc/download/111fd07c4f1f010a51e32b36'],
      expected: '111fd07c4f1f010a51e32b36',
    },
    {input: ['file:somefile', []], expected: undefined},
    {
      input: [
        'file:somefile',
        [{fileHash: 'somefile', accessHash: 'accessHash'}],
      ],
      expected: 'accessHash',
    },
  ].forEach((t, i) => {
    it(`attachmentDownloadUrl ${i}`, async () => {
      expect(
        exportService['attachmentDownloadUrl'](
          t.input[0] as string | null,
          t.input[1] as {fileHash?: string; accessHash?: string}[] | undefined,
        ),
      ).to.eql(t.expected);
    });
  });
});

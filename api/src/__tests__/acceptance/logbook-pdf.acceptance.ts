import {Server} from '@loopback/rest';
import {expect} from '@loopback/testlab';
import {Suite} from 'mocha';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PDFDocument, PDFPage} from 'pdf-lib';
import {spy} from 'sinon';
import {Paragraph} from '../../models';
import {ExportService} from '../../services/export-snippets.service';
import {logbookHtml} from '../../services/logbook-pdf-template';

describe('Logbook print layout', function (this: Suite) {
  this.timeout(30000);

  const entry = new Paragraph({
    createdAt: new Date('2026-01-01T09:12:00Z'),
    createdBy: 'mira.keller@example.org',
    tags: ['alignment'],
    textcontent:
      '<p>Beam position</p><figure class="image" style="width: 50%"><img width="3000" height="2000" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%223000%22 height=%222000%22/%3E"></figure>',
  });

  it('prints a repeatable entry byline, embedded SciLog fonts and resized images', async () => {
    const service = new ExportService({} as Server);
    const browser = await service.launchBrowser({
      executablePath: process.env.CHROME_BIN,
      args: ['--no-sandbox'],
    });
    try {
      const page = await browser.newPage();
      await page.emulateMediaType('print');
      await page.setContent(
        logbookHtml([entry], 0, 'Measurements', service['prepareContent']),
      );
      // Check actual layout instead of relying on platform-specific text rasterization.
      const layout = await page.evaluate(async () => {
        await document.fonts.ready;
        const image = document.querySelector('img')!;
        const header = getComputedStyle(
          document.querySelector('article > header')!,
        );
        return {
          fonts: Array.from(document.fonts)
            .filter(font => font.status === 'loaded')
            .map(font => font.family)
            .sort(),
          paper: getComputedStyle(document.body).backgroundColor,
          header: header.display,
          author: document.querySelector('.byline strong')!.textContent,
          number: document.querySelector('.byline small')!.textContent,
          tag: getComputedStyle(document.querySelector('footer')!).color,
          width: image.width / document.querySelector('section')!.clientWidth,
          loaded: image.naturalWidth > 0,
        };
      });
      expect(layout.fonts).to.eql(['figtree', 'spline-sans-mono']);
      expect(layout.paper).to.equal('rgb(255, 255, 255)');
      expect(layout.header).to.equal('table-header-group');
      expect(layout.author).to.equal('mira.keller@example.org');
      expect(layout.number).to.equal('#1');
      expect(layout.tag).to.equal('rgb(11, 85, 104)');
      expect(layout.loaded).to.be.true();
      expect(layout.width).to.be.within(0.49, 0.51);
    } finally {
      await browser.close();
    }
  });

  it('fits sixteen short entries and the title on one A4 page', async () => {
    const service = new ExportService({} as Server);
    const entries = Array.from(
      {length: 16},
      () =>
        new Paragraph({
          createdAt: entry.createdAt,
          createdBy: entry.createdBy,
          textcontent: '<p>Beam position stable at 12.4 keV.</p>',
        }),
    );
    const exportDir = await mkdtemp(join(tmpdir(), 'scilog-density-'));
    const exportFile = join(exportDir, 'logbook.pdf');
    try {
      await service.exportToPdf(
        entries,
        {exportFile, exportDir},
        {},
        'Measurements',
      );
      const pdf = await PDFDocument.load(await readFile(exportFile));
      expect(pdf.getPageCount()).to.equal(1);
      expect(pdf.getPage(0).getHeight()).to.be.within(840, 843);
    } finally {
      await rm(exportDir, {recursive: true, force: true});
    }
  });

  it('merges portrait, wide and portrait pages with continuous page numbers and metadata', async () => {
    const service = new ExportService({} as Server);
    service.batchSize = 2;
    const narrow = new Paragraph({
      ...entry,
      textcontent:
        '<table><tr><th>Detector position</th><th>Initial measurement</th><th>Final measurement</th></tr></table>',
    });
    const wide = new Paragraph({
      ...entry,
      textcontent:
        '<figure class="table"><table><tr>' +
        '<th>Detector</th>'.repeat(9) +
        '</tr></table></figure>',
    });
    const exportDir = await mkdtemp(join(tmpdir(), 'scilog-print-'));
    const exportFile = join(exportDir, 'logbook.pdf');
    const draw = spy(PDFPage.prototype, 'drawText');
    try {
      await service.exportToPdf(
        [narrow, wide, entry],
        {exportFile, exportDir},
        {},
        'Measurements',
      );
      const pdf = await PDFDocument.load(await readFile(exportFile));
      expect(pdf.getTitle()).to.equal('Measurements');
      expect(pdf.getCreator()).to.equal('SciLog');
      expect(
        pdf.getPages().map(page => page.getWidth() > page.getHeight()),
      ).to.eql([false, true, false]);
      expect(draw.args.map(([text]) => text)).to.eql([
        '1 / 3',
        '2 / 3',
        '3 / 3',
      ]);
    } finally {
      draw.restore();
      await rm(exportDir, {recursive: true, force: true});
    }
  });
});

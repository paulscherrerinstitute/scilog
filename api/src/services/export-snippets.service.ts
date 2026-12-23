import {bind, BindingScope, ContextTags, inject} from '@loopback/core';
import {EXPORT_SERVICE} from '../keys';
import {Paragraph} from '../models';
import {Browser, launch as launchPuppeteer} from 'puppeteer';
import {logbookHtml} from './logbook-pdf-template';
import {RestBindings, Server} from '@loopback/rest';
import {PDFDocument, rgb, StandardFonts} from 'pdf-lib';
import Prism from 'prismjs';
import LoadLanguages from 'prismjs/components/';
import {readFile, writeFile} from 'fs/promises';
import {create as tarCreate} from 'tar';
import {mkdirSync, existsSync} from 'fs';
import {basename} from 'path';
import {ObjectId} from 'mongodb';

const PDF_RENDER_TIMEOUT_MS = 12 * 60 * 1000;

@bind({
  scope: BindingScope.TRANSIENT,
  tags: {[ContextTags.KEY]: EXPORT_SERVICE},
})
export class ExportService {
  batchSize = 2000;
  attachments: string[][] = [];
  attachmentsFolder = 'attachments';
  authorizationHeader: {authorization?: string};
  createTar = tarCreate;
  launchBrowser = launchPuppeteer;

  constructor(
    @inject(RestBindings.SERVER)
    private server: Server,
  ) {}

  private prepareContent = (entry: Paragraph, content: HTMLElement) => {
    this.code(content);
    this.table(content);
    this.figure(entry, content);
    this.attachment(entry, content);
  };

  private figure(entry: Paragraph, content: Element) {
    for (const image of content.querySelectorAll('img[title]')) {
      const file = entry.files?.find(
        f => f.fileHash === image.getAttribute('title'),
      );
      if (file?.accessHash)
        image.setAttribute(
          'src',
          `${this.server.url}/images/${file.accessHash}`,
        );
    }
  }

  private code = (element: Element) => {
    const codeElements = element.querySelectorAll('code[class^=language-]');
    if (codeElements.length === 0) return element;
    codeElements.forEach(codeElement => {
      LoadLanguages(codeElement?.className.replace('language-', ''));
      Prism.highlightElement(codeElement);
    });
    return element;
  };

  private table = (element: Element) => {
    for (const table of element.querySelectorAll('table')) {
      // At 12px, about 90 average-width characters fit across a portrait
      // entry. Allow ordinary multi-word headings to wrap within that space.
      const wide = Array.from(table.rows).some(
        row =>
          Array.from(row.cells).reduce(
            (sum, cell) => sum + (cell.textContent?.length ?? 0),
            0,
          ) >= 90 || row.cells.length >= 8,
      );
      if (wide) table.classList.add('table-landscape');
    }
    return element;
  };

  private attachment = (snippet: Paragraph, element: Element) => {
    element.querySelectorAll('.fileLink').forEach(fileLinkElement => {
      const href = fileLinkElement.getAttribute('href');
      const downloadUrl = this.attachmentDownloadUrl(href, snippet.files);
      if (!downloadUrl) return;
      const attachment = fileLinkElement.textContent ?? '';
      const attachmentElement = element.ownerDocument.createElement('fileLink');
      attachmentElement.textContent = `${this.attachmentsFolder}/${attachment}`;
      fileLinkElement.replaceWith(attachmentElement);
      this.attachments.push([attachment, downloadUrl]);
    });
    return element;
  };

  private attachmentDownloadUrl(
    href: string | null,
    files: {fileHash?: string; accessHash?: string}[] | undefined,
  ) {
    let accessHash: string | undefined;
    if (
      href != null &&
      (href.startsWith('https://') || href.startsWith('http://'))
    ) {
      const hrefParts = href.split('/');
      const fileId = hrefParts.pop();
      if (fileId && ObjectId.isValid(fileId) && hrefParts.pop() === 'download')
        return fileId;
      return;
    } else if (
      files?.some(
        f => `file:${f.fileHash}` === href && (accessHash = f.accessHash),
      )
    )
      return accessHash;
    return;
  }

  async exportToPdf(
    snippets: Paragraph[],
    exportPath: {exportFile: string; exportDir: string},
    authorizationHeader: {authorization?: string},
    title = 'Logbook',
  ) {
    this.authorizationHeader = authorizationHeader;
    const exportedAt = new Date();
    const browser = await this.launchBrowser({
      executablePath: process.env.CHROME_BIN,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--no-zygote'],
    });
    const exportFile = exportPath.exportFile;
    const chunks = Math.max(1, Math.ceil(snippets.length / this.batchSize));
    let renderTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      const pdfs = [...Array(chunks).keys()].map(async c => {
        const start = c * this.batchSize;
        const html = logbookHtml(
          snippets.slice(start, start + this.batchSize),
          start,
          title,
          this.prepareContent,
          exportedAt,
        );
        await this.htmlToPDF(browser, `${exportFile}.${c}`, html);
      });
      // A failed chunk must close Chromium even if another page is stuck.
      await Promise.race([
        Promise.all(pdfs),
        new Promise<never>((_resolve, reject) => {
          renderTimer = setTimeout(() => {
            reject(new Error('PDF rendering exceeded the 12-minute timeout'));
          }, PDF_RENDER_TIMEOUT_MS);
        }),
      ]);
    } catch (error) {
      try {
        await browser.close();
      } catch (cleanupError) {
        console.error(
          'Failed to close Chromium after PDF rendering failed',
          cleanupError,
        );
      }
      throw error;
    } finally {
      clearTimeout(renderTimer);
    }
    await browser.close();
    await this.mergePDFs(chunks, exportFile, title);
    return this.zipAttachments(exportPath);
  }

  private async mergePDFs(chunks: number, exportFile: string, title: string) {
    const pdf = await PDFDocument.create();
    pdf.setTitle(title);
    pdf.setCreator('SciLog');
    for (let c = 0; c < chunks; c++) {
      const part = await PDFDocument.load(await readFile(`${exportFile}.${c}`));
      const pages = await pdf.copyPages(part, part.getPageIndices());
      for (const page of pages) pdf.addPage(page);
    }
    // Chromium's page counters restart for every chunk. Stamp the final order.
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const pages = pdf.getPages();
    pages.forEach((page, index) => {
      const label = `${index + 1} / ${pages.length}`;
      const options = {font, size: 9, y: 24, color: rgb(0.37, 0.44, 0.47)};
      page.drawText(label, {
        ...options,
        x: page.getWidth() - 37 - font.widthOfTextAtSize(label, options.size),
      });
    });
    await writeFile(exportFile, await pdf.save());
  }

  private async zipAttachments(exportPath: {
    exportFile: string;
    exportDir: string;
  }) {
    if (this.attachments.length === 0) return exportPath.exportFile;
    const attachmentDir = `${exportPath.exportDir}/${this.attachmentsFolder}`;
    if (!existsSync(attachmentDir)) mkdirSync(attachmentDir);
    const downloadAttachmentDestinationBinding = this.downloadAttachment.bind(
      this,
      attachmentDir,
    );
    await Promise.all(
      this.attachments.map(downloadAttachmentDestinationBinding),
    );
    const exportZip = `${exportPath.exportDir}.gz`;
    await this.createTar(
      {gzip: true, file: exportZip, C: exportPath.exportDir},
      [this.attachmentsFolder, basename(exportPath.exportFile)],
    );
    return exportZip;
  }

  private async downloadAttachment(
    attachmentDir: string,
    attachment: string[],
  ) {
    const response = await fetch(`${this.server.url}/images/${attachment[1]}`, {
      headers: this.authorizationHeader,
    });
    const buffer = Buffer.from(await response.arrayBuffer());
    const destinationFile = `${attachmentDir}/${attachment[0]}`;
    await writeFile(destinationFile, buffer);
  }

  private async htmlToPDF(
    browser: Browser,
    exportFile: string,
    htmlString: string,
  ) {
    const page = await browser.newPage();
    page.setDefaultNavigationTimeout(PDF_RENDER_TIMEOUT_MS);
    await page.setJavaScriptEnabled(false);
    await page.emulateMediaType('print');
    await page.setContent(htmlString);
    await page.pdf({
      path: exportFile,
      preferCSSPageSize: true,
      printBackground: true,
      format: 'A4',
      timeout: PDF_RENDER_TIMEOUT_MS,
    });
  }
}

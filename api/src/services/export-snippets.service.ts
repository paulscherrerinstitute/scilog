import {bind, BindingScope, ContextTags, inject} from '@loopback/core';
import {EXPORT_SERVICE} from '../keys';
import {LinkType, Paragraph} from '../models';
import {Browser, launch as puppeteerLaunc} from 'puppeteer';
import {JSDOM} from 'jsdom';
import {RestBindings, Server} from '@loopback/rest';
import PDFMerger from 'pdf-merger-js';
import Prism from 'prismjs';
import LoadLanguages from 'prismjs/components/';
import {omit} from 'lodash';
import {writeFile} from 'fs/promises';
import {create as tarCreate} from 'tar';
import {mkdirSync, existsSync} from 'fs';
import {basename, join} from 'path';
import {ObjectId} from 'mongodb';

const PDF_RENDER_TIMEOUT_MS = 12 * 60 * 1000;

@bind({
  scope: BindingScope.TRANSIENT,
  tags: {[ContextTags.KEY]: EXPORT_SERVICE},
})
export class ExportService {
  document: Document;
  body: HTMLBodyElement;
  dateOptions = {
    locales: 'en-GB',
    options: {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    } as const,
  };
  batchSize = 2000;
  paragraphCounter: number;
  subsnippetCounter: number;
  attachments: string[][] = [];
  attachmentsFolder = 'attachments';
  authorizationHeader: {authorization?: string};
  createTar = tarCreate;
  launchBrowser = puppeteerLaunc;

  constructor(
    @inject(RestBindings.SERVER)
    private server: Server,
  ) {
    this.createDocumentBody();
    this.paragraphCounter = 0;
    this.subsnippetCounter = 0;
  }

  private comment = (snippet: Paragraph, element: Element) => {
    if (snippet.linkType !== 'comment') return;
    const snippetCommentElement = this.document.createElement('snippetComment');
    snippetCommentElement.append(element);
    this.body.append(snippetCommentElement);
  };

  private otherSubsnippet = (snippet: Paragraph, element: Element) => {
    if (['comment', 'quote'].includes(snippet.linkType ?? '')) return;
    const otherSnippet = this.document.createElement('snippet');
    otherSnippet.append(element);
    if (snippet.linkType === 'paragraph') {
      this.paragraphCounter -= 1;
      this.subsnippetCounter += 1;
      const header = element.querySelector('snippet-header');
      if (header)
        header.innerHTML = `${this.paragraphCounter}.${
          this.subsnippetCounter
        } / ${header.innerHTML.slice(header.innerHTML.indexOf('/') + 1)}`;
    }
    this.body.append(otherSnippet);
  };

  private appendSnippet = (
    element: Element,
    dataAttributes: {[key: string]: string} = {},
  ) => {
    const snippetElement = this.document.createElement('snippet');
    Object.entries(dataAttributes).map(([k, v]) =>
      snippetElement.setAttribute(k, v),
    );
    snippetElement.append(element);
    this.body.append(snippetElement);
  };

  private quote = (snippet: Paragraph, element: Element) => {
    if (snippet.linkType !== 'quote') return;
    const snippetCommentElement = this.document.createElement('snippetQuote');
    snippetCommentElement.append(element);
    const snippets = this.body.querySelectorAll('snippet');
    const lastSnippet = snippets[snippets.length - 1];
    if (
      lastSnippet?.getAttribute('data-quote') === 'remove-if-last' &&
      (this.body?.lastChild as Element)?.tagName === 'SNIPPET'
    )
      lastSnippet.remove();
    this.body.append(snippetCommentElement);
    if (lastSnippet) {
      lastSnippet.setAttribute('data-quote', 'keep');
      lastSnippet.querySelector('snippet-header')?.remove();
      this.body.append(lastSnippet.cloneNode(true));
    }
  };

  private figure = (snippet: Paragraph, element: Element): Element => {
    if (!snippet.textcontent?.includes('<img')) return element;
    const imageElement = this.document.createElement('imageSnippet');
    imageElement.append(element);
    // Older edits can leave multiple images pointing to the same fileHash.
    const sources = new Map<string, string>();
    for (const file of snippet.files ?? []) {
      if (file.fileHash && file.accessHash)
        sources.set(file.fileHash, file.accessHash);
    }
    imageElement
      .querySelectorAll<HTMLImageElement>('img[title]')
      .forEach(image => {
        const accessHash = sources.get(image.title);
        if (accessHash) image.src = `${this.server.url}/images/${accessHash}`;
      });
    return imageElement;
  };

  private textContentToHTML = (
    snippet: Paragraph,
    element: Element,
  ): Element => {
    element.innerHTML = snippet.textcontent ?? '';
    return element;
  };

  private createDivEmptyElement = (): Element => {
    return this.document.createElement('div');
  };

  private tags = (snippet: Paragraph, element: Element): Element => {
    snippet.tags?.map(t => {
      const tagElement = this.document.createElement('snippet-tag');
      tagElement.innerHTML = t;
      element.insertAdjacentElement('beforeend', tagElement);
    });
    return element;
  };

  private dateAndAuthor = (snippet: Paragraph, element: Element): Element => {
    const tagElement = this.document.createElement('snippet-header');
    const counter: number | string = this.countSnippets(snippet.linkType);
    tagElement.innerHTML = `${counter} / ${snippet.createdAt.toLocaleDateString(
      this.dateOptions.locales,
      this.dateOptions.options,
    )} / ${snippet.createdBy}`;
    element.insertAdjacentElement('afterbegin', tagElement);
    return element;
  };

  private deep = (snippet: Paragraph): Element => {
    return [
      this.textContentToHTML,
      this.code,
      this.table,
      this.figure,
      this.attachment,
      this.tags,
      this.dateAndAuthor,
    ].reduce(
      (result, currentFunction) => currentFunction(snippet, result),
      this.createDivEmptyElement(),
    );
  };

  private wide = (snippet: Paragraph, element: Element) => {
    return [this.quote, this.comment, this.otherSubsnippet].map(f =>
      f(snippet, element),
    );
  };

  private paragraphToHTML = (snippet: Paragraph) => {
    this.subsnippetCounter = 0;
    const element = this.deep(snippet);
    this.appendSnippet(element, {'data-quote': 'remove-if-last'});
    if (snippet.subsnippets?.length && snippet.subsnippets?.length > 0) {
      snippet.subsnippets.map(s => {
        const subElement = this.deep(s);
        this.wide(s, subElement);
      });
    }
  };

  private addTitle = (titleName?: string) => {
    const title = this.document.createElement('h1');
    title.innerHTML = `${
      titleName ?? 'Scilog'
    }: ${new Date().toLocaleDateString(
      this.dateOptions.locales,
      omit(this.dateOptions.options, 'hour', 'minute', 'second'),
    )}`;
    this.body.append(title);
    const hr = this.document.createElement('hr');
    hr.setAttribute('style', 'border-top: 5px solid;');
    this.body.append(hr);
  };

  private code = (snippet: Paragraph, element: Element) => {
    const codeElements = element.querySelectorAll('[class^=language-]');
    if (codeElements.length === 0) return element;
    codeElements.forEach(codeElement => {
      LoadLanguages(codeElement?.className.replace('language-', ''));
      Prism.highlightElement(codeElement);
    });
    return element;
  };

  private table = (snippet: Paragraph, element: Element) => {
    const tableElements = element.querySelectorAll('table');
    if (tableElements.length === 0) return element;
    tableElements.forEach(tableElement => {
      let maxWidth = 0;
      tableElement.querySelectorAll('tr').forEach(row => {
        let totalWidth = 0;
        row
          .querySelectorAll('td')
          .forEach(column => (totalWidth += column.innerHTML.length));
        maxWidth = totalWidth > maxWidth ? totalWidth : maxWidth;
      });
      if (maxWidth < 500 / 10) return tableElement;
      tableElement.className = 'table-landscape';
      const parentElement = tableElement.parentElement;
      if (parentElement?.nextElementSibling?.innerHTML !== '&nbsp;')
        parentElement?.classList?.add('table-with-space');
      return tableElement;
    });
    return element;
  };

  private attachment = (snippet: Paragraph, element: Element) => {
    element.querySelectorAll('.fileLink').forEach(fileLinkElement => {
      const href = fileLinkElement.getAttribute('href');
      const downloadUrl = this.attachmentDownloadUrl(href, snippet.files);
      if (!downloadUrl) return;
      const attachment = fileLinkElement.textContent ?? '';
      const attachmentElement = this.document.createElement('fileLink');
      attachmentElement.innerHTML = `${this.attachmentsFolder}/${fileLinkElement.innerHTML}`;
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

  private countSnippets(linkType?: LinkType) {
    let counter: number | string = '';
    if (linkType === 'paragraph') {
      this.paragraphCounter += 1;
      counter = this.paragraphCounter;
    } else if (linkType === 'quote') counter = this.paragraphCounter;
    else {
      this.subsnippetCounter += 1;
      counter = `${this.paragraphCounter}.${this.subsnippetCounter}`;
    }
    return counter;
  }

  private createDocumentBody() {
    const dom = new JSDOM('<!DOCTYPE html>');
    this.document = dom.window.document;
    this.body = dom.window.document.body as HTMLBodyElement;
  }

  async exportToPdf(
    snippets: Paragraph[],
    exportPath: {exportFile: string; exportDir: string},
    authorizationHeader: {authorization?: string},
    title?: string,
  ) {
    this.authorizationHeader = authorizationHeader;
    const browser = await this.launchBrowser({
      executablePath: process.env.CHROME_BIN,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--no-zygote'],
    });
    const exportFile = exportPath.exportFile;
    const chunks = Math.ceil(snippets.length / this.batchSize);
    let renderTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      const pdfs = [...Array(chunks).keys()].map(async c => {
        this.createDocumentBody();
        const snippetChunk = snippets.slice(
          c * this.batchSize,
          (c + 1) * this.batchSize,
        );
        if (c === 0) this.addTitle(title);
        snippetChunk.map((s: Paragraph) => this.paragraphToHTML(s));
        await this.htmlToPDF(
          browser,
          `${exportFile}.${c}`,
          this.body.outerHTML,
        );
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
    await this.mergePDFs(chunks, exportFile);
    return this.zipAttachments(exportPath);
  }

  private async mergePDFs(chunks: number, exportFile: string) {
    const merger = new PDFMerger();
    for (let c = 0; c < chunks; c++) await merger.add(`${exportFile}.${c}`);
    await merger.save(exportFile);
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
    await page.setContent(htmlString);
    await page.addStyleTag({path: join(__dirname, 'pdf.css')});
    await page.addStyleTag({
      path: `${
        process.env.NODE_PATH ?? 'node_modules'
      }/prismjs/themes/prism.css`,
    });
    await page.emulateMediaType('print');
    await page.pdf({
      path: exportFile,
      margin: {top: '100px', right: '50px', bottom: '100px', left: '50px'},
      printBackground: true,
      format: 'A4',
      timeout: PDF_RENDER_TIMEOUT_MS,
    });
  }
}

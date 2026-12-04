import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { posix } from 'node:path';
import { promisify } from 'node:util';
import { test, expect, openTimeline } from './fixtures';

const exec = promisify(execFile);

async function readArchiveFile(command: 'tar' | 'unzip', archive: string, entry: string) {
  const args = command === 'tar' ? ['-xOzf', archive, entry] : ['-p', archive, entry];
  const { stdout } = await exec(command, args, { encoding: 'buffer' });
  return stdout;
}

for (const type of ['PDF', 'ELN'] as const) {
  test(`${type} export preserves entry text and attachment contents`, async ({
    page,
    context,
    book,
  }, testInfo) => {
    const text = `Exported experiment notes for ${type}: sample temperature 273 K.`;
    const filename = 'validation.txt';
    const content = Buffer.from(`Actual Docker GridFS attachment for ${type}\n`);
    await openTimeline(page, book);
    await page.locator('app-logbook-item .ck-editor__editable[contenteditable=true]').fill(text);
    const fileChooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Insert file', exact: true }).click();
    await (await fileChooser).setFiles({ name: filename, mimeType: 'text/plain', buffer: content });
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && response.url().endsWith('/basesnippets'),
    );
    await page
      .locator('app-logbook-item button')
      .filter({ has: page.locator('mat-icon', { hasText: /^send$/ }) })
      .click();
    expect((await saved).ok()).toBeTruthy();
    const snippet = page.locator('app-snippet').filter({ hasText: text });
    await expect(snippet).toBeVisible();
    const link = snippet.getByRole('link', { name: filename });
    await expect(link).toBeVisible();
    const fileDownloadPromise = context
      .waitForEvent('page')
      .then((popup) => popup.waitForEvent('download'));
    await link.click();
    const fileDownload = await fileDownloadPromise;
    expect(await readFile((await fileDownload.path())!)).toEqual(content);

    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: `Export to ${type}` }).click(),
    ]);
    const archive = (await download.path())!;
    if (type === 'PDF') {
      const { stdout } = await exec('tar', ['-tzf', archive]);
      const entries = stdout.trim().split('\n');
      const pdfs = entries.filter((entry) => entry.endsWith('.pdf'));
      expect(pdfs, 'PDF export includes exactly one PDF document').toHaveLength(1);
      expect(entries, 'PDF export includes the attachment').toContain(`attachments/${filename}`);
      expect(await readArchiveFile('tar', archive, `attachments/${filename}`)).toEqual(content);
      const pdfPath = testInfo.outputPath('export.pdf');
      await writeFile(pdfPath, await readArchiveFile('tar', archive, pdfs[0]));
      // Extract rendered text rather than looking for uncompressed strings in PDF bytes.
      const { stdout: pdfText } = await exec('pdftotext', [pdfPath, '-']);
      const normalizedText = pdfText.replace(/\s+/g, ' ');
      expect(normalizedText, 'PDF renders the saved entry text').toContain(text);
      expect(normalizedText, 'PDF renders the attachment link').toContain(filename);
    } else {
      const { stdout } = await exec('unzip', ['-Z1', archive]);
      const entries = stdout.trim().split('\n');
      const metadataEntries = entries.filter((entry) => entry.endsWith('ro-crate-metadata.json'));
      expect(metadataEntries, 'ELN includes exactly one RO-Crate metadata file').toHaveLength(1);
      const metadataPath = metadataEntries[0];
      const metadata = JSON.parse(
        (await readArchiveFile('unzip', archive, metadataPath)).toString(),
      );
      const messages = metadata['@graph'].filter((entity: { text?: string }) =>
        entity.text?.includes(text),
      );
      expect(messages, 'ELN includes the saved entry text').toHaveLength(1);
      const files = metadata['@graph'].filter(
        (entity: { '@type': string; name?: string }) =>
          entity['@type'] === 'File' && entity.name === filename,
      );
      expect(files, 'ELN describes the attachment').toHaveLength(1);
      const fileId = files[0]['@id'];
      expect(messages[0].hasPart, 'Exported entry references the attachment').toContainEqual({
        '@id': fileId,
      });
      const attachmentPath = posix.join(posix.dirname(metadataPath), decodeURIComponent(fileId));
      expect(entries, 'Referenced ELN attachment exists in the archive').toContain(attachmentPath);
      expect(await readArchiveFile('unzip', archive, attachmentPath)).toEqual(content);
    }
  });
}

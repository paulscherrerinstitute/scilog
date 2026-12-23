import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { test, expect, openTimeline } from './fixtures';

test('file upload/download and PDF/ELN exports use Docker storage and rendering', async ({
  page,
  context,
  book,
}) => {
  await openTimeline(page, book);
  await page.locator('app-logbook-item .ck-editor__editable').click();
  const fileChooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Insert file', exact: true }).click();
  const content = 'Actual Docker GridFS attachment\n';
  await (
    await fileChooser
  ).setFiles({ name: 'validation.txt', mimeType: 'text/plain', buffer: Buffer.from(content) });
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && response.url().endsWith('/basesnippets'),
  );
  await page
    .locator('app-logbook-item button')
    .filter({ has: page.locator('mat-icon', { hasText: /^send$/ }) })
    .click();
  expect((await saved).ok()).toBeTruthy();
  const link = page.locator('app-snippet').getByRole('link', { name: 'validation.txt' });
  await expect(link).toBeVisible();
  const fileDownloadPromise = context
    .waitForEvent('page')
    .then((popup) => popup.waitForEvent('download'));
  await link.click();
  const fileDownload = await fileDownloadPromise;
  expect(await readFile((await fileDownload.path())!, 'utf8')).toBe(content);
  for (const type of ['PDF', 'ELN']) {
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: `Export to ${type}` }).click(),
    ]);
    const bytes = await readFile((await download.path())!);
    expect(bytes.length).toBeGreaterThan(100);
    if (type === 'PDF') {
      // PDF exports containing attachments are packaged as a gzip-compressed tar.
      const pdf = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes;
      expect(pdf.includes(Buffer.from('%PDF-'))).toBe(true);
    } else {
      expect(bytes.subarray(0, 2).toString()).toBe('PK');
    }
  }
});

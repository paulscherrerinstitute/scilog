import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, expect, openTimeline, reloadTimeline, reloadTimelineForEdit } from './fixtures';
import { richTextEditor, entryCard, entryAction } from './rich-text-editor';

const attachments = [
  { name: 'notes.txt', content: 'Original beamline notes.\n' },
  { name: 'calibration.txt', content: 'Original detector calibration.\n' },
];
const addedAttachment = { name: 'analysis.txt', content: 'Analysis added during editing.\n' };

for (const resize of [false, true]) {
  test(`editing an entry preserves existing and new attachments (resize image=${resize})`, async ({
    page,
    context,
    book,
  }) => {
    await page.setViewportSize({ width: 1400, height: 1000 });
    await openTimeline(page, book);
    const timeline = page.locator('app-logbook-item');
    const editor = richTextEditor(timeline);
    const marker = `Attachment editing ${Date.now()}`;
    await editor.replaceText(marker);
    await editor.appendImage(join(__dirname, '../assets/attachment-edit.png'));
    await editor.appendFiles(
      attachments.map(({ name, content }) => ({
        name,
        mimeType: 'text/plain',
        buffer: Buffer.from(content),
      })),
    );
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && response.url().endsWith('/basesnippets'),
    );
    await timeline
      .locator('button')
      .filter({ has: page.locator('mat-icon', { hasText: /^send$/ }) })
      .click();
    const created = await saved;
    expect(created.ok(), await created.text()).toBeTruthy();
    const entry = await created.json();
    const beforeResponse = await book.api.get(`basesnippets/${entry.id}`);
    expect(beforeResponse.ok()).toBeTruthy();
    const before = await beforeResponse.json();
    expect(before.files).toHaveLength(3);
    const card = entryCard(page, entry.id);

    let imageWidth: string | undefined;
    for (let editNumber = 0; editNumber < 2; editNumber++) {
      if (resize && editNumber === 1) {
        // The edit can succeed even if its live update never reaches this tab.
        await page.addInitScript((id) => {
          window.WebSocket = class extends WebSocket {
            constructor(url: string | URL, protocols?: string | string[]) {
              super(url, protocols);
              this.addEventListener('message', (message) => {
                const event = JSON.parse(message.data).event;
                if (
                  event?.operationType === 'update' &&
                  event.documentKey._id === id &&
                  event.updateDescription.updatedFields.textcontent
                ) {
                  message.stopImmediatePropagation();
                  performance.mark('withheld-resize');
                }
              });
            }
          };
        }, entry.id);
      }
      await reloadTimelineForEdit(page);
      await entryAction(card, 'Edit');
      const dialog = page.getByRole('dialog');
      const edit = richTextEditor(dialog);
      await expect(edit.editable.locator('img')).toBeVisible();
      if (editNumber === 0) {
        if (resize) imageWidth = await edit.resizeImage(0.6);
        await edit.appendFiles({
          name: addedAttachment.name,
          mimeType: 'text/plain',
          buffer: Buffer.from(addedAttachment.content),
        });
      } else if (resize) {
        expect(
          await edit.editable
            .locator('figure.image')
            .evaluate((element: HTMLElement) => element.style.width),
        ).toBe(imageWidth);
        const previousWidth = imageWidth;
        imageWidth = await edit.resizeImage(0.6);
        expect(imageWidth).not.toBe(previousWidth);
      }
      const updated = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          response.url().endsWith(`/basesnippets/${entry.id}`),
      );
      const unlocked = page.waitForResponse(
        (response) =>
          response.request().method() === 'DELETE' &&
          response.url().endsWith(`/edits/paragraphs-to-delete/${entry.id}`),
      );
      await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
      const response = await updated;
      expect(response.ok(), `Saving the entry returned HTTP ${response.status()}`).toBeTruthy();
      await expect(dialog).toHaveCount(0);
      if (resize && editNumber === 1) {
        await page.waitForFunction(
          () => performance.getEntriesByName('withheld-resize').length > 0,
        );
      }
      if (imageWidth) {
        await expect
          .poll(() => card.locator('figure.image').evaluate((el: HTMLElement) => el.style.width))
          .toBe(imageWidth);
      }
      const release = await unlocked;
      expect(release.ok()).toBeTruthy();
      const locks = await book.api.get('basesnippets', {
        params: { filter: JSON.stringify({ where: { parentId: entry.id, snippetType: 'edit' } }) },
      });
      expect(locks.ok()).toBeTruthy();
      expect(await locks.json()).toEqual([]);
      const persistedResponse = await book.api.get(`basesnippets/${entry.id}`);
      expect(persistedResponse.ok()).toBeTruthy();
      const after = await persistedResponse.json();
      expect(after.files).toHaveLength(4);
      for (const file of before.files) expect(after.files).toContainEqual(file);
      expect(after.textcontent).toContain(marker);
      for (const file of after.files.filter((file) => file.fileExtension.startsWith('file/'))) {
        expect(after.textcontent).toContain(`href="file:${file.fileHash}"`);
      }
    }

    await reloadTimeline(page);
    for (const { name, content } of [...attachments, addedAttachment]) {
      const download = context.waitForEvent('page').then((popup) => popup.waitForEvent('download'));
      await card.getByRole('link', { name }).click();
      expect(await readFile((await (await download).path())!, 'utf8')).toBe(content);
    }
  });
}

test('direct photo uploads save intrinsic dimensions without an editor', async ({ page, book }) => {
  await openTimeline(page, book);
  await page.setViewportSize({ width: 390, height: 844 });
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && response.url().endsWith('/basesnippets'),
  );
  await page
    .locator('app-logbook-item .quick input[type=file]')
    .setInputFiles(join(__dirname, '../assets/attachment-edit.png'));
  const response = await saved;
  expect(response.ok()).toBeTruthy();
  const entry = await response.json();
  expect(entry.textcontent).toContain('width="1000"');
  expect(entry.textcontent).toContain('height="600"');
  expect(entry.files[0]).not.toHaveProperty('imageDimensions');
});

test('a table keeps its layout while a percentage-width image loads', async ({ page, book }) => {
  await openTimeline(page, book);
  let release: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/table-detector.svg', async (route) => {
    await pending;
    await route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"/>',
    });
  });

  const image = page.locator('app-snippet-content td img[src="/table-detector.svg"]');
  const geometry = () =>
    image.evaluate((img: HTMLImageElement) => {
      const cell = img.closest('td')!;
      return [img.width, img.height, cell.offsetWidth, cell.offsetHeight];
    });
  let before: number[];
  try {
    const response = await book.api.post('basesnippets', {
      data: {
        snippetType: 'paragraph',
        parentId: book.id,
        ownerGroup: 'admin',
        textcontent:
          '<figure class="table"><table><tbody><tr><td>' +
          '<img src="/table-detector.svg" width="400" height="200" style="width:80%">' +
          '</td><td>Detector</td></tr></tbody></table></figure>',
      },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    await expect(image).toBeVisible();
    await expect(image).toHaveJSProperty('complete', false);
    before = await geometry();
  } finally {
    release();
  }
  await expect(image).toHaveJSProperty('naturalWidth', 400);
  await expect(image).toHaveJSProperty('complete', true);
  expect(await geometry()).toEqual(before);
});

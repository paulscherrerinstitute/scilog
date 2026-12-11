import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, expect, openTimeline } from './fixtures';
import { richTextEditor, entryCard } from './rich-text-editor';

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
      await page.reload();
      await card.getByRole('button', { name: 'Entry actions' }).click();
      await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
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
      }
      const updated = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          response.url().endsWith(`/basesnippets/${entry.id}`),
      );
      const unlocked = page.waitForResponse((response) => {
        if (response.request().method() !== 'POST' || !response.url().endsWith('/basesnippets'))
          return false;
        const payload = response.request().postDataJSON();
        return payload.snippetType === 'edit' && payload.toDelete && payload.parentId === entry.id;
      });
      const lockDeleted = page.waitForResponse(
        (response) =>
          response.request().method() === 'DELETE' &&
          response.url().endsWith(`/edits/paragraphs-to-delete/${entry.id}`),
      );
      await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
      const response = await updated;
      expect(response.ok(), `Saving the entry returned HTTP ${response.status()}`).toBeTruthy();
      await expect(dialog).toHaveCount(0);
      // Let the dialog release its edit lock before the next reload cancels
      // those requests. WebKit reports cancelled cross-origin writes as errors.
      for (const cleanup of [await unlocked, await lockDeleted]) {
        expect(cleanup.ok(), `Edit-lock cleanup returned HTTP ${cleanup.status()}`).toBeTruthy();
        await cleanup.finished();
      }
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

    await page.reload();
    for (const { name, content } of [...attachments, addedAttachment]) {
      const download = context.waitForEvent('page').then((popup) => popup.waitForEvent('download'));
      await card.getByRole('link', { name }).click();
      expect(await readFile((await (await download).path())!, 'utf8')).toBe(content);
    }
  });
}

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { test, expect, openTimeline } from './fixtures';

const attachments = [
  { name: 'notes.txt', content: 'Original beamline notes.\n' },
  { name: 'calibration.txt', content: 'Original detector calibration.\n' },
];
const addedAttachment = { name: 'analysis.txt', content: 'Analysis added during editing.\n' };

type EditorElement = HTMLElement & {
  ckeditorInstance?: { editing: { view: { document: { isFocused: boolean } } } };
};

async function insertFiles(page: Page, scope: Locator, files: typeof attachments) {
  const chooser = page.waitForEvent('filechooser');
  await scope.getByRole('button', { name: 'Insert file', exact: true }).click();
  await (
    await chooser
  ).setFiles(
    files.map(({ name, content }) => ({
      name,
      mimeType: 'text/plain',
      buffer: Buffer.from(content),
    })),
  );
}

async function resizeImage(page: Page, editor: Locator) {
  await editor.locator('img').click();
  const handle = editor.locator('.ck-widget__resizer__handle-bottom-right');
  await handle.scrollIntoViewIfNeeded();
  await handle.hover();
  const start = (await handle.boundingBox())!;
  const image = (await editor.locator('img').boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(image.x + image.width * 0.6, image.y + image.height * 0.6, { steps: 20 });
  await page.mouse.up();
  await expect(editor.locator('figure.image')).toHaveAttribute('style', /width:/);
  return editor.locator('figure.image').evaluate((element: HTMLElement) => element.style.width);
}

for (const resize of [false, true]) {
  test(`editing an entry preserves existing and new attachments (resize image=${resize})`, async ({
    page,
    context,
    book,
  }) => {
    await page.setViewportSize({ width: 1400, height: 1000 });
    await openTimeline(page, book);
    const timeline = page.locator('app-logbook-item');
    const editor = timeline.locator('.ck-editor__editable[contenteditable=true]');
    const marker = `Attachment editing ${Date.now()}`;
    await editor.fill(marker);
    await editor.press('End');
    await editor.press('Enter');
    const imageChooser = page.waitForEvent('filechooser');
    await timeline.getByRole('button', { name: 'Upload image from computer', exact: true }).click();
    await (await imageChooser).setFiles(join(__dirname, '../assets/attachment-edit.png'));
    await expect(editor.locator('img')).toBeVisible();
    await editor.press('ControlOrMeta+End');
    await editor.press('Enter');
    await insertFiles(page, timeline, attachments);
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
    const card = page.locator('app-snippet').filter({ hasText: marker });

    let imageWidth: string | undefined;
    for (let editNumber = 0; editNumber < 2; editNumber++) {
      await page.reload();
      await card.getByRole('button', { name: 'Entry actions' }).click();
      await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
      const dialog = page.getByRole('dialog');
      const edit = dialog.locator('.ck-editor__editable');
      await expect(edit.locator('img')).toBeVisible();
      if (editNumber === 0) {
        if (resize) imageWidth = await resizeImage(page, edit);
        await edit.click();
        await expect
          .poll(() =>
            edit.evaluate(
              (element) =>
                (element as EditorElement).ckeditorInstance?.editing.view.document.isFocused ??
                false,
            ),
          )
          .toBe(true);
        await edit.press('ControlOrMeta+End');
        await expect
          .poll(() =>
            edit.evaluate((element) => {
              const selection = element.ownerDocument.getSelection();
              const anchor = selection?.anchorNode;
              if (!selection?.isCollapsed || !anchor || !element.contains(anchor)) return false;
              const remaining = element.ownerDocument.createRange();
              remaining.selectNodeContents(element);
              remaining.setStart(anchor, selection.anchorOffset);
              return remaining.toString() === '';
            }),
          )
          .toBe(true);
        await edit.press('Enter');
        await insertFiles(page, dialog, [addedAttachment]);
      } else if (resize) {
        expect(
          await edit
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
      await dialog.getByRole('button', { name: 'Done', exact: true }).click();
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

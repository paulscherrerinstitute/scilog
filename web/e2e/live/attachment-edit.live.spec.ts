import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  apiURL,
  test,
  expect,
  openTimeline,
  reloadTimeline,
  reloadTimelineForEdit,
} from './fixtures';
import { richTextEditor, entryCard, entryAction } from './rich-text-editor';

const attachments = [
  { name: 'notes.txt', content: 'Original beamline notes.\n' },
  { name: 'calibration.txt', content: 'Original detector calibration.\n' },
];
const addedAttachment = { name: 'analysis.txt', content: 'Analysis added during editing.\n' };

for (const style of ['block', 'resized', 'inline']) {
  const resize = style === 'resized';
  const imageCount = resize ? 1 : 2;
  test(`editing an entry preserves existing and new attachments (${style} image)`, async ({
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
    // Identical bytes share one upload, but each placement has its own fileHash.
    for (let i = 0; i < imageCount; i++) {
      await editor.appendImage(join(__dirname, '../assets/attachment-edit.png'));
      if (style === 'inline') {
        await editor.editable.locator('img').last().click();
        await page.getByRole('button', { name: 'In line', exact: true }).click();
        await expect(editor.editable.locator('p img')).toHaveCount(i + 1);
      }
    }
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
    expect(before.files).toHaveLength(attachments.length + imageCount);
    const images = before.files.filter((file) => file.fileExtension.startsWith('image/'));
    const hashes = images.map((file) => file.fileHash);
    expect(new Set(images.map((file) => file.fileId)).size).toBe(1);
    expect(new Set(hashes).size).toBe(imageCount);
    const card = entryCard(page, entry.id);

    let imageWidth: string | undefined;
    for (let editNumber = 0; editNumber < 2; editNumber++) {
      await reloadTimelineForEdit(page);
      await entryAction(card, 'Edit');
      const dialog = page.getByRole('dialog');
      const edit = richTextEditor(dialog);
      await expect(edit.editable.locator('img')).toHaveCount(imageCount);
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
      const unlocked = page.waitForResponse(
        (response) =>
          response.request().method() === 'DELETE' &&
          response.url().endsWith(`/edits/paragraphs-to-delete/${entry.id}`),
      );
      await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
      const response = await updated;
      expect(response.ok(), `Saving the entry returned HTTP ${response.status()}`).toBeTruthy();
      await expect(dialog).toHaveCount(0);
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
      expect(after.files).toHaveLength(before.files.length + 1);
      for (const file of before.files) expect(after.files).toContainEqual(file);
      expect(after.textcontent).toContain(marker);
      const titles = await page.evaluate((html: string) => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        return Array.from(doc.images, (img) => img.title);
      }, after.textcontent);
      expect(titles).toEqual(hashes);
      expect(after.textcontent).not.toContain('/images/');
      for (const file of after.files.filter((file) => file.fileExtension.startsWith('file/'))) {
        expect(after.textcontent).toContain(`href="file:${file.fileHash}"`);
      }
    }

    await reloadTimeline(page);
    await expect
      .poll(() =>
        card
          .locator(style === 'inline' ? 'p img' : 'figure.image img')
          .evaluateAll(
            (imgs: HTMLImageElement[]) => imgs.filter((img) => img.naturalWidth > 0).length,
          ),
      )
      .toBe(imageCount);
    for (const { name, content } of [...attachments, addedAttachment]) {
      const download = context.waitForEvent('page').then((popup) => popup.waitForEvent('download'));
      await card.getByRole('link', { name }).click();
      expect(await readFile((await (await download).path())!, 'utf8')).toBe(content);
    }
  });
}

test('a second logbook reader can download images and files added during an edit', async ({
  page,
  book,
  request,
}) => {
  // The editor is the fixture admin. A separate reader must pass ordinary file ACL checks.
  const email = `reader-${randomUUID()}@example.org`;
  const password = randomUUID();
  await expect(
    await book.api.post('users', { data: { email, password, roles: [email] } }),
  ).toBeOK();
  const login = await request.post(apiURL + 'users/login', {
    data: { principal: email, password },
  });
  await expect(login).toBeOK();
  const headers = { Authorization: `Bearer ${(await login.json()).token}` };
  const read = async (path: string) => {
    const response = await request.get(apiURL + path, { headers });
    await expect(response).toBeOK();
    return response;
  };
  await expect(
    await book.api.patch('logbooks/' + book.id, {
      data: { readACL: ['admin', email] },
    }),
  ).toBeOK();
  await read('logbooks/' + book.id);
  const created = await book.api.post('basesnippets', {
    data: {
      parentId: book.id,
      snippetType: 'paragraph',
      textcontent: '<p>Shared beamline notes</p>',
      tags: ['beamline'],
      dashboardName: 'Run notes',
      isPrivate: true,
    },
  });
  await expect(created).toBeOK();
  const { id } = await created.json();
  const before = await (await read('basesnippets/' + id)).json();

  await openTimeline(page, book);
  await entryAction(entryCard(page, id), 'Edit');
  const dialog = page.getByRole('dialog');
  const edit = richTextEditor(dialog);
  const image = join(__dirname, '../assets/attachment-edit.png');
  await edit.appendImage(image);
  await edit.appendFiles({
    name: addedAttachment.name,
    mimeType: 'text/plain',
    buffer: Buffer.from(addedAttachment.content),
  });
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  const after = await (await read('basesnippets/' + id)).json();
  for (const key of [
    'parentId',
    'createdAt',
    'createdBy',
    'defaultOrder',
    'expiresAt',
    'dashboardName',
    'tags',
    'isPrivate',
    'readACL',
    'updateACL',
    'adminACL',
  ]) {
    expect(after[key], key).toEqual(before[key]);
  }
  expect(after.files).toHaveLength(2);
  for (const file of after.files) {
    const path = 'filesnippet/' + file.fileId;
    const metadata = await (await read(path)).json();
    expect(metadata.readACL.sort()).toEqual([...before.readACL].sort());
    expect(metadata.isPrivate).toBe(true);
    const bytes = await (await read(path + '/files')).body();
    expect(bytes).toEqual(
      file.fileExtension.startsWith('image/')
        ? await readFile(image)
        : Buffer.from(addedAttachment.content),
    );
  }
});

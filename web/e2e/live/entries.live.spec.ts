import type { Page } from '@playwright/test';
import {
  test,
  expect,
  openTimeline,
  isBufferRequest,
  submitEntry,
  signInAsAdmin,
  reloadTimeline,
  reloadTimelineForEdit,
} from './fixtures';
import { richTextEditor, entryCard } from './rich-text-editor';

test('entry creation, live delivery to another browser, persistence, edit and deletion', async ({
  page,
  book,
}) => {
  await openTimeline(page, book);
  const observerContext = await book.newContext();
  await signInAsAdmin(observerContext, book.token);
  const observer = await observerContext.newPage();
  await openTimeline(observer, book);
  const message = `Live alignment ${Date.now()}`;
  const entry = await submitEntry(page, message);
  await expect(
    page.locator('app-snippet').filter({ has: page.getByText(message, { exact: true }) }),
    'Author sees entry before reload',
  ).toBeVisible();
  await expect(observer.getByText(message, { exact: true })).toBeVisible();
  await reloadTimelineForEdit(page);
  await expect(page.getByText(message, { exact: true })).toBeVisible();
  const card = entryCard(page, entry.id);
  await card.getByRole('button', { name: 'Entry actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const modified = `${message} corrected`;
  const editor = richTextEditor(dialog);
  await expect(editor.editable).toHaveText(message);
  await editor.replaceText(modified);
  const [saved] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' &&
        response.url().endsWith(`/basesnippets/${entry.id}`),
    ),
    dialog.getByRole('button', { name: 'Save changes', exact: true }).click(),
  ]);
  expect(saved.status()).toBe(204);
  expect(saved.request().postDataJSON()).toMatchObject({ textcontent: `<p>${modified}</p>` });
  await expect(observer.getByText(modified, { exact: true })).toBeVisible();
  const persisted = await book.api.get(`basesnippets/${entry.id}`, {
    params: { filter: JSON.stringify({ include: ['subsnippets'] }) },
  });
  expect(persisted.ok()).toBeTruthy();
  expect(await persisted.text()).toContain('corrected');
  const survivingEntry = `Surviving alignment ${Date.now()}`;
  await submitEntry(page, survivingEntry);
  await expect(observer.getByText(survivingEntry, { exact: true })).toBeVisible();
  await card.getByRole('button', { name: 'Entry actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Delete this entry?' })
    .getByRole('button', { name: 'Delete entry', exact: true })
    .click();
  await expect(observer.getByText(modified, { exact: true })).toHaveCount(0);
  await reloadTimeline(observer);
  await expect(observer.getByText(survivingEntry, { exact: true })).toBeVisible();
  await expect(observer.getByText(modified, { exact: true })).toHaveCount(0);
});

test('a reader can click Jump to the newest entry after scrolling away', async ({ page, book }) => {
  for (const textcontent of [
    '<p>Earlier measurement</p>'.repeat(80),
    '<p>Latest measurement</p>',
  ]) {
    await expect(
      await book.api.post('basesnippets', {
        data: { parentId: book.id, ownerGroup: 'admin', snippetType: 'paragraph', textcontent },
      }),
    ).toBeOK();
  }
  await openTimeline(page, book);
  const feed = page.locator('app-logbook-item');
  const latest = feed.getByText('Latest measurement', { exact: true });
  const jump = feed.getByRole('button', { name: 'Jump to the newest entry' });
  await expect(latest).toBeInViewport();
  const viewport = feed.locator('.logbook-content');
  await viewport.hover();
  await page.mouse.wheel(0, -900);
  await expect(jump).toBeVisible();
  await expect(latest).not.toBeInViewport();
  // Playwright returns from wheel() before the browser finishes scrolling.
  await expect
    .poll(() =>
      viewport.evaluate(async (element) => {
        const top = element.scrollTop;
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        return element.scrollTop === top;
      }),
    )
    .toBe(true);
  await jump.click();
  await expect(latest).toBeInViewport();
  await expect(jump).toBeHidden();
});

async function holdJoins(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const send = WebSocket.prototype.send;
    const pending: (() => void)[] = [];
    let released = false;
    window.addEventListener('release-test-join', () => {
      released = true;
      pending.splice(0).forEach((join) => join());
    });
    WebSocket.prototype.send = function (data) {
      if (!released && typeof data === 'string' && JSON.parse(data)?.type === 'subscribe') {
        pending.push(() => send.call(this, data));
      } else {
        send.call(this, data);
      }
    };
  });
}

test('an unchanged websocket join and an unrelated deletion keep the entry menu usable', async ({
  page,
  book,
}) => {
  const add = async (text: string): Promise<string> => {
    const response = await book.api.post('basesnippets', {
      data: {
        snippetType: 'paragraph',
        parentId: book.id,
        ownerGroup: 'admin',
        textcontent: '<p>' + text + '</p>',
        linkType: 'paragraph',
      },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).id;
  };
  const other = await add('Remove this entry');
  await add('Menu test');
  await holdJoins(page);
  await page.goto('/logbooks/' + book.id + '/dashboard');
  const card = page.locator('app-snippet').filter({ hasText: 'Menu test' });
  await card.getByRole('button', { name: 'Entry actions' }).click();
  const edit = page.getByRole('menuitem', { name: 'Edit', exact: true });
  await expect(edit).toBeVisible();
  const read = page.waitForEvent('requestfinished', isBufferRequest);
  await page.evaluate(() => window.dispatchEvent(new Event('release-test-join')));
  expect((await (await read).response())?.ok()).toBe(true);
  await expect(edit).toBeVisible();
  const removed = page.getByText('Remove this entry', { exact: true });
  await expect(removed).toBeVisible();
  await expect(await book.api.delete('basesnippets/' + other)).toBeOK();
  await expect(removed).toHaveCount(0);
  // A later delta must reach the feed before we exercise the original menu.
  await add('After join');
  await expect(page.getByText('After join', { exact: true })).toBeVisible();
  await expect(edit).toBeVisible();
  await edit.click();
  await expect(richTextEditor(page.getByRole('dialog')).editable).toHaveText('Menu test');
});

test('timeline readiness waits until the server processes its join', async ({ page, book }) => {
  let acknowledged = false;
  page.on('websocket', (socket) => {
    socket.on('framereceived', ({ payload }) => {
      if (
        JSON.parse(String(payload)).type === 'joined' &&
        JSON.parse(String(payload)).logbookId === book.id
      )
        acknowledged = true;
    });
  });
  await holdJoins(page);
  let ready = false;
  const opening = openTimeline(page, book).then(() => (ready = true));
  try {
    await expect(page.locator('.ck-editor__editable[contenteditable=true]')).toBeVisible();
    // Prove setup attempted a live probe while all joins were still blocked.
    await expect
      .poll(async () => {
        const response = await book.api.get('basesnippets', {
          params: { filter: JSON.stringify({ where: { parentId: book.id } }) },
        });
        expect(response.ok()).toBeTruthy();
        const entries = await response.json();
        return entries.some((entry: { textcontent?: string }) =>
          entry.textcontent?.startsWith('<p>Subscription readiness '),
        );
      })
      .toBe(true);
    expect(ready, 'Readiness cannot complete while joins are blocked').toBe(false);
    expect(acknowledged, 'The server cannot acknowledge a blocked join').toBe(false);
  } finally {
    await page.evaluate(() => window.dispatchEvent(new Event('release-test-join')));
    await opening;
  }
  expect(acknowledged, 'The server acknowledged the released join').toBe(true);
  const text = `Live entry after delayed join ${Date.now()}`;
  await submitEntry(page, text);
  await expect(page.getByText(text, { exact: true })).toBeVisible();
});

test('a comment stays attached to its entry after reload', async ({ page, book }) => {
  await openTimeline(page, book);
  const text = 'Alignment notes for the next shift';
  const entry = await submitEntry(page, text);
  const card = entryCard(page, entry.id);
  await card.getByRole('button', { name: 'Entry actions' }).click();
  await page.getByRole('menuitem', { name: 'Add comment' }).click();

  const dialog = page.getByRole('dialog', { name: 'Add comment' });
  const comment = 'Repeat the alignment after the energy change.';
  await richTextEditor(dialog).replaceText(comment);
  const [response] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && response.url().endsWith('/basesnippets'),
    ),
    dialog.getByRole('button', { name: 'Add comment', exact: true }).click(),
  ]);
  expect(response.ok(), await response.text()).toBeTruthy();
  expect(await response.json()).toMatchObject({ parentId: entry.id, linkType: 'comment' });
  await reloadTimeline(page);
  await expect(card.getByText(comment, { exact: true })).toBeVisible();
});

test('open logbook views receive only entries matching their filters', async ({ page, book }) => {
  const views = await book.api.get('views', {
    params: { filter: JSON.stringify({ where: { parentId: book.id } }) },
  });
  expect(views.ok()).toBeTruthy();
  const [view] = await views.json();
  const original = view.configuration.widgetConfig[0];
  view.configuration.widgetConfig.push({
    ...original,
    id: 'analysis',
    config: {
      ...original.config,
      general: { ...original.config.general, title: 'Analysis entries' },
      filter: { ...original.config.filter, tags: ['analysis'] },
    },
  });
  await expect(
    await book.api.patch(`views/${view.id}`, {
      data: { configuration: view.configuration },
    }),
  ).toBeOK();

  const allEntries = page.locator('app-logbook-item').first();
  await openTimeline(page, book, allEntries);
  const context = await book.newContext();
  await signInAsAdmin(context, book.token);
  const observer = await context.newPage();
  const analysis = observer.locator('app-logbook-item').nth(1);
  await openTimeline(observer, book, analysis, ['analysis']);

  for (const [tag, title] of [
    ['preparation', 'Sample prepared'],
    ['analysis', 'Analysis completed'],
  ]) {
    await expect(
      await book.api.post('basesnippets', {
        data: {
          snippetType: 'paragraph',
          parentId: book.id,
          ownerGroup: 'admin',
          textcontent: `<p>${title}</p>`,
          linkType: 'paragraph',
          tags: [tag],
        },
      }),
    ).toBeOK();
    await expect(allEntries.getByText(title, { exact: true })).toBeVisible();
  }
  await expect(analysis.getByText('Analysis completed', { exact: true })).toBeVisible();
  await expect(analysis.getByText('Sample prepared', { exact: true })).toHaveCount(0);
});

test('a competing heartbeat stops the edit until its owner releases it', async ({ page, book }) => {
  await openTimeline(page, book);
  const entry = await submitEntry(page, 'Initial alignment');
  await reloadTimelineForEdit(page);
  const mark = async (toDelete: boolean): Promise<void> => {
    const response = await book.api.post('basesnippets', {
      data: {
        parentId: entry.id,
        snippetType: 'edit',
        ownerGroup: 'admin',
        linkType: 'paragraph',
        toDelete,
      },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
  };
  let attempts = 0;
  let patches = 0;
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().endsWith('/basesnippets/' + entry.id))
      patches++;
  });
  await page.route('**/basesnippets', async (route) => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    const body = request.postDataJSON();
    if (body.snippetType !== 'edit' || body.toDelete || body.parentId !== entry.id)
      return route.continue();
    // Force reacquisition on Save, then let another editor acquire before the verification GET.
    if (++attempts === 1) return route.fulfill({ status: 503, json: {} });
    if (attempts !== 2) return route.continue();
    const response = await route.fetch();
    expect(response.ok()).toBeTruthy();
    await mark(false);
    await route.fulfill({ response });
  });
  await entryCard(page, entry.id).getByRole('button', { name: 'Entry actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const editor = richTextEditor(dialog);
  await expect(editor.editable).toHaveText('Initial alignment');
  await editor.replaceText('Retained draft');
  const save = dialog.getByRole('button', { name: 'Save changes', exact: true });
  const saveAndCheckLock = async () => {
    const recheck = page.waitForResponse(
      (response) =>
        attempts === 2 &&
        response.request().method() === 'GET' &&
        new URL(response.url()).pathname.endsWith('/basesnippets/' + entry.id),
    );
    await save.click();
    const response = await recheck;
    expect(response.ok()).toBeTruthy();
    await response.finished();
    await expect(editor.editable).toHaveText('Retained draft');
  };
  await saveAndCheckLock();
  expect(attempts).toBe(2);
  expect(patches).toBe(0);
  await saveAndCheckLock();
  expect(attempts).toBe(2);
  expect(patches).toBe(0);

  // The legacy API releases in two steps. Cleanup deletes every marker on the entry.
  const cleanup = page.waitForResponse(
    (response) =>
      response.request().method() === 'DELETE' &&
      response.url().endsWith(`/edits/paragraphs-to-delete/${entry.id}`),
  );
  await mark(true);
  expect((await cleanup).status()).toBe(204);
  expect(patches).toBe(0);
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(attempts).toBe(3);
  expect(patches).toBe(1);
  const persisted = await book.api.get('basesnippets/' + entry.id);
  expect((await persisted.json()).textcontent).toContain('Retained draft');
});

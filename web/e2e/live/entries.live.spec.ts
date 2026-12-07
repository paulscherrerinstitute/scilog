import { test, expect, openTimeline, submitEntry, signInAsAdmin, reloadTimeline } from './fixtures';

type EditorElement = HTMLElement & {
  ckeditorInstance?: {
    editing: { view: { document: { isFocused: boolean } } };
    getData(): string;
  };
};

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
  await reloadTimeline(page);
  await expect(page.getByText(message, { exact: true })).toBeVisible();
  const card = page
    .locator('app-snippet')
    .filter({ has: page.getByText(message, { exact: true }) });
  await card.getByRole('button', { name: 'Entry actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const modified = `${message} corrected`;
  const editor = dialog.locator('.ck-editor__editable');
  await expect(editor).toHaveText(message);
  await editor.click();
  await expect
    .poll(
      () =>
        editor.evaluate(
          (element) =>
            (element as EditorElement).ckeditorInstance?.editing.view.document.isFocused ?? false,
        ),
      { message: 'Editor focus is synchronized' },
    )
    .toBe(true);
  await editor.press('ControlOrMeta+A');
  await expect
    .poll(
      () =>
        editor.evaluate((element) => {
          const selection = element.ownerDocument.getSelection();
          return selection &&
            element.contains(selection.anchorNode) &&
            element.contains(selection.focusNode)
            ? selection.toString()
            : null;
        }),
      { message: 'The entire original entry is selected in the editor' },
    )
    .toBe(message);
  await editor.pressSequentially(modified);
  await expect(editor).toHaveText(modified);
  await expect
    .poll(
      () => editor.evaluate((element) => (element as EditorElement).ckeditorInstance?.getData()),
      { message: 'The editor model contains exactly the replacement text' },
    )
    .toBe(`<p>${modified}</p>`);
  const [saved] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' &&
        response.url().endsWith(`/basesnippets/${entry.id}`),
    ),
    dialog.getByRole('button', { name: 'Done', exact: true }).click(),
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
  await page
    .locator('app-snippet')
    .filter({ has: page.getByText(modified, { exact: true }) })
    .getByRole('button', { name: 'Entry actions' })
    .click();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  await expect(observer.getByText(modified, { exact: true })).toHaveCount(0);
  await reloadTimeline(observer);
  await expect(observer.getByText(survivingEntry, { exact: true })).toBeVisible();
  await expect(observer.getByText(modified, { exact: true })).toHaveCount(0);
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
  const card = page.locator('app-snippet').filter({ has: page.getByText(text, { exact: true }) });
  await card.getByRole('button', { name: 'Entry actions' }).click();
  await page.getByRole('menuitem', { name: 'Add comment' }).click();

  const dialog = page.getByRole('dialog', { name: 'Add comment' });
  const comment = 'Repeat the alignment after the energy change.';
  await dialog.locator('.ck-editor__editable').fill(comment);
  const [response] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && response.url().endsWith('/basesnippets'),
    ),
    dialog.getByRole('button', { name: 'Add', exact: true }).click(),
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
    y: 4,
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

  await openTimeline(page, book);
  const context = await book.newContext();
  await signInAsAdmin(context, book.token);
  const observer = await context.newPage();
  await openTimeline(observer, book, 2, ['analysis']);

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
    await expect(page.getByText(title, { exact: true })).toBeVisible();
  }
  await expect(observer.getByText('Analysis completed', { exact: true })).toBeVisible();
  await expect(observer.getByText('Sample prepared', { exact: true })).toHaveCount(0);
});

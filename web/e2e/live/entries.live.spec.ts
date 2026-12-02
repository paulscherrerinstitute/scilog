import { test, expect, openTimeline, submitEntry, signInAsAdmin } from './fixtures';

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
  await page.reload();
  await expect(page.getByText(message, { exact: true })).toBeVisible();
  const card = page
    .locator('app-snippet')
    .filter({ has: page.getByText(message, { exact: true }) });
  await card.getByRole('button', { name: 'Entry actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const modified = `${message} corrected`;
  await dialog.locator('.ck-editor__editable').fill(modified);
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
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
  await observer.reload();
  await expect(observer.getByText(survivingEntry, { exact: true })).toBeVisible();
  await expect(observer.getByText(modified, { exact: true })).toHaveCount(0);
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
  await page.reload();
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
  await observer.goto(`/logbooks/${book.id}/dashboard-item?id=2`);
  await expect(observer.locator('.ck-editor__editable')).toBeVisible();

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

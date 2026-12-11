import type { Page, Request } from '@playwright/test';
import { test, expect, apiURL, submitEntry, type LiveBook } from './fixtures';

async function testLocation(book: LiveBook) {
  const locations = await book.api.get('locations', {
    params: { filter: JSON.stringify({ where: { name: 'test' } }) },
  });
  const [location] = await locations.json();
  return location as { id: string; ownerGroup: string };
}

async function anotherLogbook(book: LiveBook, name: string) {
  const { id } = await testLocation(book);
  const created = await book.api.post('logbooks', {
    data: { name, location: id, ownerGroup: 'admin', accessGroups: [], description: 'Views test' },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  return (await created.json()).id as string;
}

async function addView(book: LiveBook, view: Record<string, unknown>) {
  const created = await book.api.post('views', {
    data: { ownerGroup: 'admin', configuration: { isTemplate: false, widgetConfig: [] }, ...view },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  return (await created.json()).id as string;
}

async function nameOf(book: LiveBook) {
  return (await (await book.api.get(`logbooks/${book.id}`)).json()).name as string;
}

const openLogbook = (page: Page, name: string) =>
  page.locator('.cover__title').filter({ hasText: name }).click();

async function changeLogbook(page: Page, name: string) {
  await page.getByRole('link', { name: 'Logbooks', exact: true }).click();
  await openLogbook(page, name);
}

async function openViewSettings(page: Page) {
  await page.getByRole('button', { name: 'Views', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save or edit views' }).click();
  return page.getByRole('dialog');
}

async function offeredViews(page: Page) {
  await page.getByRole('button', { name: 'Views', exact: true }).click();
  await expect(page.getByRole('menuitemradio').first()).toBeVisible();
  const names = await page.getByRole('menuitemradio').locator('span span').allInnerTexts();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  return names.map((name) => name.trim());
}

test('a view of the location is still offered in its other logbooks after a rename', async ({
  page,
  book,
}) => {
  const stamp = Date.now();
  const location = await testLocation(book);
  const view = await addView(book, {
    name: `Shift ${stamp}`,
    location: location.id,
    ownerGroup: location.ownerGroup,
    parentId: location.id,
  });
  const other = await anotherLogbook(book, `Views ${stamp}`);
  page.on('dialog', (dialog) => void dialog.accept());
  try {
    await page.goto(`/logbooks/${book.id}/dashboard`);
    await expect(page.getByPlaceholder('Add task')).toBeVisible();
    const settings = await openViewSettings(page);
    await settings.getByRole('tab', { name: 'Edit a view' }).click();
    await settings.getByRole('combobox', { name: 'View to edit' }).click();
    await page.getByRole('option', { name: `Shift ${stamp}` }).click();
    await settings.getByRole('textbox', { name: 'Name' }).fill(`Night ${stamp}`);
    await settings.getByRole('button', { name: 'Save changes' }).click();
    await expect(settings.getByText('Changes saved')).toBeVisible();

    const stored = await (await book.api.get(`views/${view}`)).json();
    expect(stored).toMatchObject({ name: `Night ${stamp}`, parentId: location.id });
    await settings.getByRole('button', { name: 'Close settings' }).click();
    await changeLogbook(page, `Views ${stamp}`);
    await expect(page).toHaveURL(new RegExp(`/logbooks/${other}/dashboard`));
    expect(await offeredViews(page)).toContain(`Night ${stamp}`);
  } finally {
    await expect(await book.api.delete(`views/${view}`)).toBeOK();
    await expect(await book.api.delete(`logbooks/${other}`)).toBeOK();
  }
});

test('a view that is saved late is offered only in its own logbook', async ({ page, book }) => {
  const stamp = Date.now();
  const other = await anotherLogbook(book, `Views ${stamp}`);
  page.on('dialog', (dialog) => void dialog.accept());
  let answer: () => void;
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(`${apiURL}views`, async (route) => {
    if (route.request().method() === 'POST') await held;
    await route.continue();
  });
  try {
    await page.goto(`/logbooks/${book.id}/dashboard`);
    await expect(page.getByPlaceholder('Add task')).toBeVisible();
    const settings = await openViewSettings(page);
    const name = settings.getByRole('textbox', { name: 'Name' }).first();
    await expect(name).not.toHaveValue('');
    await name.fill(`Late ${stamp}`);
    await settings.getByRole('button', { name: 'Save view' }).click();
    await settings.getByRole('button', { name: 'Close settings' }).click();
    await changeLogbook(page, `Views ${stamp}`);
    await expect(page).toHaveURL(new RegExp(`/logbooks/${other}/dashboard`));
    await expect(page.getByPlaceholder('Add task')).toBeVisible();

    const saved = page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url() === `${apiURL}views`,
    );
    answer!();
    expect((await saved).ok()).toBeTruthy();
    expect(await offeredViews(page)).not.toContain(`Late ${stamp}`);

    await changeLogbook(page, await nameOf(book));
    await expect(page).toHaveURL(new RegExp(`/logbooks/${book.id}/dashboard`));
    await expect(page.getByPlaceholder('Add task')).toBeVisible();
    expect(await offeredViews(page)).toContain(`Late ${stamp}`);
  } finally {
    await expect(await book.api.delete(`logbooks/${other}`)).toBeOK();
  }
});

async function addSnippet(book: LiveBook, parentId: string, snippet: Record<string, unknown>) {
  const created = await book.api.post('basesnippets', {
    data: { parentId, ownerGroup: 'admin', ...snippet },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
}

// Keeps back what the server answers about one logbook until it is released.
async function holdAnswersAbout(page: Page, id: string) {
  const held: Request[] = [];
  let open: () => void;
  const released = new Promise<void>((resolve) => (open = resolve));
  await page.route(
    (url) => url.href.startsWith(apiURL) && decodeURIComponent(url.href).includes(id),
    async (route) => {
      if (route.request().method() === 'GET') {
        held.push(route.request());
        await released;
      }
      await route.continue();
    },
  );
  const release = async () => {
    open();
    await Promise.all(held.map(async (request) => (await request.response())?.finished()));
  };
  return { held, release };
}

async function twoLogbooks(book: LiveBook, page: Page) {
  const name = await nameOf(book);
  const otherName = `Views ${Date.now()}`;
  const other = await anotherLogbook(book, otherName);
  await addView(book, { name: 'View of the first', parentId: book.id });
  for (const [parentId, which] of [
    [book.id, 'first'],
    [other, 'second'],
  ]) {
    await addSnippet(book, parentId, {
      snippetType: 'paragraph',
      linkType: 'paragraph',
      textcontent: `<p>Entry of the ${which}</p>`,
    });
    await addSnippet(book, parentId, { snippetType: 'task', content: `Task of the ${which}` });
  }
  const entry = (which: string) => page.getByText(`Entry of the ${which}`, { exact: true });
  const task = (which: string) => page.getByText(`Task of the ${which}`, { exact: true });
  return { name, other, otherName, entry, task };
}

for (const { start, order } of [
  { start: 'its card', order: 'before' },
  { start: 'its card', order: 'after' },
  { start: 'its address', order: 'after' },
]) {
  test(`a logbook opened right after one left by ${start} shows only its own, answered ${order} it`, async ({
    page,
    book,
  }) => {
    const { name, other, otherName, entry, task } = await twoLogbooks(book, page);
    page.on('dialog', (dialog) => void dialog.accept());
    const first = await holdAnswersAbout(page, book.id);
    const second = await holdAnswersAbout(page, other);
    try {
      if (start === 'its card') {
        await page.goto('/overview');
        await openLogbook(page, name);
      } else {
        await page.goto(`/logbooks/${book.id}/dashboard`);
      }
      await expect.poll(() => first.held.length).toBeGreaterThan(0);
      await changeLogbook(page, otherName);
      await expect.poll(() => second.held.length).toBeGreaterThan(0);
      if (order === 'before') await first.release();
      await second.release();
      await expect(entry('second')).toBeVisible();
      if (order === 'after') await first.release();

      const sent = await submitEntry(page, 'Entry written after that');
      expect(sent.parentId).toBe(other);
      await expect(page.getByText('Entry written after that', { exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: otherName })).toBeVisible();
      await expect(task('second')).toBeVisible();
      await expect(entry('first')).toHaveCount(0);
      await expect(task('first')).toHaveCount(0);
      expect(await offeredViews(page)).not.toContain('View of the first');
    } finally {
      await expect(await book.api.delete(`logbooks/${other}`)).toBeOK();
    }
  });
}

test('two steps back in the history show the logbook of that address, nothing of the other', async ({
  page,
  book,
}) => {
  const { name, other, otherName, entry, task } = await twoLogbooks(book, page);
  page.on('dialog', (dialog) => void dialog.accept());
  try {
    await page.goto('/overview');
    await openLogbook(page, name);
    await expect(entry('first')).toBeVisible();
    await changeLogbook(page, otherName);
    await expect(entry('second')).toBeVisible();

    const first = await holdAnswersAbout(page, book.id);
    await page.evaluate(() => history.go(-2));
    await expect(page).toHaveURL(new RegExp(`/logbooks/${book.id}/dashboard`));
    await expect(entry('second')).toHaveCount(0);
    await first.release();
    await expect(entry('first')).toBeVisible();
    await expect(task('first')).toBeVisible();
    await expect(page.getByRole('heading', { name })).toBeVisible();
    const sent = await submitEntry(page, 'Entry written after that');
    expect(sent.parentId).toBe(book.id);
    await expect(page.getByText('Entry written after that', { exact: true })).toBeVisible();
    await expect(entry('second')).toHaveCount(0);
    expect(await offeredViews(page)).toContain('View of the first');
  } finally {
    await expect(await book.api.delete(`logbooks/${other}`)).toBeOK();
  }
});

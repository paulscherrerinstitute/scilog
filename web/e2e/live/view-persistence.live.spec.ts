import type { Page } from '@playwright/test';
import { apiURL, expect, reloadTimeline, test, type LiveBook } from './fixtures';

test('a later layout save recovers from a failed write and survives a reload', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await expect(page.getByPlaceholder('Add task')).toBeVisible();
  const failed = page.waitForResponse((response) => response.status() === 503);
  await page.route(`${apiURL}views/*`, (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.getByRole('button', { name: 'Edit dashboard' }).click();
  await page.getByRole('button', { name: 'Remove widget' }).last().click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await failed;
  await page.getByRole('button', { name: 'Edit dashboard' }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect
    .poll(async () => (await storedViews(book))[0].configuration.widgetConfig.length)
    .toBe(1);
  await reloadTimeline(page);
  await expect(page.locator('gridster-item')).toHaveCount(1);
});

test('creating and renaming a saved view updates the menu without changing the open view', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await expect(page.getByPlaceholder('Add task')).toBeVisible();
  const menu = page.getByRole('button', { name: 'Views', exact: true });
  await menu.click();
  await page.getByRole('menuitem', { name: 'Save or edit views' }).click();
  const dialog = page.getByRole('dialog');
  const name = dialog.getByRole('textbox', { name: 'Name', exact: true });
  await expect(name).not.toHaveValue('');
  await name.fill('Shift');
  await name.press('Enter');
  await dialog.getByRole('button', { name: 'Save view' }).click();
  await expect(dialog.getByText('View saved')).toBeVisible();
  await expect(name).toHaveValue('');
  await expect(dialog.locator('mat-error')).toHaveCount(0);
  await dialog.getByRole('tab', { name: 'Edit a view' }).click();
  await dialog.getByRole('combobox', { name: 'View to edit' }).click();
  await page.getByRole('option', { name: 'Shift', exact: true }).click();
  const personal = (await storedViews(book)).find((v) => v.name.endsWith('_personal'));
  const save = dialog.getByRole('button', { name: 'Save changes' });
  await name.fill(personal.name);
  await expect(save).toBeEnabled();
  await name.fill('Night shift');
  const patch = page.waitForRequest((r) => r.method() === 'PATCH' && r.url().includes('/views/'));
  await save.click();
  expect((await patch).postDataJSON()).not.toHaveProperty('configuration');
  await expect(dialog.getByText('Changes saved')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close settings' }).click();
  await menu.click();
  await expect(page.getByRole('menuitemradio', { name: 'Night shift' })).toBeVisible();
  await expect(page.getByRole('menuitemradio', { name: /_personal$/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('rapid dashboard edits persist the last layout without sending intermediate layouts', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await expect(page.getByPlaceholder('Add task')).toBeVisible();
  const sizes: number[] = [];
  let release: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`${apiURL}views/*`, async (route) => {
    const request = route.request();
    if (request.method() === 'PATCH') {
      sizes.push(request.postDataJSON().configuration.widgetConfig.length);
      if (sizes.length === 1) await held;
    }
    await route.continue();
  });
  try {
    for (const count of [3, 4, 5]) {
      await page.getByRole('button', { name: 'Edit dashboard' }).click();
      await page.getByRole('button', { name: 'Add widget' }).click();
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(page.locator('gridster-item')).toHaveCount(count);
      if (count === 3) await expect.poll(() => sizes).toEqual([3]);
    }
    expect(sizes).toEqual([3]);
  } finally {
    release();
  }
  await expect
    .poll(async () => (await storedViews(book))[0].configuration.widgetConfig.length)
    .toBe(5);
  expect(sizes).toEqual([3, 5]);
});

async function storedViews(book: LiveBook) {
  const response = await book.api.get('views', {
    params: { filter: JSON.stringify({ where: { parentId: book.id } }) },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as Array<{
    id: string;
    name: string;
    ownerGroup: string;
    configuration: { widgetConfig: unknown[] };
  }>;
}

async function editDashboard(page: Page, remove = false) {
  await page.getByRole('button', { name: 'Edit dashboard' }).click();
  if (remove) await page.getByRole('button', { name: 'Remove widget' }).last().click();
  else await page.getByRole('button', { name: 'Add widget' }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
}

test('a layout changed before the profile arrives goes to the existing personal view', async ({
  page,
  book,
}) => {
  const [personal] = await storedViews(book);
  let release: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(apiURL + 'users/me', async (route) => {
    await held;
    await route.continue();
  });
  const writes: string[] = [];
  page.on('request', (r) => {
    if (r.url().startsWith(apiURL + 'views') && ['POST', 'PATCH'].includes(r.method()))
      writes.push(r.url());
  });
  try {
    await page.goto('/logbooks/' + book.id + '/dashboard');
    await expect(page.getByPlaceholder('Add task')).toBeVisible();
    await editDashboard(page);
    await expect(page.locator('gridster-item')).toHaveCount(3);
    expect(writes).toEqual([]);
    await page.getByRole('button', { name: 'Views', exact: true }).click();
    await expect(page.getByRole('menuitemradio')).toHaveCount(1);
    const option = page.getByRole('menuitemradio', { name: personal.name });
    await expect(option).toBeVisible();
    await expect(option).toBeEnabled();
    await page.keyboard.press('Escape');
  } finally {
    release();
  }
  await expect
    .poll(async () => (await storedViews(book))[0].configuration.widgetConfig.length)
    .toBe(3);
  expect(writes).toEqual([apiURL + 'views/' + personal.id]);
});

test('a named save with a lost response recovers the existing view before retry', async ({
  page,
  book,
}) => {
  await page.goto('/logbooks/' + book.id + '/dashboard');
  await expect(page.getByPlaceholder('Add task')).toBeVisible();
  await page.getByRole('button', { name: 'Views', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save or edit views' }).click();
  const dialog = page.getByRole('dialog');
  const name = dialog.getByRole('textbox', { name: 'Name', exact: true });
  await expect(name).not.toHaveValue('');
  await name.fill('Shift');
  await name.press('Enter');
  await page.route(
    apiURL + 'views',
    async (route) => {
      await expect(await route.fetch()).toBeOK();
      await route.abort('failed');
    },
    { times: 1 },
  );
  const save = dialog.getByRole('button', { name: 'Save view' });
  const failed = page.waitForEvent('requestfailed', (r) => r.url() === apiURL + 'views');
  await save.click();
  await failed;
  await expect(name).toHaveValue('Shift');
  const committed = (await storedViews(book)).filter((view) => view.name === 'Shift');
  expect(committed).toHaveLength(1);
  await save.click();
  await expect(dialog.getByText('A view with this name already exists.')).toBeVisible();
  await expect(save).toBeEnabled();
  expect((await storedViews(book)).filter((view) => view.name === 'Shift')).toEqual(committed);
});

test('retry after losing a successful creation response reuses the server ID', async ({
  page,
  book,
}) => {
  const [initial] = await storedViews(book);
  await expect(await book.api.delete('views/' + initial.id)).toBeOK();
  await page.goto('/logbooks/' + book.id + '/dashboard');
  await expect(page.getByPlaceholder('Add task')).toBeVisible();
  await page.route(
    apiURL + 'views',
    async (route) => {
      const response = await route.fetch();
      await expect(response).toBeOK();
      await route.abort('failed');
    },
    { times: 1 },
  );
  const failed = page.waitForEvent('requestfailed', (r) => r.url() === apiURL + 'views');
  await editDashboard(page);
  await failed;
  await expect.poll(async () => (await storedViews(book)).length).toBe(1);
  const committed = await storedViews(book);
  expect(committed).toHaveLength(1);
  const write = page.waitForResponse(
    (r) => r.url().startsWith(apiURL + 'views') && ['POST', 'PATCH'].includes(r.request().method()),
  );
  await editDashboard(page);
  const response = await write;
  expect(response.ok()).toBeTruthy();
  expect(response.request().method()).toBe('PATCH');
  expect(response.url()).toBe(apiURL + 'views/' + committed[0].id);
  expect((await storedViews(book)).map((v) => v.id)).toEqual([committed[0].id]);
});

test('removing a feed leaves no tag editor reading a missing widget', async ({ page, book }) => {
  const [personal] = await storedViews(book);
  personal.configuration.widgetConfig.reverse();
  await expect(
    await book.api.patch('views/' + personal.id, {
      data: { configuration: personal.configuration },
    }),
  ).toBeOK();
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && msg.text().includes('TypeError')) errors.push(msg.text());
  });
  await page.goto('/logbooks/' + book.id + '/dashboard');
  await expect(page.locator('app-tag-editor').first()).toBeVisible();
  await editDashboard(page, true);
  await expect(page.locator('app-tag-editor')).toHaveCount(0);
  await expect
    .poll(async () => (await storedViews(book))[0].configuration.widgetConfig.length)
    .toBe(1);
  expect(errors).toEqual([]);
});

test('dashboard editing opens directly with a task draft', async ({ page, book }) => {
  await page.goto('/logbooks/' + book.id + '/dashboard');
  const input = page.getByPlaceholder('Add task');
  await input.fill('Unsent task');
  await page.getByRole('button', { name: 'Edit dashboard' }).click();
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeVisible();
});

test('a failed view load recovers on reload', async ({ page, book }) => {
  await page.route(apiURL + 'views?*', async (route) => {
    const filter = JSON.parse(new URL(route.request().url()).searchParams.get('filter')!);
    if (filter.where.parentId === book.id) {
      await route.fulfill({ status: 503 });
    } else await route.continue();
  });
  const failure = page.waitForResponse(
    (r) => r.status() === 503 && r.url().startsWith(apiURL + 'views'),
  );
  await page.goto('/logbooks/' + book.id + '/dashboard');
  await failure;
  const edit = page.getByRole('button', { name: 'Edit dashboard' });
  await expect(edit).toBeVisible();
  await page.keyboard.press('Control+Shift+d');
  await expect(page.locator('gridster-item')).toHaveCount(0);
  await page.unroute(apiURL + 'views?*');
  await page.reload();
  await expect(page.getByPlaceholder('Add task')).toBeVisible();
  await expect(edit).toBeVisible();
  await expect(page.locator('gridster-item')).toHaveCount(2);
});

test('reopening settings and changing the dashboard cannot alter a pending named save', async ({
  page,
  book,
}) => {
  const [personal] = await storedViews(book);
  const response = await book.api.post('views', {
    data: {
      name: 'Shift',
      ownerGroup: personal.ownerGroup,
      parentId: book.id,
      configuration: {
        ...personal.configuration,
        widgetConfig: personal.configuration.widgetConfig.slice(0, 1),
      },
    },
  });
  expect(response.ok()).toBeTruthy();
  const { id } = await response.json();
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await expect(page.locator('gridster-item')).toHaveCount(2);
  const menu = page.getByRole('button', { name: 'Views', exact: true });
  const dialog = page.getByRole('dialog');
  const close = dialog.getByRole('button', { name: 'Close settings' });
  const openEditor = async (): Promise<void> => {
    await menu.click();
    await page.getByRole('menuitem', { name: 'Save or edit views' }).click();
    await dialog.getByRole('tab', { name: 'Edit a view' }).click();
    await dialog.getByRole('combobox', { name: 'View to edit' }).click();
  };
  await openEditor();
  await page.getByRole('option', { name: 'Shift', exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Night');
  await dialog.getByText('Replace its layout with the current dashboard').click();
  let release: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    apiURL + 'views/' + id,
    async (route) => {
      const committed = await route.fetch();
      await held;
      await route.fulfill({ response: committed });
    },
    { times: 1 },
  );
  try {
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect
      .poll(async () => (await storedViews(book)).find((v) => v.id === id)?.name)
      .toBe('Night');
    await close.click();
    await openEditor();
    await expect(page.getByRole('option', { name: 'Shift', exact: true })).toBeEnabled();
    await page.keyboard.press('Escape');
    await close.click();
    await editDashboard(page, true);
    await expect(page.locator('gridster-item')).toHaveCount(1);
  } finally {
    release();
  }
  await menu.click();
  await page.getByRole('menuitemradio', { name: 'Night' }).click();
  await expect(page.locator('gridster-item')).toHaveCount(2);
  expect(
    (await storedViews(book)).find((v) => v.id === id).configuration.widgetConfig,
  ).toHaveLength(2);
});

import type { Page } from '@playwright/test';
import { test, expect, type LiveBook } from './fixtures';

async function addLogbook(book: LiveBook, name: string, description = 'Overview browser test') {
  const locations = await book.api.get('locations', {
    params: { filter: JSON.stringify({ where: { name: 'test' } }) },
  });
  const [location] = await locations.json();
  const created = await book.api.post('logbooks', {
    data: {
      name,
      location: location.id,
      ownerGroup: 'admin',
      accessGroups: [],
      description,
    },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  return (await created.json()).id as string;
}

async function removeLogbooks(book: LiveBook, ids: string[]) {
  for (const id of ids) {
    const removed = await book.api.delete(`logbooks/${id}`);
    expect([200, 204, 404]).toContain(removed.status());
  }
}

const card = (page: Page, name: string) => page.locator('.cover__title').filter({ hasText: name });

test('the overview searches while typing and starts without the search of an earlier visit', async ({
  page,
  book,
}) => {
  const stamp = `${Date.now()}`;
  const ids = [
    await addLogbook(book, `Overview ${stamp} alpha`),
    await addLogbook(book, `Overview ${stamp} beta`),
  ];
  try {
    await page.goto('/overview');
    const search = page.getByRole('searchbox', { name: 'Search logbooks' });
    await expect(card(page, `${stamp} alpha`)).toBeVisible();
    await expect(card(page, `${stamp} beta`)).toBeVisible();

    await search.pressSequentially(`${stamp} alp`);
    await expect(card(page, `${stamp} beta`)).toHaveCount(0);
    await expect(card(page, `${stamp} alpha`)).toBeVisible();

    await card(page, `${stamp} alpha`).getByRole('link').click();
    await expect(page).toHaveURL(new RegExp(`/logbooks/${ids[0]}/dashboard`));
    await page.getByRole('link', { name: 'Logbooks', exact: true }).click();
    await expect(page).toHaveURL(/\/overview$/);
    await expect(search).toHaveValue('');
    await expect(card(page, `${stamp} beta`)).toBeVisible();
    await expect(card(page, `${stamp} alpha`)).toBeVisible();
  } finally {
    await removeLogbooks(book, ids);
  }
});

test('in the table one click opens a logbook, its title opens a new tab, and deleting asks first', async ({
  page,
  context,
  browserName,
  book,
}) => {
  const name = `Overview ${Date.now()} table`;
  const id = await addLogbook(book, name);
  const showTable = () =>
    page.locator('mat-button-toggle[value="logbook-headline"] button').click();
  try {
    await page.goto('/overview');
    await showTable();
    const row = page.locator('tr.logbooks').filter({ hasText: name });
    await expect(row).toBeVisible();
    await expect(page.locator('mat-paginator .mat-mdc-select-value-text')).toHaveText('20');

    const title = row.getByRole('link', { name });
    await expect(title).toHaveAttribute('href', `/logbooks/${id}/dashboard`);
    // Playwright's WebKit does not open tabs on a click with a modifier key.
    if (browserName !== 'webkit') {
      const opened = context.waitForEvent('page');
      await title.click({ modifiers: ['ControlOrMeta'] });
      const tab = await opened;
      await expect(tab).toHaveURL(new RegExp(`/logbooks/${id}/dashboard`));
      await tab.close();
      await expect(page).toHaveURL(/\/overview$/);
    }

    await row.getByRole('button', { name: 'Logbook actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    const ask = page.getByRole('dialog');
    await expect(ask).toContainText(`Delete “${name}”?`);
    await expect(page).toHaveURL(/\/overview$/);
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(ask).toBeHidden();
    await expect(row).toBeVisible();
    expect((await book.api.get(`logbooks/${id}`)).ok()).toBeTruthy();

    await row.locator('td').filter({ hasText: 'Overview browser test' }).click();
    await expect(page).toHaveURL(new RegExp(`/logbooks/${id}/dashboard`));
    await page.getByRole('link', { name: 'Logbooks', exact: true }).click();
    await showTable();
    await expect(row).toBeVisible();

    await row.getByRole('button', { name: 'Logbook actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await ask.getByRole('button', { name: 'Delete logbook' }).click();
    await expect(row).toHaveCount(0);
    const gone = await book.api.get(`logbooks/${id}`);
    expect(gone.status() === 404 || (await gone.json()).deleted).toBeTruthy();
  } finally {
    await removeLogbooks(book, [id]);
  }
});

test('a search in the table asks the server once and drops the order chosen before', async ({
  page,
  book,
}) => {
  const stamp = `${Date.now()}`;
  const ids = [
    await addLogbook(book, `Overview ${stamp} alpha`),
    await addLogbook(book, `Overview ${stamp} beta`),
  ];
  const orders: string[] = [];
  page.on('request', (request) => {
    const { pathname, searchParams } = new URL(request.url());
    if (/\/basesnippets(\/search=.*)?$/.test(pathname)) {
      orders.push(JSON.parse(searchParams.get('filter')!).order[0]);
    }
  });
  try {
    await page.goto('/overview');
    await page.locator('mat-button-toggle[value="logbook-headline"] button').click();
    const rows = page.locator('tr.logbooks').filter({ hasText: stamp });
    await expect(rows).toHaveCount(2);
    const titles = page.getByRole('columnheader', { name: 'Title' });
    await titles.click();
    await expect(titles).toHaveAttribute('aria-sort', 'ascending');
    await expect(rows.first()).toContainText('alpha');

    orders.length = 0;
    await page.getByRole('searchbox', { name: 'Search logbooks' }).fill(`${stamp} beta`);
    await expect(rows).toHaveCount(1);
    await page.waitForTimeout(500);
    expect(orders).toEqual(['touchedAt DESC']);
    await expect(titles).not.toHaveAttribute('aria-sort', 'ascending');
  } finally {
    await removeLogbooks(book, ids);
  }
});

test('selecting text in a table row, or clicking it with a modifier key, keeps the overview', async ({
  page,
  book,
}) => {
  const name = `Overview ${Date.now()} select`;
  const id = await addLogbook(book, name, 'Beamline notes worth copying into a report');
  try {
    await page.goto('/overview');
    await page.locator('mat-button-toggle[value="logbook-headline"] button').click();
    const cell = page
      .locator('tr.logbooks')
      .filter({ hasText: name })
      .locator('td')
      .filter({ hasText: 'Beamline notes worth copying' });
    await expect(cell).toBeVisible();

    const box = (await cell.boundingBox())!;
    await page.mouse.move(box.x + 6, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 6, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/overview$/);
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toContain(
      'Beamline',
    );

    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await cell.click({ modifiers: ['ControlOrMeta'] });
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/overview$/);
  } finally {
    await removeLogbooks(book, [id]);
  }
});

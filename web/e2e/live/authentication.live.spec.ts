import { test, expect, frontendURL, loadTimeline, principal, password } from './fixtures';

test('real login, invalid credentials, protected deep link and logbook creation', async ({
  book,
}) => {
  const context = await book.newContext();
  const page = await context.newPage();
  const dashboard = `/logbooks/${book.id}/dashboard`;
  await page.goto(dashboard);
  await expect(page).toHaveURL(/login\?returnUrl=/);
  await page.getByLabel('User name').fill(principal);
  await page.getByLabel('Password', { exact: true }).fill('incorrect-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('.errorText')).toContainText(/not correct|failed/);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(frontendURL + dashboard);
  await expect(page.getByPlaceholder('Add task')).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page
    .getByRole('navigation', { name: 'Logbook sections' })
    .getByRole('link', { name: 'Logbooks', exact: true })
    .click();
  await expect(page).toHaveURL(frontendURL + '/overview');
  await page.getByRole('button', { name: 'Add logbook' }).click();
  await page.getByRole('menuitem', { name: 'New logbook' }).click();
  const dialog = page.getByRole('dialog');
  const name = `UI-created browser regression ${Date.now()}`;
  await dialog.getByLabel('Title', { exact: true }).fill(name);
  await dialog.getByLabel('Location', { exact: true }).click();
  await page.getByRole('option', { name: 'test', exact: true }).click();
  await dialog.getByLabel('Owner group', { exact: true }).fill('admin');
  await dialog.getByLabel('Description').fill('Created through the actual frontend and Docker API');
  const saved = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().endsWith('/logbooks'),
  );
  await dialog.getByRole('button', { name: 'Create logbook', exact: true }).click();
  const response = await saved;
  expect(response.ok(), await response.text()).toBeTruthy();
  const created = await response.json();
  try {
    await expect(page.locator('.cover__title').filter({ hasText: name })).toBeVisible();
    await page.reload();
    await expect(page.locator('.cover__title').filter({ hasText: name })).toBeVisible();
  } finally {
    await expect(await book.api.delete(`logbooks/${created.id}`)).toBeOK();
  }
});

const pendingReads = [
  { name: 'tasks and tags', waitForFeed: true, requests: ['**/tasks?*', '**/basesnippets/?*'] },
  { name: 'feed count', waitForFeed: false, requests: ['**/basesnippets/count?*'] },
];

for (const { name, requests, waitForFeed } of pendingReads) {
  test(`hard navigation with pending ${name} leaves the overview usable`, async ({
    page,
    book,
  }) => {
    let release: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    for (const pattern of requests) {
      await page.route(pattern, async (route) => {
        await held;
        await route.continue();
      });
    }
    try {
      const url = `/logbooks/${book.id}/dashboard`;
      await Promise.all([
        ...requests.map((pattern) => page.waitForRequest(pattern)),
        waitForFeed ? loadTimeline(page, url) : page.goto(url),
      ]);
      await expect(page.getByPlaceholder('Add task')).toBeVisible();
      await page.goto('/overview');
    } finally {
      release();
    }
    await page.getByRole('button', { name: 'Add logbook' }).click();
    await expect(page.getByRole('menuitem', { name: 'New logbook' })).toBeVisible();
  });
}

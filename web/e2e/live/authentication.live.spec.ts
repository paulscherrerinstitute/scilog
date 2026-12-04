import { test, expect, frontendURL, principal, password } from './fixtures';

test('real login, invalid credentials, protected deep link and logbook creation', async ({
  book,
}) => {
  const context = await book.newContext();
  const page = await context.newPage();
  const dashboard = `/logbooks/${book.id}/dashboard`;
  await page.goto(dashboard);
  await expect(page).toHaveURL(/login\?returnUrl=/);
  await page.getByLabel('User name').fill(principal);
  await page.getByLabel('Enter your password').fill('incorrect-password');
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page.locator('.errorText')).toContainText(/not correct|failed/);
  await page.getByLabel('Enter your password').fill(password);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(frontendURL + dashboard);
  expect(await page.evaluate(() => 'Zone' in globalThis)).toBe(false);
  const logbook = await book.api.get(`logbooks/${book.id}`);
  await expect(logbook).toBeOK();
  await expect(page.locator('.logbook-name-tag')).toHaveText((await logbook.json()).name);
  await expect(page.getByPlaceholder('Add task')).toBeVisible();
  await page.goto('/overview');
  await expect(page.locator('.logbook-name-tag')).toHaveCount(0);
  await page.locator('mat-button-toggle[value="logbook-headline"]').click();
  await expect(page.locator('app-overview-table table')).toBeVisible();
  await expect(page.locator('app-overview mat-spinner')).toHaveCount(0);
  await page.locator('mat-button-toggle[value="logbook-module"]').click();
  await expect(page.locator('app-overview-scroll cdk-virtual-scroll-viewport')).toBeVisible();
  await expect(page.locator('app-overview mat-spinner')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add logbook' }).click();
  await page.getByRole('menuitem', { name: 'New logbook' }).click();
  const dialog = page.getByRole('dialog');
  const name = `UI-created browser regression ${Date.now()}`;
  await dialog.getByLabel('Title', { exact: true }).fill(name);
  await dialog.getByLabel('Location (Beamline or Instrument)').click();
  await page.getByRole('option', { name: 'test', exact: true }).click();
  await dialog.getByLabel('ownerGroup', { exact: true }).fill('admin');
  await dialog.getByLabel('Description').fill('Created through the actual frontend and Docker API');
  const saved = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().endsWith('/logbooks'),
  );
  await dialog.getByRole('button', { name: 'OK', exact: true }).click();
  const response = await saved;
  expect(response.ok(), await response.text()).toBeTruthy();
  const created = await response.json();
  try {
    await expect(page.locator('mat-card-title').filter({ hasText: name })).toBeVisible();
    await page.reload();
    await expect(page.locator('mat-card-title').filter({ hasText: name })).toBeVisible();
  } finally {
    await expect(await book.api.delete(`logbooks/${created.id}`)).toBeOK();
  }
});

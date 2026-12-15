import { parseInertHtml } from '../../src/app/entries/parse-inert-html';
import { test, expect } from './fixtures';

test('the dashboard uses the requested scheduling mode', async ({ page, book }) => {
  await page.goto('/logbooks/' + book.id + '/dashboard');
  await expect(page.locator('app-dashboard')).toBeAttached();
  expect(await page.evaluate(() => 'Zone' in globalThis)).toBe(process.env.SCILOG_ZONELESS !== '1');
});

test('HTML parsing stays inert in a real browser', async ({ page }) => {
  const container = await page.evaluateHandle(
    parseInertHtml,
    '<img src="invalid:" onerror="window.inertImageHandlerRan = true">',
  );
  try {
    expect(await container.evaluate((element) => element.ownerDocument !== document)).toBe(true);
    // Wait for a native image error as a positive control for event delivery.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const control = document.createElement('img');
          control.onerror = () => resolve();
          control.src = 'invalid:';
        }),
    );
    expect(
      await page.evaluate(
        () => (window as typeof window & { inertImageHandlerRan?: boolean }).inertImageHandlerRan,
      ),
    ).toBeUndefined();
  } finally {
    await container.dispose();
  }
});

test('profile token copy uses the browser clipboard', async ({
  page,
  context,
  browserName,
  book,
}) => {
  if (browserName === 'chromium') {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  }
  await page.goto('/overview');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  const profile = page.locator('app-profile-settings');
  await expect(profile.getByLabel('SciLog token', { exact: true })).toHaveValue(book.token);
  await page.bringToFront();
  await profile
    .getByRole('button')
    .filter({ has: page.locator('mat-icon', { hasText: /^content_copy$/ }) })
    .click();
  await expect(page.getByText('Token copied', { exact: true })).toBeVisible();
  if (browserName === 'chromium') {
    try {
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(book.token);
    } finally {
      await page.evaluate(() => navigator.clipboard.writeText(''));
    }
  }
});

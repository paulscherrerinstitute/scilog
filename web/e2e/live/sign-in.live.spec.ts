import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

const photo = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function withLoginSection(page: Page) {
  await page.route('**/assets/config.json', async (route) => {
    const response = await route.fetch();
    const config = await response.json();
    await route.fulfill({
      response,
      json: {
        ...config,
        login: {
          institute: 'Institute of Test Light',
          photos: [
            {
              src: 'assets/login-test/hall.png',
              caption: 'The experimental hall',
              credit: 'A. Photographer',
            },
            { src: 'assets/login-test/river.png', caption: 'The river at dusk' },
          ],
        },
      },
    });
  });
  await page.route('**/assets/login-test/*.png', (route) =>
    route.fulfill({ contentType: 'image/png', body: photo }),
  );
}

test('the sign-in page shows the institute and takes turns with its photos', async ({ book }) => {
  const context = await book.newContext();
  const page = await context.newPage();
  await withLoginSection(page);
  await page.goto('/login');
  await expect(page.getByText('Institute of Test Light', { exact: true })).toBeVisible();
  await expect(page.getByText('The experimental hall')).toBeVisible();
  await expect(page.getByText('© A. Photographer')).toBeVisible();
  await expect(page.locator('app-login-photos img.photo--on')).toHaveAttribute(
    'src',
    'assets/login-test/hall.png',
  );

  await expect(page.getByText('The river at dusk')).toBeVisible();
  await expect(page.locator('app-login-photos img.photo--on')).toHaveAttribute(
    'src',
    'assets/login-test/river.png',
  );
  await page.getByRole('button', { name: 'Pause the photos' }).click();
  await expect(page.getByRole('button', { name: 'Play the photos' })).toBeVisible();
});

test('the photos hold still for a reader who asks for less motion', async ({ book }) => {
  const context = await book.newContext();
  const page = await context.newPage();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await withLoginSection(page);
  await page.goto('/login');
  await expect(page.getByText('The experimental hall')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play the photos' })).toBeVisible();
});

test('without a login section the sign-in page shows the brand mark and no photo', async ({
  book,
}) => {
  const context = await book.newContext();
  const page = await context.newPage();
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.locator('.login__plain app-brand-mark')).toBeVisible();
  await expect(page.locator('app-login-photos')).toHaveCount(0);
  await expect
    .poll(() =>
      page.locator('.login__view').evaluate((view) => getComputedStyle(view).backgroundImage),
    )
    .not.toContain('url(');
});

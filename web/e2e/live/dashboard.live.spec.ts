import { test, expect, reloadTimeline } from './fixtures';

test('real tasks synchronize and dashboard settings survive reload', async ({
  page,
  context,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const observer = await context.newPage();
  await observer.goto(`/logbooks/${book.id}/dashboard`);
  await expect(observer.getByPlaceholder('Add task')).toBeVisible();
  const title = `Check detector ${Date.now()}`;
  await page.getByPlaceholder('Add task').fill(title);
  await page.getByPlaceholder('Add task').press('Enter');
  const remoteTask = observer.locator('app-task').filter({ hasText: title });
  await expect(remoteTask).toBeVisible();
  await page.locator('app-task').filter({ hasText: title }).getByRole('checkbox').check();
  await expect(remoteTask.getByRole('checkbox')).toBeChecked();
  await reloadTimeline(observer);
  await expect(
    observer.locator('app-task').filter({ hasText: title }).getByRole('checkbox'),
  ).toBeChecked();
  await page.locator('app-task').filter({ hasText: title }).getByRole('button').click();
  await expect(remoteTask).toHaveCount(0);
  const editor = page.locator('app-logbook-item .ck-editor__editable[contenteditable=true]');
  await expect(editor).toBeVisible();
  await editor.click();
  const toolbar = page.locator('app-logbook-item .ck-toolbar');
  await expect(toolbar).toBeVisible();
  const originalWidth = await editor.evaluate((element) => element.getBoundingClientRect().width);
  const viewport = page.viewportSize()!;
  for (const width of [1000, 1400, 1100, viewport.width]) {
    await page.setViewportSize({ ...viewport, width });
    await expect(toolbar).toBeVisible();
    if (width === 1000) {
      await expect
        .poll(() => editor.evaluate((element) => element.getBoundingClientRect().width))
        .not.toBe(originalWidth);
    }
    // Let toolbar resize observers and their resulting layout updates run.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  }
  await page.getByRole('button', { name: 'Edit dashboard' }).click();
  await page
    .locator('gridster-item')
    .last()
    .locator('button')
    .filter({ has: page.locator('mat-icon', { hasText: /^delete$/ }) })
    .click();
  const saved = page.waitForResponse(
    (response) => response.request().method() === 'PATCH' && response.url().includes('/views/'),
  );
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  expect((await saved).ok()).toBeTruthy();
  await reloadTimeline(page);
  await expect(page.locator('gridster-item')).toHaveCount(1);
});

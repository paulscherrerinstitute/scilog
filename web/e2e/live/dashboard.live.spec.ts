import { test, expect, reloadTimeline, waitForEditorLayout } from './fixtures';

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
  await page
    .locator('app-task')
    .filter({ hasText: title })
    .getByRole('button', { name: 'Delete task', exact: true })
    .click();
  await expect(remoteTask).toHaveCount(0);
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

test('editor remains usable after dashboard resizing', async ({ page, book }) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const editor = page.locator('app-logbook-item .ck-editor__editable[contenteditable=true]');
  await expect(editor).toBeVisible();
  const draft = 'Draft survives toolbar regrouping';
  await editor.fill(draft);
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
    await waitForEditorLayout(page, editor, toolbar);
    await expect(editor).toContainText(draft);
  }
  await toolbar.getByRole('button', { name: 'Bold', exact: true }).click();
  await editor.press('End');
  await page.keyboard.type(' formatted text');
  await expect(editor.locator('strong')).toContainText('formatted text');
  await waitForEditorLayout(page, editor, toolbar);
});

import { apiURL, test, expect, reloadTimeline, waitForEditorLayout } from './fixtures';
import { richTextEditor } from './rich-text-editor';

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
  const input = richTextEditor(page.locator('app-logbook-item'));
  const editor = input.editable;
  await expect(editor).toBeVisible();
  const draft = 'Draft survives toolbar regrouping';
  await input.replaceText(draft);
  const toolbar = input.toolbar;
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
  await input.appendText(' formatted text', { bold: true });
  await expect(editor.locator('strong')).toContainText('formatted text');
  await waitForEditorLayout(page, editor, toolbar);
});

test('the last checkbox intent survives a delayed save and a reload', async ({ page, book }) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const input = page.getByPlaceholder('Add task');
  await input.fill('Rapid edits');
  await input.press('Enter');
  const toggle = page.locator('app-task').filter({ hasText: 'Rapid edits' }).getByRole('checkbox');
  await expect(toggle).toBeVisible();
  const values: boolean[] = [];
  let release: () => void;
  const blocked = new Promise<void>((resolve) => (release = resolve));
  await page.route(apiURL + 'tasks/*', async (route) => {
    if (route.request().method() === 'PATCH') {
      values.push(route.request().postDataJSON().isDone);
      if (values.length === 1) await blocked;
    }
    await route.continue();
  });
  try {
    await toggle.check();
    await expect.poll(() => values).toEqual([true]);
    await toggle.uncheck();
    await expect(toggle).not.toBeChecked();
    expect(values).toEqual([true]);
  } finally {
    release();
  }
  await expect.poll(() => values).toEqual([true, false]);
  await expect
    .poll(async () => {
      const response = await book.api.get('tasks', {
        params: { filter: JSON.stringify({ where: { parentId: book.id } }) },
      });
      expect(response.ok()).toBeTruthy();
      return (await response.json()).map((task: { isDone: boolean }) => task.isDone);
    })
    .toEqual([false]);
  await reloadTimeline(page);
  await expect(toggle).toBeVisible();
  await expect(toggle).not.toBeChecked();
});

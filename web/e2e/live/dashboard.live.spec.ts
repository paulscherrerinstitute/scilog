import { test, expect, reloadTimeline, waitForEditorLayout } from './fixtures';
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

test('nested subtasks synchronize, survive reload, and must be deleted before their parent', async ({
  page,
  context,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const observer = await context.newPage();
  await observer.goto(`/logbooks/${book.id}/dashboard`);
  await expect(observer.getByPlaceholder('Add task')).toBeVisible();
  const parentTitle = `Parent ${Date.now()}`;
  const childTitle = `Child ${Date.now()}`;
  const grandchildTitle = `Grandchild ${Date.now()}`;
  const task = (target: typeof page, title: string) =>
    target
      .locator('app-task')
      .filter({ has: target.getByText(title, { exact: true }) })
      .last();
  const row = (target: typeof page, title: string) =>
    task(target, title).locator('.task-content').first();

  await page.getByPlaceholder('Add task').fill(parentTitle);
  await page.getByPlaceholder('Add task').press('Enter');
  await expect(task(observer, parentTitle)).toBeVisible();
  await row(page, parentTitle).getByRole('button', { name: 'Add subtask', exact: true }).click();
  await task(page, parentTitle).getByPlaceholder('Add subtask').fill(childTitle);
  await task(page, parentTitle).getByPlaceholder('Add subtask').press('Enter');
  await expect(task(page, childTitle)).toBeVisible();
  await row(observer, parentTitle)
    .getByRole('button', { name: 'Expand subtasks', exact: true })
    .click();
  await expect(task(observer, childTitle)).toBeVisible();

  await row(page, childTitle).getByRole('button', { name: 'Add subtask', exact: true }).click();
  await task(page, childTitle).getByPlaceholder('Add subtask').fill(grandchildTitle);
  await task(page, childTitle).getByPlaceholder('Add subtask').press('Enter');
  await row(observer, childTitle)
    .getByRole('button', { name: 'Expand subtasks', exact: true })
    .click();
  await row(page, grandchildTitle).getByRole('checkbox').check();
  await expect(row(observer, grandchildTitle).getByRole('checkbox')).toBeChecked();

  await reloadTimeline(observer);
  await row(observer, parentTitle)
    .getByRole('button', { name: 'Expand subtasks', exact: true })
    .click();
  await row(observer, childTitle)
    .getByRole('button', { name: 'Expand subtasks', exact: true })
    .click();
  await expect(row(observer, grandchildTitle).getByRole('checkbox')).toBeChecked();
  await row(observer, grandchildTitle).getByRole('checkbox').uncheck();
  await expect(row(page, grandchildTitle).getByRole('checkbox')).not.toBeChecked();

  await row(page, parentTitle).getByRole('button', { name: 'Delete task', exact: true }).click();
  await expect(
    page.getByText('Delete the subtasks before deleting this task.', { exact: true }),
  ).toBeVisible();
  await expect(task(page, parentTitle)).toBeVisible();
  for (const title of [grandchildTitle, childTitle, parentTitle]) {
    await row(page, title).getByRole('button', { name: 'Delete task', exact: true }).click();
    await expect(task(page, title)).toHaveCount(0);
    await expect(task(observer, title)).toHaveCount(0);
  }
  await expect(
    page.getByRole('button', { name: 'Post tasks to logbook', exact: true }),
  ).toHaveCount(0);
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

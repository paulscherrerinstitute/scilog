import { test, expect, reloadTimeline } from './fixtures';
import { quickEntry, taskCreator } from './task-helpers';

test('display combines filters, grouping and sorting without changing the stored tree', async ({
  page,
  book,
}) => {
  const create = taskCreator(book);
  const section = await create('Preparation', book.id, { kind: 'section' });
  const parent = await create('Z parent', section, { tags: ['beam'] });
  const child = await create('A child', parent, { tags: ['beam', 'calibration'] });
  await create('Dated task', section, { tags: ['beam'], dueAt: new Date().toISOString() });
  await create('Other label', section, { tags: ['other'] });
  const before = await (await book.api.get('tasks')).json();
  const writes: string[] = [];
  page.on('request', (request) => {
    if (
      ['PATCH', 'POST', 'DELETE', 'PUT'].includes(request.method()) &&
      /\/tasks(?:\/|\?|$)/.test(request.url())
    )
      writes.push(request.url());
  });
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const entry = await quickEntry(page, 'Preparation');
  await entry.fill('Unsaved tomorrow #beam');
  const openDisplay = () =>
    page.getByRole('button', { name: 'Task display options', exact: true }).click();
  await openDisplay();
  await page.getByRole('combobox', { name: 'Group tasks by', exact: true }).selectOption('tag');
  await page.getByRole('combobox', { name: 'Sort tasks by', exact: true }).selectOption('name');
  await page.getByRole('combobox', { name: 'Filter task dates', exact: true }).selectOption('none');
  await page
    .locator('details')
    .filter({ has: page.locator('summary').filter({ hasText: /Label/ }) })
    .locator('summary')
    .click();
  await page.getByRole('checkbox', { name: 'beam', exact: true }).check();
  await page.keyboard.press('Escape');
  await expect(entry).toHaveValue('Unsaved tomorrow #beam');
  const beam = page.getByRole('region', { name: 'beam', exact: true });
  await expect(beam.locator('app-task')).toHaveCount(2);
  await expect(beam.locator('app-task').first()).toContainText('A child');
  await expect(beam).toContainText('Preparation / Z parent');
  await expect(page.getByRole('button', { name: 'Drag Z parent', exact: true })).toHaveCount(0);
  await entry.press('Escape');
  await reloadTimeline(page);
  await expect(beam.locator('app-task')).toHaveCount(2);
  await openDisplay();
  await expect(page.getByRole('combobox', { name: 'Group tasks by', exact: true })).toHaveValue(
    'tag',
  );
  await page.getByRole('button', { name: 'Reset all', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Preparation', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Drag Z parent', exact: true })).toBeVisible();
  expect(writes).toEqual([]);
  const after = await (await book.api.get('tasks')).json();
  const structural = (items: any[]) =>
    items
      .filter((item) => [section, parent, child].includes(item.id))
      .map(({ id, parentId, defaultOrder, tags }: any) => ({ id, parentId, defaultOrder, tags }))
      .sort((a, b) => a.id.localeCompare(b.id));
  expect(structural(after)).toEqual(structural(before));
});

test('a renamed section stays collapsed after reload and deletion confirms its tasks', async ({
  page,
  book,
}) => {
  await taskCreator(book)('Keep outside section');
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const add = page.getByRole('button', { name: 'Add section', exact: true });
  await add.click();
  await page.getByRole('textbox', { name: 'Name this section' }).fill('Preparation');
  await add.click();

  const entry = await quickEntry(page, 'Preparation');
  const titles = ['Align detector', 'Check vacuum'];
  for (const title of titles) {
    await entry.fill(title);
    await entry.press('Enter');
    await expect(entry).toHaveValue('');
  }
  await entry.press('Escape');
  await page.getByRole('button', { name: 'Section options for Preparation' }).click();
  await page.getByRole('menuitem', { name: 'Rename section' }).click();
  const title = page.getByRole('textbox', { name: 'Section title' });
  await title.fill('Setup');
  await title.press('Enter');

  const section = page.getByRole('region', { name: 'Setup', exact: true });
  await expect(section.locator('app-task')).toHaveCount(2);
  await section.getByRole('button', { name: 'Collapse section Setup' }).click();
  await expect(section.locator('app-task')).toHaveCount(0);
  await reloadTimeline(page);
  await section.getByRole('button', { name: 'Expand section Setup' }).click();
  for (const name of titles) {
    await expect(section.getByRole('button', { name, exact: true })).toBeVisible();
  }

  await section.getByRole('button', { name: 'Section options for Setup' }).click();
  await page.getByRole('menuitem', { name: 'Delete section' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Setup');
  await expect(dialog).toContainText('2 tasks');
  await dialog.getByRole('button', { name: 'Delete section', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('app-task')).toHaveText([/Keep outside section/]);
  await expect(section).toHaveCount(0);
  await reloadTimeline(page);
  await expect(page.locator('app-task')).toHaveText([/Keep outside section/]);
  await expect(section).toHaveCount(0);
});

test('Show task reveals a new task excluded by the active tag filter', async ({ page, book }) => {
  await taskCreator(book)('Beam setup', book.id, { tags: ['beam'] });
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await page.getByRole('button', { name: 'Filter by tag beam', exact: true }).click();
  const entry = await quickEntry(page);
  const title = 'Check vacuum';
  await entry.fill(title);
  await entry.press('Enter');

  const notice = page
    .getByRole('status')
    .filter({ hasText: 'Task saved outside the current view' });
  await expect(notice).toBeVisible();
  const task = page.getByRole('button', { name: title, exact: true });
  await expect(task).toHaveCount(0);
  await notice.getByRole('button', { name: 'Show task' }).click();
  await expect(task).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test('standalone tasks page keeps completed visibility on reload', async ({ page, book }) => {
  const create = taskCreator(book);
  await create('Check vacuum');
  await create('Collect dark frames', book.id, { isDone: true });

  const path = `/logbooks/${book.id}/tasks`;
  await page.goto(path);
  const toggle = page.getByRole('button', { name: 'Show completed tasks', exact: true });
  const completed = page.getByText('Collect dark frames', { exact: true });
  await expect(completed).toBeVisible();
  await toggle.click();
  await expect(completed).toHaveCount(0);

  await reloadTimeline(page);
  await expect(page.getByText('Check vacuum', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(path);
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(completed).toHaveCount(0);
});

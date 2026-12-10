import { test, expect, reloadTimeline } from './fixtures';

test('display combines filters, grouping and sorting without changing the stored tree', async ({
  page,
  book,
}) => {
  const create = async (
    content: string,
    parentId = book.id,
    extra: Record<string, unknown> = {},
  ) => {
    const response = await book.api.post('tasks', {
      data: { content, parentId, isDone: false, ...extra },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).id as string;
  };
  const section = await create('Preparation', book.id, { kind: 'section' });
  const parent = await create('Z parent', section, { tags: ['beam'], priority: 2 });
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
  await page
    .getByRole('region', { name: 'Preparation', exact: true })
    .getByRole('button', { name: 'Add task', exact: true })
    .click();
  const entry = page.getByRole('combobox', { name: 'New task', exact: true });
  await entry.fill('Unsaved tomorrow @beam p2');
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
  await expect(entry).toHaveValue('Unsaved tomorrow @beam p2');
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

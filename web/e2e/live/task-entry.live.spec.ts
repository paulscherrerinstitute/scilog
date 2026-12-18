import { test, expect, reloadTimeline } from './fixtures';
import { quickEntry, taskCreator } from './task-helpers';

test('quick entry parses dates, tags and sections, and keeps capture continuous', async ({
  page,
  book,
}) => {
  const section = await taskCreator(book)('Measurements', book.id, { kind: 'section' });
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const entry = await quickEntry(page);
  await entry.fill('Check detector tomorrow 14:00 @beam');
  await expect(page.getByRole('option', { name: /beam/ })).toBeVisible();
  await entry.press('Enter');
  await expect(entry).toHaveValue('Check detector tomorrow 14:00 @beam ');
  await entry.fill('Check detector tomorrow 14:00 @beam /Mea');
  await expect(page.getByRole('option', { name: /Measurements/ })).toBeVisible();
  await entry.press('Enter');
  await expect(entry).toHaveValue('Check detector tomorrow 14:00 @beam /Measurements ');
  await expect(page.locator('app-task-composer .metadata')).toContainText('Measurements');
  await entry.press('Enter');
  await expect(entry).toHaveValue('');
  const task = page
    .locator('.task-row')
    .filter({ has: page.getByText('Check detector', { exact: true }) });
  await expect(task).toBeVisible();
  await expect(task).toContainText('beam');
  const response = await book.api.get('tasks', {
    params: { filter: JSON.stringify({ where: { parentId: section, content: 'Check detector' } }) },
  });
  const [stored] = await response.json();
  expect(stored.tags).toEqual(['beam']);
  expect(stored).not.toHaveProperty('priority');
  expect(stored.dueAt).toBeTruthy();
  await entry.fill('Review tomorrow');
  await page.getByRole('button', { name: /Keep date words as plain text/ }).click();
  await entry.press('Enter');
  await expect(page.getByRole('button', { name: 'Review tomorrow', exact: true })).toBeVisible();
  await entry.press('Escape');
  await task.getByRole('button', { name: 'Filter by tag beam', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Review tomorrow', exact: true })).toHaveCount(0);
  await page.locator('.tag-filter').click();
  await reloadTimeline(page);
  await expect(task).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review tomorrow', exact: true })).toBeVisible();
});

test('dragging nests, unnests and moves a whole subtree between sections', async ({
  page,
  book,
}) => {
  const create = taskCreator(book);
  const preparation = await create('Preparation', book.id, { kind: 'section' });
  const measurements = await create('Measurements', book.id, { kind: 'section' });
  const parent = await create('Prepare beamline', preparation);
  const child = await create('Align detector', preparation);
  const leaf = await create('Reference signal', child);
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const drag = async (title: string, x: number, y: number, expected: string) => {
    const source = await page
      .getByRole('button', { name: `Drag ${title}`, exact: true })
      .boundingBox();
    await page.mouse.move(source!.x + source!.width / 2, source!.y + source!.height / 2);
    const firstSection = page.locator(`[data-row-id="${preparation}"]`);
    const before = await firstSection.boundingBox();
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 15 });
    await expect(
      page.locator('.group-footer').getByText('No section', { exact: true }),
    ).toBeVisible();
    expect((await firstSection.boundingBox())!.y).toBeCloseTo(before!.y, 0);
    await expect(page.locator('.drop-status')).toHaveText(expected);
    await page.mouse.up();
    await expect(page.locator('.drop-status')).toBeHidden();
  };
  const parentBox = await page.locator(`[data-row-id="${parent}"]`).boundingBox();
  await drag(
    'Align detector',
    parentBox!.x + 65,
    parentBox!.y + parentBox!.height * 0.7,
    'Make subtask of Prepare beamline',
  );
  await expect
    .poll(async () => (await (await book.api.get(`tasks/${child}`)).json()).parentId)
    .toBe(parent);
  await expect(
    page.getByRole('button', { name: 'Expand Align detector', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Expand Align detector', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Reference signal', exact: true })).toBeVisible();
  const destination = await page
    .getByRole('region', { name: 'Measurements', exact: true })
    .locator('.group-footer')
    .boundingBox();
  await drag(
    'Prepare beamline',
    destination!.x + 12,
    destination!.y + destination!.height / 2,
    'Move to Measurements',
  );
  await expect
    .poll(async () => (await (await book.api.get(`tasks/${parent}`)).json()).parentId)
    .toBe(measurements);
  expect((await (await book.api.get(`tasks/${child}`)).json()).parentId).toBe(parent);
  expect((await (await book.api.get(`tasks/${leaf}`)).json()).parentId).toBe(child);
  const root = await page
    .getByRole('region', { name: 'No section', exact: true })
    .locator('.group-footer')
    .boundingBox();
  await drag('Align detector', root!.x + 12, root!.y + root!.height / 2, 'Move to No section');
  await expect
    .poll(async () => (await (await book.api.get(`tasks/${child}`)).json()).parentId)
    .toBe(book.id);
  await reloadTimeline(page);
  await expect(
    page
      .getByRole('region', { name: 'No section', exact: true })
      .getByRole('button', { name: 'Align detector', exact: true }),
  ).toBeVisible();
});

test('scientific quick entry preserves measurements and sample IDs without scheduling them', async ({
  page,
  book,
}) => {
  const titles = ['Set pressure at 5 bar', 'Take 10 s exposure', 'Wait 5 min', 'Load sample 12/3'];
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const entry = await quickEntry(page);
  for (const title of titles) {
    await entry.fill(title);
    await entry.press('Enter');
    await expect(entry).toHaveValue('');
  }

  await reloadTimeline(page);
  for (const name of titles) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  }
  const response = await book.api.get('tasks', {
    params: { filter: JSON.stringify({ where: { parentId: book.id } }) },
  });
  expect(response.ok()).toBeTruthy();
  const tasks = await response.json();
  expect(tasks).toHaveLength(titles.length);
  for (const task of tasks) {
    expect(task.dueAt ?? null, task.content).toBeNull();
  }
});

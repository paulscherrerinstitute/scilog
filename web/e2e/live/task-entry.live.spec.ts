import { test, expect, reloadTimeline } from './fixtures';

test('quick entry parses dates, priorities, tags and sections, and keeps capture continuous', async ({
  page,
  book,
}) => {
  const sectionResponse = await book.api.post('tasks', {
    data: { parentId: book.id, kind: 'section', content: 'Measurements' },
  });
  expect(sectionResponse.ok(), await sectionResponse.text()).toBeTruthy();
  const section = (await sectionResponse.json()).id;
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await page
    .getByRole('region', { name: 'No section', exact: true })
    .getByRole('button', { name: 'Add task', exact: true })
    .click();
  const entry = page.getByRole('combobox', { name: 'New task', exact: true });
  await entry.fill('Check detector tomorrow 14:00 @beam');
  await expect(page.getByRole('option', { name: /beam/ })).toBeVisible();
  await entry.press('Enter');
  await expect(entry).toHaveValue('Check detector tomorrow 14:00 @beam ');
  await entry.fill('Check detector tomorrow 14:00 @beam p2 /Mea');
  await entry.press('Enter');
  await expect(entry).toHaveValue('Check detector tomorrow 14:00 @beam p2 /Measurements ');
  await expect(page.locator('app-task-composer .metadata')).toContainText('P2');
  await expect(page.locator('app-task-composer .metadata')).toContainText('Measurements');
  await entry.press('Enter');
  await expect(entry).toHaveValue('');
  const task = page
    .locator('.task-row')
    .filter({ has: page.getByText('Check detector', { exact: true }) });
  await expect(task).toBeVisible();
  await expect(task).toContainText('beam');
  await expect(task).toContainText('P2');
  const response = await book.api.get('tasks', {
    params: { filter: JSON.stringify({ where: { parentId: section, content: 'Check detector' } }) },
  });
  const [stored] = await response.json();
  expect(stored.tags).toEqual(['beam']);
  expect(stored.priority).toBe(2);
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
  const create = async (content: string, parentId = book.id, kind = 'task') => {
    const response = await book.api.post('tasks', {
      data: { content, parentId, kind, isDone: false },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).id as string;
  };
  const preparation = await create('Preparation', book.id, 'section');
  const measurements = await create('Measurements', book.id, 'section');
  const parent = await create('Prepare beamline', preparation);
  const child = await create('Align detector', preparation);
  const leaf = await create('Reference signal', child);
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const drag = async (title: string, x: number, y: number, expected: string) => {
    const source = await page
      .getByRole('button', { name: `Drag ${title}`, exact: true })
      .boundingBox();
    await page.mouse.move(source!.x + source!.width / 2, source!.y + source!.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 15 });
    await expect(page.locator('.drop-status')).toHaveText(expected);
    await page.mouse.up();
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

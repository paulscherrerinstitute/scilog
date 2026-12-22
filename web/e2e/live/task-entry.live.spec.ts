import { test, expect, reloadTimeline } from './fixtures';
import { quickEntry, taskCreator } from './task-helpers';

test('a held click completes a task below the empty quick entry', async ({ page, book }) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const entry = await quickEntry(page);
  await entry.fill('Align detector');
  await entry.press('Enter');
  await expect(entry).toHaveValue('');
  await expect(entry).toBeFocused();

  // Give the composer time to process focusout before the pointer is released.
  await page.getByRole('checkbox', { name: 'Complete Align detector' }).click({ delay: 120 });
  await expect(entry).toBeHidden();
  const completed = page.getByRole('checkbox', { name: 'Reopen Align detector' });
  await expect(completed).toBeChecked();
  await reloadTimeline(page);
  await expect(completed).toBeChecked();
});

test('arrow keys move through the date and tag suggestions without leaving the text', async ({
  page,
  book,
}) => {
  await taskCreator(book)('Reference', book.id, { tags: ['beam'] });
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const entry = await quickEntry(page);
  const composer = page.locator('app-task-composer');
  const date = composer.getByRole('option', { name: /Tomorrow/ });
  await entry.fill('Check optics tomorrow');
  await expect(date).toHaveAttribute('aria-selected', 'false');
  await expect(entry).not.toHaveAttribute('aria-activedescendant');
  await entry.press('ArrowDown');
  await expect(date).toHaveAttribute('aria-selected', 'true');
  await expect(entry).toHaveAttribute('aria-activedescendant', (await date.getAttribute('id'))!);
  await expect(entry).toBeFocused();
  await entry.press('ArrowDown');
  await expect(date).toHaveAttribute('aria-selected', 'false');
  await expect(entry).not.toHaveAttribute('aria-activedescendant');
  await entry.press('ArrowDown');
  await expect(date).toHaveAttribute('aria-selected', 'true');
  await entry.press('Enter');
  await expect(entry).toHaveValue('Check optics');
  await expect(composer.getByRole('button', { name: 'Remove due date' })).toBeVisible();
  await entry.pressSequentially(' #b');
  const tag = composer.getByRole('option', { name: /beam/ });
  await expect(tag).toHaveAttribute('aria-selected', 'true');
  await entry.press('ArrowUp');
  await expect(tag).toHaveAttribute('aria-selected', 'false');
  await entry.press('ArrowDown');
  await expect(tag).toHaveAttribute('aria-selected', 'true');
  await entry.press('Enter');
  await expect(entry).toHaveValue('Check optics #beam ');
  await entry.press('Enter');
  await expect(entry).toHaveValue('');
  const response = await book.api.get('tasks', {
    params: { filter: JSON.stringify({ where: { parentId: book.id, content: 'Check optics' } }) },
  });
  const rows = await response.json();
  expect(rows).toHaveLength(1);
  const [stored] = rows;
  expect(stored).toMatchObject({ tags: ['beam'], dueHasTime: false });
  expect(stored.dueAt).toBeTruthy();
});

test('arrow keys move the caret through a wrapped title while a date is suggested', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const entry = await quickEntry(page);
  const title =
    'Check the alignment of the detector with respect to the sample stage and the beam stop ' +
    'before the next user shift starts tomorrow';
  await entry.fill(title);
  const date = page.locator('app-task-composer').getByRole('option', { name: /Tomorrow/ });
  await expect(date).toBeVisible();
  const caret = () => entry.evaluate((el: HTMLTextAreaElement) => el.selectionStart);
  await entry.press('ArrowUp');
  const rowAbove = await caret();
  expect(rowAbove).toBeLessThan(title.length);
  await entry.press('ArrowUp');
  expect(await caret()).toBeLessThan(rowAbove);
  await entry.press('ArrowDown');
  expect(await caret()).toBe(rowAbove);
  await expect(date).toHaveAttribute('aria-selected', 'false');
  await entry.press('Enter');
  await expect(entry).toHaveValue('');
  const response = await book.api.get('tasks', {
    params: { filter: JSON.stringify({ where: { parentId: book.id } }) },
  });
  const rows = await response.json();
  expect(rows).toHaveLength(1);
  expect(rows[0].content).toBe(title);
  expect(rows[0].dueAt ?? null).toBeNull();
});

test('a held arrow key or End leaves the date suggestion alone, so Enter saves the text', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const entry = await quickEntry(page);
  const title =
    'Check the alignment of the detector with respect to the sample stage and the beam stop ' +
    'before the next user shift starts tomorrow';
  await entry.fill(title);
  const date = page.locator('app-task-composer').getByRole('option', { name: /Tomorrow/ });
  await expect(date).toBeVisible();
  const caret = () => entry.evaluate((el: HTMLTextAreaElement) => el.selectionStart);
  for (let i = 0; i < 9; i++) {
    // Playwright marks every press after the first as a repeat.
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(35);
    await expect(date).toHaveAttribute('aria-selected', 'false');
  }
  await page.keyboard.up('ArrowUp');
  expect(await caret()).toBe(0);
  await entry.press('ArrowUp');
  await expect(date).toHaveAttribute('aria-selected', 'true');
  await entry.press('End');
  await expect(date).toHaveAttribute('aria-selected', 'false');
  await entry.press('Enter');
  await expect(entry).toHaveValue('');
});

test('quick entry parses dates, tags and sections, and keeps capture continuous', async ({
  page,
  book,
}) => {
  const section = await taskCreator(book)('Measurements', book.id, { kind: 'section' });
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const entry = await quickEntry(page);
  await entry.fill('Check detector tomorrow 14:00 #beam');
  await expect(page.getByRole('listbox').getByRole('option', { name: /beam/ })).toBeVisible();
  await entry.press('Enter');
  await expect(entry).toHaveValue('Check detector tomorrow 14:00 #beam ');
  await entry.fill('Check detector tomorrow 14:00 #beam /Mea');
  await expect(
    page.getByRole('listbox').getByRole('option', { name: /Measurements/ }),
  ).toBeVisible();
  await entry.press('Enter');
  await expect(entry).toHaveValue('Check detector tomorrow 14:00 #beam /Measurements ');
  await expect(page.locator('app-task-composer .metadata')).toContainText('Measurements');
  await entry.press('Tab');
  await expect(page.locator('.accept-date')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(entry).toHaveValue('Check detector #beam /Measurements ');
  await expect(entry).toBeFocused();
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
  await page.getByRole('button', { name: /Dismiss date suggestion/ }).click();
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
  const titles = [
    'Set pressure at 5 bar',
    'Take 10 s exposure',
    'Wait 5 min',
    'Load sample 12/3',
    'Check tomorrow at 14.00 bar',
    'Dilute 1:20',
    'Set pH 10.00',
    'Open sample-2026-12-20.csv',
    'Open https://lab.ch/2026-12-20',
  ];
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

test('scheduled tasks keep measurements and use only explicit clock times', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const entry = await quickEntry(page);
  const examples = [
    ['Heat tomorrow 20 °C', 'Heat 20 °C', false],
    ['Measure tomorrow 10 keV', 'Measure 10 keV', false],
    ['Check tomorrow 14.00 bar', 'Check 14.00 bar', false],
    ['Scan tomorrow at 14.00', 'Scan', true],
    ['Align tomorrow 14:00', 'Align', true],
    ['Cool tomorrow 14:00 +5 °C', 'Cool +5 °C', true],
    ['Run tomorrow 14:00 +0.5 V', 'Run +0.5 V', true],
    ['Read tomorrow 10 keV at 14:00', 'Read 10 keV', true],
    ['Meet tomorrow at 14.00 in the lab', 'Meet in the lab', true],
    ['Calibrate tomorrow 2 pm', 'Calibrate', true],
  ] as const;

  for (const [text] of examples) {
    await entry.fill(text);
    await page.locator('.accept-date').click();
    await entry.press('Enter');
    await expect(entry).toHaveValue('');
  }

  await reloadTimeline(page);
  const response = await book.api.get('tasks', {
    params: { filter: JSON.stringify({ where: { parentId: book.id } }) },
  });
  expect(response.ok()).toBeTruthy();
  const tasks: { content: string; dueHasTime: boolean; dueAt: string }[] = await response.json();
  expect(tasks).toHaveLength(examples.length);
  for (const [, title, timed] of examples) {
    const task = tasks.find((item) => item.content === title);
    expect(task, title).toMatchObject({ dueHasTime: timed, dueAt: expect.any(String) });
    const row = page.locator('.task-row').filter({ has: page.getByText(title, { exact: true }) });
    const date = row.locator('.due-date');
    await expect(date).toBeVisible();
    if (timed) await expect(date).toContainText('14:00');
    else await expect(date).not.toHaveText(/\d+:\d+/);
  }
});

test('date suggestion stays while typing and Enter saves literal words', async ({ page, book }) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const entry = await quickEntry(page);
  const suggestion = page.locator('.accept-date');
  await entry.fill('Check optics tomorrow');
  await expect(suggestion).toContainText('Tomorrow');
  await entry.pressSequentially(' at 14:00 with Jo');
  await expect(suggestion).toContainText('14:00');
  await entry.press('Enter');
  await expect(entry).toHaveValue('');
  await reloadTimeline(page);
  const row = page
    .locator('.task-row')
    .filter({ hasText: 'Check optics tomorrow at 14:00 with Jo' });
  await expect(row).toBeVisible();
  await expect(row.locator('.due-date')).toHaveCount(0);
});

test('date suggestion switches between a bubble and a banner and can be removed', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const entry = await quickEntry(page);
  const composer = page.locator('app-task-composer');
  const suggestion = composer.locator('.accept-date');
  const label = suggestion.locator('.suggestion-label');
  const title = 'Check optics tomorrow at 14:00';
  await entry.fill(title);

  await expect(label).toBeHidden();
  await expect(suggestion).toContainText('14:00');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Logbook sections' })
    .getByRole('button', { name: /^Tasks/ })
    .click();
  await expect(entry).toHaveValue(title);
  await expect(label).toBeVisible();
  await composer.getByRole('button', { name: 'Edit description' }).hover();
  await expect(page.locator('.mat-mdc-tooltip:visible')).toContainText('Shift+Enter');
  await suggestion.click();
  await expect(entry).toHaveValue('Check optics');
  await composer.getByRole('button', { name: 'Remove due date' }).click();
  await expect(entry).toHaveValue(title);
  await expect(suggestion).toHaveCount(0);
  await entry.fill('Align tomorrow');
  await entry.press('Escape');
  await expect(suggestion).toHaveCount(0);
  await expect(entry).toHaveValue('Align tomorrow');
  await entry.fill('Review next Friday');
  await expect(suggestion).toBeVisible();
  await composer.getByRole('button', { name: 'Add task' }).click();
  await expect(page.locator('.task-text')).toHaveText('Review next Friday');
  await expect(page.locator('.due-date')).toHaveCount(0);
});

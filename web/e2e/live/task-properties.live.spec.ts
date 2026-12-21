import { test, expect, reloadTimeline } from './fixtures';
import { quickEntry, taskCreator, taskMenu } from './task-helpers';

test('manual properties work before typing and can be edited in task details', async ({
  page,
  book,
}) => {
  const create = taskCreator(book);
  const prep = await create('Preparation', book.id, { kind: 'section' });
  await create('Reference', book.id, { tags: ['beam'] });
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const entry = await quickEntry(page);
  const composer = page.locator('app-task-composer');
  const alarm = page.getByRole('dialog', { name: 'Due date', exact: true });
  const labels = page.getByRole('dialog', { name: 'Tags' });
  await composer.getByRole('button', { name: 'Due date', exact: true }).click();
  await alarm.getByRole('button', { name: 'Tomorrow' }).click();
  await alarm.getByLabel('Time (optional)', { exact: true }).fill('14:35');
  await alarm.getByRole('button', { name: 'Apply' }).click();
  await expect(composer.locator('.metadata')).toContainText('14:35');
  await composer.getByRole('button', { name: 'Tags', exact: true }).click();
  await expect(labels).toContainText('Type # in the task title');
  await labels.getByRole('checkbox', { name: 'beam' }).check();
  await labels.getByLabel('Find or create a tag').fill('dark frames');
  await labels.getByRole('button', { name: /Add .*dark frames/ }).click();
  await labels.getByRole('button', { name: 'Apply' }).click();
  await composer.getByLabel('Section', { exact: true }).selectOption({ label: 'Preparation' });
  await expect(composer.getByLabel('Section', { exact: true })).toHaveValue(prep);
  await expect(entry).toHaveValue('');
  await entry.fill('Calibrate detector');
  await entry.press('Enter');
  await expect(entry).toHaveValue('');
  await expect(composer.locator('.metadata')).not.toContainText('14:35');
  const getTask = async () => {
    const response = await book.api.get('tasks', {
      params: {
        filter: JSON.stringify({
          where: { content: 'Calibrate detector', parentId: { inq: [book.id, prep] } },
        }),
      },
    });
    expect(response.ok()).toBeTruthy();
    return (await response.json())[0];
  };
  const saved = await getTask();
  expect(saved).toMatchObject({ tags: ['beam', 'dark frames'], parentId: prep, dueHasTime: true });
  await reloadTimeline(page);
  await expect(page.locator('.due-date')).toContainText('14:35');
  await taskMenu(page, 'Calibrate detector', 'Task details');
  const details = page.locator('app-task-details-dialog');
  await details.getByRole('button', { name: 'Due date', exact: true }).click();
  await alarm.getByRole('button', { name: 'Remove time' }).click();
  await alarm.getByRole('button', { name: 'Apply' }).click();
  await expect(details.locator('.metadata')).not.toContainText('14:35');
  await details.getByRole('button', { name: 'Tags', exact: true }).click();
  await labels.getByRole('checkbox', { name: 'beam' }).uncheck();
  await labels.getByRole('button', { name: 'Apply' }).click();
  await expect(details.getByRole('button', { name: 'Filter by tag beam' })).toHaveCount(0);
  await details.getByLabel('Section', { exact: true }).selectOption({ label: 'No section' });
  await expect.poll(getTask).toMatchObject({
    tags: ['dark frames'],
    parentId: book.id,
    dueHasTime: false,
    dueAt: expect.any(String),
  });
  await details.getByRole('button', { name: 'Remove due date' }).click();
  await expect.poll(getTask).toMatchObject({ dueAt: null });
  await details.getByRole('button', { name: 'Close task details' }).click();
  await reloadTimeline(page);
  await expect(
    page.getByRole('region', { name: 'No section' }).getByText('Calibrate detector'),
  ).toBeVisible();
});

test('manual properties on a phone can be cancelled and coexist with shortcuts', async ({
  page,
  book,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await taskCreator(book)('Prep', book.id, { kind: 'section' });
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Logbook sections' })
    .getByRole('button', { name: /^Tasks/ })
    .click();
  const entry = await quickEntry(page);
  const composer = page.locator('app-task-composer');
  const title = 'Review tomorrow #beam /Prep ';
  await entry.fill(title);
  await composer.getByRole('button', { name: 'Due date', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Due date', exact: true });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(entry).toHaveValue(title);
  await composer.locator('.accept-date').click();
  await composer.getByRole('button', { name: 'Due date', exact: true }).click();
  await dialog.getByRole('button', { name: 'Next week' }).click();
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await composer.getByLabel('Section', { exact: true }).selectOption({ label: 'No section' });
  await composer.getByRole('button', { name: 'Tags', exact: true }).click();
  const labels = page.getByRole('dialog', { name: 'Tags' });
  await labels.getByRole('checkbox', { name: 'beam' }).uncheck();
  await labels.getByRole('button', { name: 'Apply' }).click();
  await expect(entry).toHaveValue(/^Review\s*$/);
  await entry.press('Enter');
  await expect(page.locator('.task-text')).toHaveText('Review');
  await expect(page.locator('.due-date')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filter by tag beam' })).toHaveCount(0);
});

test('manual properties include editing a description without keyboard shortcuts', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const entry = await quickEntry(page);
  const description = page.getByRole('button', { name: 'Edit description' });
  await entry.fill('Check optics');
  await description.click();
  await expect(entry).toHaveValue('Check optics\n');
  await page.keyboard.type('Before calibration');
  await page.locator('app-task-composer').getByRole('button', { name: 'Add task' }).click();
  await expect(page.locator('.task-description')).toHaveText('Before calibration');
  await taskMenu(page, 'Check optics\nBefore calibration', 'Task details');
  const details = page.locator('app-task-details-dialog');
  await details.getByRole('button', { name: 'Edit description' }).click();
  await expect(details.getByRole('textbox', { name: 'Task text' })).toBeFocused();
  await page.keyboard.type('1. ');
  await details.getByRole('button', { name: 'Save task text' }).click();
  await expect(details.locator('.task-description')).toHaveText('1. Before calibration');
  await details.getByRole('button', { name: 'Close task details' }).click();
  await reloadTimeline(page);
  await expect(page.locator('.task-description')).toHaveText('1. Before calibration');
});

test('task shortcuts are discoverable without taking space in the composer', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const entry = await quickEntry(page);
  const composer = page.locator('app-task-composer');
  const date = composer.getByRole('button', { name: 'Due date', exact: true });
  const section = composer.getByLabel('Section', { exact: true });
  for (const [control, hint] of [
    [date, 'tomorrow at 14:00'],
    [composer.getByRole('button', { name: 'Tags', exact: true }), 'Type #'],
    [section, 'Type /'],
    [composer.getByRole('button', { name: 'Edit description' }), 'Shift+Enter'],
  ] as const) {
    await control.hover();
    await expect(page.locator('.mat-mdc-tooltip:visible')).toContainText(hint);
    await entry.hover();
    await expect(page.locator('.mat-mdc-tooltip:visible')).toHaveCount(0);
  }
  await expect(section.locator('option:disabled')).toContainText('Type /');
  await entry.fill('Check optics tomorrow');
  const icon = composer.locator('.accept-date mat-icon');
  await expect(icon).toHaveText('schedule');
  await expect(icon).toHaveCSS('font-size', '18px');
  await composer.locator('.accept-date').click();
  await expect(date.locator('mat-icon')).toHaveText('schedule');
  await entry.press('Enter');
  await expect(page.locator('.due-date mat-icon')).toHaveText('schedule');
});

test('the due date calendar opens next to its button and stays on screen', async ({
  page,
  book,
}) => {
  for (const [width, height] of [
    [1440, 900],
    [720, 900],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(`/logbooks/${book.id}/dashboard`);
    if (width < 768) {
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await page
        .getByRole('navigation', { name: 'Logbook sections' })
        .getByRole('button', { name: /^Tasks/ })
        .click();
    }
    await quickEntry(page);
    // The page behind a modal calendar is hidden from the accessibility tree.
    const button = page.locator('app-task-composer button[aria-label="Due date"]');
    await button.click();
    const calendar = page.getByRole('dialog', { name: 'Due date', exact: true });
    await expect(calendar.locator('mat-calendar')).toBeVisible();
    await expect(calendar.locator('.mat-calendar-body-active')).toBeFocused();
    const origin = (await button.boundingBox())!;
    const box = (await calendar.boundingBox())!;
    const gap =
      box.y >= origin.y ? box.y - (origin.y + origin.height) : origin.y - (box.y + box.height);
    expect(gap, `${width}px`).toBeGreaterThanOrEqual(0);
    expect(gap, `${width}px`).toBeLessThanOrEqual(8);
    expect(Math.abs(box.x - origin.x), `${width}px`).toBeLessThanOrEqual(8);
    expect(box.width, `${width}px`).toBeLessThanOrEqual(260);
    expect(box.x + box.width, `${width}px`).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
    await expect(calendar).toHaveCount(0);
    await expect(button).toBeFocused();
  }
});

test('the due date calendar keeps Apply reachable in a short window', async ({ page, book }) => {
  await page.setViewportSize({ width: 1280, height: 360 });
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await quickEntry(page);
  const composer = page.locator('app-task-composer');
  await composer.locator('button[aria-label="Due date"]').click();
  const calendar = page.getByRole('dialog', { name: 'Due date', exact: true });
  await expect(calendar.locator('mat-calendar')).toBeVisible();
  const box = (await calendar.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(360);
  await calendar.getByRole('button', { name: 'Tomorrow' }).click();
  await calendar.getByRole('button', { name: 'Apply' }).click({ timeout: 3000 });
  await expect(calendar).toHaveCount(0);
  await expect(composer.getByRole('button', { name: 'Remove due date' })).toBeVisible();
});

test('changing the month keeps the calendar actions in place and in view', async ({
  page,
  book,
}) => {
  // January 2027 needs five rows of days, March needs six.
  await page.clock.setFixedTime(new Date('2027-01-15T10:00:00'));
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await quickEntry(page);
  await page.locator('app-task-composer button[aria-label="Due date"]').click();
  const calendar = page.getByRole('dialog', { name: 'Due date', exact: true });
  const apply = calendar.getByRole('button', { name: 'Apply' });
  await expect(calendar).toContainText('JAN 2027');
  const { y } = (await apply.boundingBox())!;
  for (const month of ['FEB 2027', 'MAR 2027']) {
    await calendar.getByRole('button', { name: 'Next month' }).click();
    await expect(calendar).toContainText(month);
  }
  await expect(apply).toBeInViewport({ ratio: 1 });
  expect(Math.abs((await apply.boundingBox())!.y - y)).toBeLessThan(1);
});

test('the Add widget shortcut stays off while the due date calendar is open', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await quickEntry(page);
  await page.locator('app-task-composer button[aria-label="Due date"]').click();
  const calendar = page.getByRole('dialog', { name: 'Due date', exact: true });
  await expect(calendar.locator('mat-calendar')).toBeVisible();
  const menu = page.locator('.mat-mdc-menu-panel');
  await page.keyboard.press('Control+Shift+D');
  await expect(calendar).toBeVisible();
  await expect(menu).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(calendar).toHaveCount(0);
  // Without the calendar the same keys open the Add widget menu.
  await page.keyboard.press('Control+Shift+D');
  await expect(menu).toBeVisible();
});

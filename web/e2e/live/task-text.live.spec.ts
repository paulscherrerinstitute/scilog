import { test, expect, reloadTimeline } from './fixtures';
import { quickEntry, taskCreator, taskMenu } from './task-helpers';

test('multiline quick entry and double-click editing preserve newlines after reload', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const entry = await quickEntry(page);
  await entry.fill('Align detector');
  await entry.press('Shift+Enter');
  await entry.pressSequentially('Record reference');
  await expect(entry).toHaveValue('Align detector\nRecord reference');
  await expect(page.locator('app-task')).toHaveCount(0);
  await entry.press('Enter');
  await expect(entry).toHaveValue('');
  await entry.press('Escape');
  const text = page.locator('app-task .task-text');
  await expect(text).toHaveText('Align detector\nRecord reference', { useInnerText: true });
  await expect(text).toHaveCSS('white-space', 'pre-wrap');
  await expect(text.locator('.task-title')).toHaveCSS('font-weight', '600');
  await expect(text.locator('.task-description')).toHaveCSS('font-weight', '400');
  const typography = await text.evaluate((element) => {
    const title = element.querySelector('.task-title')!;
    const body = element.querySelector('.task-description')!;
    const titleRange = document.createRange();
    titleRange.setStart(title.firstChild!, 0);
    titleRange.setEnd(title.firstChild!, 1);
    const bodyRange = document.createRange();
    bodyRange.setStart(body.firstChild!, 0);
    bodyRange.setEnd(body.firstChild!, 1);
    return {
      titleSize: parseFloat(getComputedStyle(title).fontSize),
      bodySize: parseFloat(getComputedStyle(body).fontSize),
      indent: Math.abs(titleRange.getBoundingClientRect().x - bodyRange.getBoundingClientRect().x),
    };
  });
  expect(typography.bodySize).toBeLessThan(typography.titleSize);
  expect(typography.indent).toBeLessThan(1);
  await text.dblclick();
  const editor = page.getByRole('textbox', { name: 'Task text', exact: true });
  await expect(editor).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await editor.fill('Align detector again');
  await editor.press('Shift+Enter');
  await editor.pressSequentially('Save reference frames');
  await expect(editor).toHaveValue('Align detector again\nSave reference frames');
  await editor.press('Enter');
  await expect(editor).toHaveCount(0);
  await expect(text).toHaveText('Align detector again\nSave reference frames', {
    useInnerText: true,
  });
  await reloadTimeline(page);
  await expect(text).toHaveText('Align detector again\nSave reference frames', {
    useInnerText: true,
  });
  const response = await book.api.get('tasks', {
    params: { filter: JSON.stringify({ where: { parentId: book.id } }) },
  });
  const [stored] = await response.json();
  expect(stored.content).toBe('Align detector again\nSave reference frames');
  await text.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await taskMenu(page, 'Align detector again Save reference frames', 'Task details');
  await expect(page.getByRole('heading', { name: 'Task details', exact: true })).toBeVisible();
});

test('description bullets render after reload and keep editable plain text', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const entry = await quickEntry(page);
  const content = 'Prepare beamline\n- Check vacuum pressure\n* Align detector';
  await entry.fill(content);
  await entry.press('Enter');
  await expect(entry).toHaveValue('');
  await reloadTimeline(page);
  const text = page.locator('app-task .task-text');
  const bullets = text.locator('.bullet');
  await expect(bullets).toHaveText(['Check vacuum pressure', 'Align detector']);
  await expect(bullets.first()).toHaveCSS('display', 'list-item');
  await expect(bullets.first()).toHaveCSS('list-style-type', 'disc');
  await bullets.last().dblclick();
  await expect(page.getByRole('textbox', { name: 'Task text', exact: true })).toHaveValue(content);
});

test('tasks without content remain editable and do not hide later rows', async ({ page, book }) => {
  const response = await book.api.post('tasks', { data: { parentId: book.id, isDone: false } });
  expect(response.ok()).toBeTruthy();
  const { id } = await response.json();
  await taskCreator(book)('Normal task');
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await expect(page.locator('.task-title')).toHaveText(['', 'Normal task']);
  await page.locator(`[data-task-id="${id}"] .task-text`).focus();
  await page.keyboard.press('Enter');
  const edit = page.getByRole('textbox', { name: 'Task text' });
  await edit.fill('Recovered');
  await edit.press('Enter');
  await expect(edit).toHaveCount(0);
  await reloadTimeline(page);
  await expect(page.locator('.task-title')).toHaveText(['Recovered', 'Normal task']);
});

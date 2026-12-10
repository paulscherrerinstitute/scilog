import { test, expect, reloadTimeline } from './fixtures';

test('multiline quick entry and double-click editing preserve newlines after reload', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await page
    .getByRole('region', { name: 'No section', exact: true })
    .getByRole('button', { name: 'Add task', exact: true })
    .click();
  const entry = page.getByRole('combobox', { name: 'New task', exact: true });
  await entry.fill('Align detector');
  await entry.press('Shift+Enter');
  await entry.pressSequentially('Record reference');
  await expect(entry).toHaveValue('Align detector\nRecord reference');
  await expect(page.locator('app-task')).toHaveCount(0);
  await entry.press('Enter');
  await expect(entry).toHaveValue('');
  await entry.press('Escape');
  const text = page.locator('app-task .task-text');
  await expect(text).toHaveText('Align detector\nRecord reference');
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
    bodyRange.setStart(body.firstChild!, 1);
    bodyRange.setEnd(body.firstChild!, 2);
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
  await expect(text).toHaveText('Align detector again\nSave reference frames');
  await reloadTimeline(page);
  await expect(text).toHaveText('Align detector again\nSave reference frames');
  const response = await book.api.get('tasks', {
    params: { filter: JSON.stringify({ where: { parentId: book.id } }) },
  });
  const [stored] = await response.json();
  expect(stored.content).toBe('Align detector again\nSave reference frames');
  await text.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page
    .getByRole('button', {
      name: 'More actions for Align detector again Save reference frames',
      exact: true,
    })
    .click();
  await page.getByRole('menuitem', { name: 'Task details', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Task details', exact: true })).toBeVisible();
});

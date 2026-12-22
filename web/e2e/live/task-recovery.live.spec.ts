import { test, expect, reloadTimeline } from './fixtures';
import { quickEntry, taskCreator } from './task-helpers';

test('a pending save stays in its original section and a failed attempt is retryable', async ({
  page,
  book,
}) => {
  await taskCreator(book)('Scans', book.id, { kind: 'section' });
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const widget = page.locator('app-tasks');
  const input = await quickEntry(page);
  const other = widget
    .getByRole('region', { name: 'Scans' })
    .getByRole('button', { name: 'Add task' });
  let release!: () => void;
  const delay = new Promise<void>((resolve) => (release = resolve));
  let attempts = 0;
  await page.route('**/tasks', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    if (++attempts === 1) {
      await delay;
      return route.abort();
    }
    return route.continue();
  });
  await input.fill('Collect sample A');
  await input.press('Enter');
  try {
    await expect.poll(() => attempts).toBe(1);
    await expect(other).toBeDisabled();
    await expect(input).not.toBeEditable();
    await input.press('Enter');
  } finally {
    release();
  }
  await expect(widget.getByRole('alert')).toContainText('draft is kept');
  await expect(input).toHaveValue('Collect sample A');
  await expect(other).toBeEnabled();
  await input.press('Enter');
  await expect(input).toHaveValue('');
  expect(attempts).toBe(2);
  const stored = await book.api.get('tasks', {
    params: {
      filter: JSON.stringify({ where: { parentId: book.id, content: 'Collect sample A' } }),
    },
  });
  expect(await stored.json()).toHaveLength(1);
});

test('dismissed dates stay literal through capture, inline edit and reload', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const widget = page.locator('app-tasks');
  const input = await quickEntry(page);
  await input.fill('Review tomorrow');
  const date = widget.getByRole('button', { name: 'Dismiss date suggestion' });
  await date.click();
  await input.press('End');
  await input.pressSequentially(' with team p2');
  await input.press('Shift+Enter');
  await input.pressSequentially('#beam');
  const suggestions = widget.getByRole('listbox', { name: 'Tags' });
  await expect(suggestions).toBeVisible();
  await input.press('Escape');
  await expect(suggestions).toHaveCount(0);
  await expect(input).toHaveValue('Review tomorrow with team p2\n#beam');
  await input.pressSequentially('s');
  await input.press('Enter');
  await expect(input).toHaveValue('Review tomorrow with team p2\n#beams ');
  await expect(date).toHaveCount(0);
  await input.press('Enter');
  await expect(input).toHaveValue('');
  await input.press('Escape');
  await widget.locator('.task-text').dblclick();
  const editor = widget.getByRole('textbox', { name: 'Task text' });
  await expect(editor).toHaveValue('Review tomorrow with team p2 #beams');
  await editor.press('End');
  await editor.pressSequentially(' Friday');
  await expect(date).toBeVisible();
  await date.click();
  await editor.press('Enter');
  await expect(editor).toHaveCount(0);
  await reloadTimeline(page);
  await expect(widget.locator('.task-text')).toHaveText('Review tomorrow with team p2 Friday');
  await expect(widget.locator('.due-date')).toHaveCount(0);
  await expect(widget.getByRole('button', { name: 'Filter by tag beams' })).toBeVisible();
});

test('nesting reveals the moved task, restores focus and supports filtering from details', async ({
  page,
  book,
}) => {
  const create = taskCreator(book);
  await create('First');
  await create('Second', book.id, { tags: ['beam'] });
  await create('Other');
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const grip = page.getByRole('button', { name: 'Drag Second', exact: true });
  await grip.press('Alt+ArrowRight');
  await expect(page.getByRole('button', { name: 'Collapse First', exact: true })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(grip).toBeFocused();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(page.getByRole('button', { name: 'Collapse First', exact: true })).toHaveCount(0);
  await expect(grip).toBeFocused();
  const menu = page.getByRole('button', { name: 'More actions for Second' });
  await menu.click();
  await page.getByRole('menuitem', { name: /^Indent/ }).click();
  await expect(page.getByRole('button', { name: 'Collapse First', exact: true })).toBeVisible();
  await expect(grip).toBeFocused();
  await menu.click();
  await page.getByRole('menuitem', { name: 'Task details' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Filter by tag beam' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.tag-filter')).toContainText('beam');
  await expect(page.getByText('Other', { exact: true })).toHaveCount(0);
  await expect(grip).toBeVisible();
});

test('Escape keeps only the selected phrase literal in quick entry and inline edits', async ({
  page,
  book,
}) => {
  await taskCreator(book)('Scans', book.id, { kind: 'section' });
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const widget = page.locator('app-tasks');
  const entry = await quickEntry(page);
  const highlights = widget.locator('app-task-highlights [data-field]');
  const text = 'Align tomorrow at 14:00 #one #two /Scans';
  await entry.fill(text);
  await expect(highlights).toHaveText(['tomorrow at 14:00', '#one', '#two', '/Scans']);
  await entry.press('Escape');
  await expect(widget.getByRole('listbox', { name: /^(Tags|Sections)$/ })).toHaveCount(0);
  await expect(highlights).toHaveCount(4);
  await entry.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(10, 10));
  await entry.press('Escape');
  await expect(highlights).toHaveText(['#one', '#two', '/Scans']);
  await expect(entry).toHaveValue(text);
  await expect(entry).toBeFocused();
  await entry.press('Enter');
  await expect(entry).toHaveValue('');
  await entry.press('Escape');
  const row = widget.getByRole('region', { name: 'Scans' }).locator('.task-text');
  await expect(row).toHaveText('Align tomorrow at 14:00');
  await row.dblclick();
  const editor = widget.getByRole('textbox', { name: 'Task text' });
  await expect(highlights).toHaveText(['#one', '#two']);
  await editor.press('Home');
  await editor.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 0));
  await editor.press('Escape');
  await expect(highlights).toHaveText(['#one']);
  await expect(editor).toBeFocused();
  await editor.press('Enter');
  await expect(editor).toHaveCount(0);
  await reloadTimeline(page);
  await expect(row).toHaveText('Align tomorrow at 14:00 #two');
  await expect(widget.locator('.due-date')).toHaveCount(0);
  await expect(widget.getByRole('button', { name: 'Filter by tag one' })).toBeVisible();
  await expect(widget.getByRole('button', { name: 'Filter by tag two' })).toHaveCount(0);
});

test('a late title edit preserves a new label', async ({ page, book }) => {
  const id = await taskCreator(book)('Original');
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await page.locator('.task-text').dblclick();
  const editor = page.getByRole('textbox', { name: 'Task text', exact: true });
  await editor.fill('My title');
  const url = `tasks/${id}`;
  const other = await book.api.patch(url, { data: { content: 'Other title', tags: ['beam'] } });
  expect(other.status()).toBe(204);
  await editor.press('Enter');
  const read = async () => (await book.api.get(url)).json();
  await expect.poll(read).toMatchObject({ content: 'My title', tags: ['beam'] });
  await expect(page.locator('.task-title')).toHaveText('My title');
});

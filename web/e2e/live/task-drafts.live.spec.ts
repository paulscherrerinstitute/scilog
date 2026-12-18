import { test, expect } from './fixtures';
import { quickEntry, taskCreator, taskMenu } from './task-helpers';

test('task details keeps each parent’s draft through navigation and saves to the right parent', async ({
  page,
  book,
}) => {
  const create = taskCreator(book);
  const alpha = await create('Alpha');
  const beta = await create('Beta', alpha);
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await taskMenu(page, 'Alpha', 'Task details');
  const dialog = page.getByRole('dialog');
  const entry = (name: string) => dialog.getByRole('combobox', { name: 'New subtask for ' + name });
  await dialog.getByRole('button', { name: 'Add subtask', exact: true }).click();
  await entry('Alpha').fill('Alpha draft tomorrow');
  await dialog.getByRole('button', { name: 'Dismiss date suggestion' }).click();
  await dialog.getByRole('button', { name: 'More actions for Beta' }).click();
  await page.getByRole('menuitem', { name: 'Add subtask' }).click();
  await expect(entry('Beta')).toHaveValue('');
  await entry('Beta').fill('Beta draft');
  await dialog.getByRole('button', { name: 'Alpha', exact: true }).click();
  await expect(entry('Alpha')).toHaveValue('Alpha draft tomorrow');
  await expect(dialog.getByRole('button', { name: 'Dismiss date suggestion' })).toHaveCount(0);
  await entry('Alpha').press('Enter');
  await expect(entry('Alpha')).toHaveValue('');
  await dialog.getByRole('button', { name: 'Close task details' }).click();
  await expect(dialog).toHaveCount(0);
  await taskMenu(page, 'Alpha', 'Task details');
  await dialog.getByRole('button', { name: 'More actions for Beta' }).click();
  await page.getByRole('menuitem', { name: 'Task details' }).click();
  await expect(entry('Beta')).toHaveValue('Beta draft');
  await entry('Beta').press('Enter');
  await expect(entry('Beta')).toHaveValue('');

  for (const [parentId, content] of [
    [alpha, 'Alpha draft tomorrow'],
    [beta, 'Beta draft'],
  ]) {
    const response = await book.api.get('tasks', {
      params: { filter: JSON.stringify({ where: { parentId, content } }) },
    });
    expect(await response.json()).toHaveLength(1);
  }
});

test('deleting a section discards its hidden drafts without an extra prompt and keeps other drafts', async ({
  page,
  book,
}) => {
  const create = taskCreator(book);
  const section = await create('Prep', book.id, { kind: 'section' });
  await create('Initial', section);
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const panel = page.locator('app-tasks');
  const prompts: string[] = [];
  page.on('dialog', async (dialog) => {
    prompts.push(dialog.message());
    await dialog.dismiss();
  });
  const protectedDraft = () =>
    page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await panel.locator('.task-text').dblclick();
  const edit = panel.getByRole('textbox', { name: 'Task text' });
  await edit.fill('Unsaved edit');
  await panel.getByRole('button', { name: 'Collapse section Prep' }).click();
  await expect(edit).toHaveCount(0);
  expect(await protectedDraft()).toBe(true);
  await panel.getByRole('button', { name: 'Expand section Prep' }).click();
  await expect(edit).toHaveValue('Unsaved edit');

  const entry = await quickEntry(page);
  await entry.fill('Outside section');
  const inside = await quickEntry(page, 'Prep');
  await expect(inside).toHaveValue('');
  await inside.fill('Inside section');
  await panel.getByRole('button', { name: 'Section options for Prep' }).click();
  await page.getByRole('menuitem', { name: 'Delete section' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Delete section', exact: true })
    .click();
  await expect(panel.getByRole('region', { name: 'Prep' })).toHaveCount(0);
  await expect(panel.getByRole('combobox')).toHaveCount(0);
  expect(prompts).toEqual([]);
  const restored = await quickEntry(page);
  await expect(restored).toHaveValue('Outside section');
  await restored.press('Escape');
  await expect(restored).toHaveCount(0);
  expect(await protectedDraft()).toBe(false);
});

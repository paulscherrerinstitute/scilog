import { test, expect, reloadTimeline } from './fixtures';
import { taskCreator } from './task-helpers';

test('dragging a parent reorders the whole subtree and survives reload', async ({ page, book }) => {
  const create = taskCreator(book);
  const first = await create('First parent');
  const child = await create('Child in subtree', first);
  await create('Grandchild in subtree', child);
  const second = await create('Second parent');
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await page.getByRole('button', { name: 'Expand First parent', exact: true }).click();
  await page.getByRole('button', { name: 'Expand Child in subtree', exact: true }).click();
  const source = await page
    .getByRole('button', { name: 'Drag First parent', exact: true })
    .boundingBox();
  const destination = await page.locator(`.task-row[data-task-id="${second}"]`).boundingBox();
  await page.mouse.move(source!.x + source!.width / 2, source!.y + source!.height / 2);
  await page.mouse.down();
  await page.mouse.move(destination!.x - 10, destination!.y + destination!.height * 0.75, {
    steps: 10,
  });
  await expect(page.locator('.drop-status')).toHaveText('Move after Second parent');
  await page.mouse.up();
  const titles = page.locator('.task-row .task-text');
  await expect(titles).toHaveText([
    'Second parent',
    'First parent',
    'Child in subtree',
    'Grandchild in subtree',
  ]);
  await reloadTimeline(page);
  await expect(titles).toHaveText([
    'Second parent',
    'First parent',
    'Child in subtree',
    'Grandchild in subtree',
  ]);
});

for (const direction of ['Up', 'Down']) {
  test(`Alt+Arrow${direction} moves past hidden completed siblings in one step`, async ({
    page,
    book,
  }) => {
    const create = taskCreator(book);
    await create('First');
    await create('Done', book.id, { isDone: true });
    await create('Second');
    await page.goto(`/logbooks/${book.id}/dashboard`);
    const titles = page.locator('app-tasks .task-title');
    await expect(titles).toHaveText(['First', 'Done', 'Second']);
    await page.getByRole('button', { name: 'Show completed tasks', exact: true }).click();
    await expect(titles).toHaveText(['First', 'Second']);
    const name = direction === 'Up' ? 'Drag Second' : 'Drag First';
    await page.getByRole('button', { name, exact: true }).press(`Alt+Arrow${direction}`);
    await expect(titles).toHaveText(['Second', 'First']);
    await reloadTimeline(page);
    await expect(titles).toHaveText(['Second', 'First']);
  });
}

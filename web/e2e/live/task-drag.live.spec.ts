import { test, expect, reloadTimeline } from './fixtures';

test('dragging a parent reorders the whole subtree and survives reload', async ({ page, book }) => {
  const create = async (content: string, parentId = book.id) => {
    const response = await book.api.post('tasks', {
      data: { content, parentId, isDone: false, snippetType: 'task' },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).id as string;
  };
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
  // Hold through the configured drag-activation delay before moving.
  await page.waitForTimeout(200);
  await page.mouse.move(destination!.x - 10, destination!.y + destination!.height * 0.75, {
    steps: 10,
  });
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

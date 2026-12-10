import { test, expect, reloadTimeline, waitForEditorLayout } from './fixtures';
import { richTextEditor } from './rich-text-editor';

async function showCompleted(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Task display options', exact: true }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Show completed', exact: true }).click();
}

async function taskMenu(page: import('@playwright/test').Page, title: string, action: string) {
  await page.getByRole('button', { name: `More actions for ${title}`, exact: true }).click();
  await page.getByRole('menuitem', { name: action, exact: true }).click();
}

test('real tasks synchronize and dashboard settings survive reload', async ({
  page,
  context,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const observer = await context.newPage();
  await observer.goto(`/logbooks/${book.id}/dashboard`);
  await expect(observer.getByRole('button', { name: 'Add task', exact: true })).toBeVisible();
  await showCompleted(page);
  await showCompleted(observer);
  const title = `Check detector ${Date.now()}`;
  await page.getByRole('button', { name: 'Add task', exact: true }).click();
  await page.getByRole('combobox', { name: 'New task', exact: true }).fill(title);
  await page.getByRole('combobox', { name: 'New task', exact: true }).press('Enter');
  const remoteTask = observer.locator('app-task').filter({ hasText: title });
  await expect(remoteTask).toBeVisible();
  await page.locator('app-task').filter({ hasText: title }).getByRole('checkbox').check();
  await expect(remoteTask.getByRole('checkbox')).toBeChecked();
  await reloadTimeline(observer);
  await expect(
    observer.locator('app-task').filter({ hasText: title }).getByRole('checkbox'),
  ).toBeChecked();
  await page.getByRole('button', { name: `More actions for ${title}`, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete task', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete task', exact: true }).click();
  await expect(remoteTask).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit dashboard' }).click();
  await page
    .locator('gridster-item')
    .last()
    .locator('button')
    .filter({ has: page.locator('mat-icon', { hasText: /^delete$/ }) })
    .click();
  const saved = page.waitForResponse(
    (response) => response.request().method() === 'PATCH' && response.url().includes('/views/'),
  );
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  expect((await saved).ok()).toBeTruthy();
  await reloadTimeline(page);
  await expect(page.locator('gridster-item')).toHaveCount(1);
});

test('nested subtasks filter with ancestors, edit inline, synchronize and confirm subtree deletion', async ({
  page,
  context,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const observer = await context.newPage();
  await observer.goto(`/logbooks/${book.id}/dashboard`);
  await expect(observer.getByRole('button', { name: 'Add task', exact: true })).toBeVisible();
  await showCompleted(page);
  await showCompleted(observer);
  const parentTitle = `Parent ${Date.now()}`;
  const childTitle = `Child ${Date.now()}`;
  const grandchildTitle = `Grandchild ${Date.now()}`;
  const editedTitle = `Edited ${grandchildTitle}`;
  const row = (target: typeof page, title: string) =>
    target.locator('.task-row').filter({ has: target.getByText(title, { exact: true }) });
  const expand = (target: typeof page, title: string) =>
    target.getByRole('button', { name: `Expand ${title}`, exact: true }).click();
  const addChild = async (title: string, child: string) => {
    await taskMenu(page, title, 'Add subtask');
    const input = page.getByRole('combobox', { name: `New subtask for ${title}`, exact: true });
    await input.fill(child);
    await input.press('Enter');
    await expect(row(page, child)).toBeVisible();
  };
  const requestDeletion = async () => {
    await page
      .getByRole('button', { name: `More actions for ${parentTitle}`, exact: true })
      .click();
    await page.getByRole('menuitem', { name: 'Delete task', exact: true }).click();
  };

  await page.getByRole('button', { name: 'Add task', exact: true }).click();
  await page.getByRole('combobox', { name: 'New task', exact: true }).fill(parentTitle);
  await page.getByRole('combobox', { name: 'New task', exact: true }).press('Enter');
  await expect(row(observer, parentTitle)).toBeVisible();
  await addChild(parentTitle, childTitle);
  await expand(observer, parentTitle);
  await expect(row(observer, childTitle)).toBeVisible();
  await addChild(childTitle, grandchildTitle);
  await expand(observer, childTitle);
  await row(page, grandchildTitle).getByRole('checkbox').check();
  await expect(row(observer, grandchildTitle).getByRole('checkbox')).toBeChecked();
  await expect(row(page, childTitle).locator('.progress')).toHaveText('1/1');

  await showCompleted(observer);
  await expect(row(observer, grandchildTitle)).toHaveCount(0);
  await expect(row(observer, parentTitle)).toBeVisible();
  await showCompleted(observer);
  await expect(row(observer, grandchildTitle)).toBeVisible();
  await taskMenu(page, grandchildTitle, 'Edit task');
  await page.getByRole('textbox', { name: 'Task text', exact: true }).fill('Discard this edit');
  await page.getByRole('textbox', { name: 'Task text', exact: true }).press('Escape');
  await expect(row(page, grandchildTitle)).toBeVisible();
  await taskMenu(page, grandchildTitle, 'Edit task');
  await page.getByRole('textbox', { name: 'Task text', exact: true }).fill(editedTitle);
  await page.getByRole('textbox', { name: 'Task text', exact: true }).press('Enter');
  await expect(row(observer, editedTitle)).toBeVisible();

  await reloadTimeline(observer);
  await expect(
    observer.getByRole('button', { name: `Collapse ${parentTitle}`, exact: true }),
  ).toBeVisible();
  await expect(
    observer.getByRole('button', { name: `Collapse ${childTitle}`, exact: true }),
  ).toBeVisible();
  await expect(row(observer, editedTitle).getByRole('checkbox')).toBeChecked();
  await row(observer, editedTitle).getByRole('checkbox').uncheck();
  await expect(row(page, editedTitle).getByRole('checkbox')).not.toBeChecked();
  await requestDeletion();
  await expect(page.getByRole('dialog')).toContainText('2 subtasks');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(row(page, parentTitle)).toBeVisible();
  await requestDeletion();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete task', exact: true }).click();
  for (const title of [parentTitle, childTitle, editedTitle]) {
    await expect(row(page, title)).toHaveCount(0);
    await expect(row(observer, title)).toHaveCount(0);
  }
  await expect(
    page.getByRole('button', { name: 'Post tasks to logbook', exact: true }),
  ).toHaveCount(0);
});

test('task details, subtree completion confirmation, Undo and hierarchy moves', async ({
  page,
  book,
}) => {
  const create = async (content: string, parentId = book.id, isDone = false) => {
    const response = await book.api.post('tasks', {
      data: { content, parentId, isDone, snippetType: 'task' },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).id as string;
  };
  const root = await create('Prepare beamline');
  const child = await create('Align detector', root);
  await create('Dark frames', child);
  await create('Already checked', root, true);
  const second = await create('Reference scan');
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const row = (title: string) =>
    page.locator('.task-row').filter({ has: page.getByText(title, { exact: true }) });
  await page.getByRole('button', { name: 'Expand Prepare beamline', exact: true }).click();
  await page.getByRole('button', { name: 'Expand Align detector', exact: true }).click();
  await row('Prepare beamline').getByRole('checkbox').check();
  const confirmation = page.getByRole('dialog');
  await expect(confirmation).toContainText('2 unfinished subtasks');
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(row('Prepare beamline').getByRole('checkbox')).not.toBeChecked();
  await row('Prepare beamline').getByRole('checkbox').check();
  await confirmation.getByRole('button', { name: 'Complete all', exact: true }).click();
  await expect(row('Prepare beamline')).toHaveCount(0);
  await expect(
    page.locator('mat-snack-bar-container').getByRole('button', { name: 'Undo', exact: true }),
  ).toBeVisible({ timeout: 3000 });
  await page
    .locator('mat-snack-bar-container')
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await expect(row('Dark frames')).toBeVisible();
  await showCompleted(page);
  await expect(row('Already checked').getByRole('checkbox')).toBeChecked();

  await page
    .getByRole('button', { name: 'More actions for Prepare beamline', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Task details', exact: true }).click();
  const details = page.getByRole('dialog');
  await expect(details.getByRole('heading', { name: 'Task details', exact: true })).toBeVisible();
  await details
    .getByRole('button', { name: 'More actions for Align detector', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Task details', exact: true }).click();
  await expect(details.getByRole('button', { name: 'Dark frames', exact: true })).toBeVisible();
  await details.getByRole('button', { name: 'Prepare beamline', exact: true }).click();
  await details.getByRole('button', { name: 'Add subtask', exact: true }).click();
  const input = details.getByRole('combobox', {
    name: 'New subtask for Prepare beamline',
    exact: true,
  });
  await input.fill('Check vacuum');
  await input.press('Enter');
  await expect(details.getByRole('button', { name: 'Check vacuum', exact: true })).toBeVisible();
  await expect(input).toHaveValue('');
  await input.press('Escape');
  await details.getByRole('button', { name: 'Close task details', exact: true }).click();

  await page
    .getByRole('button', { name: 'Drag Reference scan', exact: true })
    .press('Alt+ArrowRight');
  await expect
    .poll(async () => (await (await book.api.get(`tasks/${second}`)).json()).parentId)
    .toBe(root);
  await expect(row('Reference scan')).toBeVisible();
  await page
    .getByRole('button', { name: 'Drag Reference scan', exact: true })
    .press('Alt+ArrowLeft');
  await expect
    .poll(async () => (await (await book.api.get(`tasks/${second}`)).json()).parentId)
    .toBe(book.id);
  await page.getByRole('button', { name: 'Drag Reference scan', exact: true }).press('Alt+ArrowUp');
  await expect(page.locator('.task-row .task-text').first()).toHaveText('Reference scan');
  await reloadTimeline(page);
  await expect(page.locator('.task-row .task-text').first()).toHaveText('Reference scan');
});

test('editor remains usable after dashboard resizing', async ({ page, book }) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const input = richTextEditor(page.locator('app-logbook-item'));
  const editor = input.editable;
  await expect(editor).toBeVisible();
  const draft = 'Draft survives toolbar regrouping';
  await input.replaceText(draft);
  const toolbar = input.toolbar;
  await expect(toolbar).toBeVisible();
  const originalWidth = await editor.evaluate((element) => element.getBoundingClientRect().width);
  const viewport = page.viewportSize()!;
  for (const width of [1000, 1400, 1100, viewport.width]) {
    await page.setViewportSize({ ...viewport, width });
    await expect(toolbar).toBeVisible();
    if (width === 1000) {
      await expect
        .poll(() => editor.evaluate((element) => element.getBoundingClientRect().width))
        .not.toBe(originalWidth);
    }
    await waitForEditorLayout(page, editor, toolbar);
    await expect(editor).toContainText(draft);
  }
  await input.appendText(' formatted text', { bold: true });
  await expect(editor.locator('strong')).toContainText('formatted text');
  await waitForEditorLayout(page, editor, toolbar);
});

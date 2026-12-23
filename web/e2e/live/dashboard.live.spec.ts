import { apiURL, test, expect, reloadTimeline, waitForEditorLayout } from './fixtures';
import type { Page } from '@playwright/test';
import { quickEntry, taskCreator, taskMenu } from './task-helpers';
import { richTextEditor } from './rich-text-editor';

// A rendered dashboard can still be waiting for its task subscription.
async function openSyncedDashboard(page: Page, bookId: string, reload = false) {
  let ready = false;
  // Development servers also open a socket; listen for the application protocol.
  const observeSocket = (socket: import('@playwright/test').WebSocket) => {
    let taskSubscription: string | undefined;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (
        message.type === 'subscribe' &&
        message.logbookId === bookId &&
        message.config?.filter?.snippetType?.includes('task')
      ) {
        taskSubscription = message.subscriptionId;
      }
    });
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'joined' && message.subscriptionId === taskSubscription) ready = true;
    });
  };
  page.on('websocket', observeSocket);
  try {
    if (reload) await reloadTimeline(page);
    else await page.goto(`/logbooks/${bookId}/dashboard`);
    await expect.poll(() => ready, { message: 'Task subscription acknowledged' }).toBe(true);
  } finally {
    page.off('websocket', observeSocket);
  }
}

async function toggleCompleted(page: Page) {
  await page.getByRole('button', { name: 'Show completed tasks', exact: true }).click();
}

test('real tasks synchronize and dashboard settings survive reload', async ({
  page,
  context,
  book,
}) => {
  const observer = await context.newPage();
  await Promise.all([openSyncedDashboard(page, book.id), openSyncedDashboard(observer, book.id)]);
  const title = `Check detector ${Date.now()}`;
  const entry = await quickEntry(page);
  await entry.fill(title);
  await entry.press('Enter');
  const remoteTask = observer.locator('app-task').filter({ hasText: title });
  await expect(remoteTask).toBeVisible();
  await page.locator('app-task').filter({ hasText: title }).getByRole('checkbox').click();
  await expect(
    page.locator('app-task').filter({ hasText: title }).getByRole('checkbox'),
  ).toBeChecked();
  await expect(remoteTask.getByRole('checkbox')).toBeChecked();
  await openSyncedDashboard(observer, book.id, true);
  await expect(
    observer.locator('app-task').filter({ hasText: title }).getByRole('checkbox'),
  ).toBeChecked();
  await taskMenu(page, title, 'Delete task');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete task', exact: true }).click();
  await expect(remoteTask).toHaveCount(0);
  const tasks = page.getByRole('button', { name: /^Tasks/ });
  const input = await quickEntry(page);
  await input.fill('Keep this draft');
  await tasks.click();
  await expect(tasks).toHaveAttribute('aria-expanded', 'false');
  await expect(input).toBeHidden();
  await tasks.click();
  await expect(input).toHaveValue('Keep this draft');
  const side = page.locator('.dv-groupview-edge');
  await expect(side.getByRole('button', { name: 'Widget preferences' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Widget preferences' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit dashboard' })).toHaveCount(0);
  await expect(side.getByRole('button', { name: 'Remove widget' })).toHaveCount(0);
  await expect(input).toHaveValue('Keep this draft');
  const saved = page.waitForRequest((request) => {
    if (request.method() !== 'PATCH' || !request.url().endsWith('/views/' + book.viewId))
      return false;
    const layout = request.postDataJSON().configuration.dockviewLayout;
    return layout.edgeGroups.left.visible === false;
  });
  await side.getByRole('button', { name: 'Collapse Tasks' }).click();
  await expect(tasks).toHaveAttribute('aria-expanded', 'false');
  expect((await (await saved).response())?.ok()).toBeTruthy();
  await reloadTimeline(page);
  await expect(tasks).toHaveAttribute('aria-expanded', 'false');
  await tasks.click();
  await expect(page.locator('app-tasks')).toBeVisible();
});

test('nested subtasks filter with ancestors, edit inline, synchronize and confirm subtree deletion', async ({
  page,
  context,
  book,
}) => {
  const observer = await context.newPage();
  await Promise.all([openSyncedDashboard(page, book.id), openSyncedDashboard(observer, book.id)]);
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
  const requestDeletion = () => taskMenu(page, parentTitle, 'Delete task');

  const entry = await quickEntry(page);
  await entry.fill(parentTitle);
  await entry.press('Enter');
  await expect(row(observer, parentTitle)).toBeVisible();
  await addChild(parentTitle, childTitle);
  await expand(observer, parentTitle);
  await expect(row(observer, childTitle)).toBeVisible();
  await addChild(childTitle, grandchildTitle);
  await expand(observer, childTitle);
  // Completion is confirmed by the server before the controlled checkbox settles.
  await row(page, grandchildTitle).getByRole('checkbox').click();
  await expect(row(page, grandchildTitle).getByRole('checkbox')).toBeChecked();
  await expect(row(observer, grandchildTitle).getByRole('checkbox')).toBeChecked();
  await expect(row(page, childTitle).locator('.progress')).toHaveText('1/1');

  await toggleCompleted(observer);
  await expect(row(observer, grandchildTitle)).toHaveCount(0);
  await expect(row(observer, parentTitle)).toBeVisible();
  await toggleCompleted(observer);
  await expect(row(observer, grandchildTitle)).toBeVisible();
  await taskMenu(page, grandchildTitle, 'Edit task');
  await page.getByRole('textbox', { name: 'Task text', exact: true }).fill('Discard this edit');
  await page.getByRole('textbox', { name: 'Task text', exact: true }).press('Escape');
  await expect(row(page, grandchildTitle)).toBeVisible();
  await taskMenu(page, grandchildTitle, 'Edit task');
  await page.getByRole('textbox', { name: 'Task text', exact: true }).fill(editedTitle);
  await page.getByRole('textbox', { name: 'Task text', exact: true }).press('Enter');
  await expect(row(observer, editedTitle)).toBeVisible();

  await openSyncedDashboard(observer, book.id, true);
  await expect(
    observer.getByRole('button', { name: `Collapse ${parentTitle}`, exact: true }),
  ).toBeVisible();
  await expect(
    observer.getByRole('button', { name: `Collapse ${childTitle}`, exact: true }),
  ).toBeVisible();
  await expect(row(observer, editedTitle).getByRole('checkbox')).toBeChecked();
  await row(observer, editedTitle).getByRole('checkbox').click();
  await expect(row(observer, editedTitle).getByRole('checkbox')).not.toBeChecked();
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
});

test('task details, subtree completion confirmation, reopening and hierarchy moves', async ({
  page,
  book,
}) => {
  const create = taskCreator(book);
  const root = await create('Prepare beamline');
  const child = await create('Align detector', root);
  await create('Dark frames', child);
  await create('Already checked', root, { isDone: true });
  const second = await create('Reference scan');
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const row = (title: string) =>
    page.locator('.task-row').filter({ has: page.getByText(title, { exact: true }) });
  await page.getByRole('button', { name: 'Expand Prepare beamline', exact: true }).click();
  await page.getByRole('button', { name: 'Expand Align detector', exact: true }).click();
  const parentCheckbox = row('Prepare beamline').getByRole('checkbox');
  await expect(parentCheckbox).not.toBeChecked();
  await expect(parentCheckbox).toHaveJSProperty('indeterminate', false);
  await parentCheckbox.click();
  const confirmation = page.getByRole('dialog');
  await expect(confirmation).toContainText('2 unfinished subtasks');
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(parentCheckbox).not.toBeChecked();
  await expect(parentCheckbox).toHaveJSProperty('indeterminate', false);
  await parentCheckbox.click();
  await confirmation.getByRole('button', { name: 'Complete all', exact: true }).click();
  await expect(parentCheckbox).toBeChecked();
  await expect(row('Dark frames').getByRole('checkbox')).toBeChecked();
  await expect(page.locator('mat-snack-bar-container')).toHaveCount(0);
  await row('Dark frames').getByRole('checkbox').click();
  await expect(row('Align detector').getByRole('checkbox')).not.toBeChecked();
  await expect(parentCheckbox).not.toBeChecked();
  await expect(parentCheckbox).toHaveJSProperty('indeterminate', false);
  await expect(row('Dark frames').getByRole('checkbox')).not.toBeChecked();
  await expect(row('Already checked').getByRole('checkbox')).toBeChecked();

  await taskMenu(page, 'Prepare beamline', 'Task details');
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

  const grip = page.getByRole('button', { name: 'Drag Reference scan', exact: true });
  const move = async (key: string, parentId: string) => {
    await grip.press(key);
    await expect
      .poll(async () => (await (await book.api.get(`tasks/${second}`)).json()).parentId)
      .toBe(parentId);
    // The write is visible to the API before the widget finishes reloading the tree.
    await expect(page.locator('app-tasks .task-container')).toHaveAttribute('aria-busy', 'false');
    await expect(grip).toBeFocused();
  };
  await move('Alt+ArrowRight', root);
  await move('Alt+ArrowLeft', book.id);
  await grip.press('Alt+ArrowUp');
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

test('a delayed completion blocks duplicate clicks and can be reversed after saving', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const input = await quickEntry(page);
  await input.fill('Rapid edits');
  await input.press('Enter');
  const toggle = page.locator('app-task').filter({ hasText: 'Rapid edits' }).getByRole('checkbox');
  await expect(toggle).toBeVisible();
  const values: boolean[] = [];
  let release: () => void;
  const blocked = new Promise<void>((resolve) => (release = resolve));
  await page.route(apiURL + 'tasks/*/completion', async (route) => {
    if (route.request().method() === 'PATCH') {
      values.push(route.request().postDataJSON().isDone);
      if (values.length === 1) await blocked;
    }
    await route.continue();
  });
  try {
    await toggle.check();
    await expect.poll(() => values).toEqual([true]);
    await expect(toggle).toBeDisabled();
    expect(values).toEqual([true]);
  } finally {
    release();
  }
  await expect(toggle).toBeEnabled();
  await toggle.uncheck();
  await expect.poll(() => values).toEqual([true, false]);
  await expect
    .poll(async () => {
      const response = await book.api.get('tasks', {
        params: { filter: JSON.stringify({ where: { parentId: book.id } }) },
      });
      expect(response.ok()).toBeTruthy();
      return (await response.json()).map((task: { isDone: boolean }) => task.isDone);
    })
    .toEqual([false]);
  await reloadTimeline(page);
  await expect(toggle).toBeVisible();
  await expect(toggle).not.toBeChecked();
});

test('reselecting the current phone logbook keeps the newest entry in view', async ({
  page,
  book,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const entry = await book.api.post('basesnippets', {
    data: {
      parentId: book.id,
      ownerGroup: 'admin',
      snippetType: 'paragraph',
      textcontent: '<p>Reading</p>'.repeat(80) + '<p>Last reading</p>',
    },
  });
  expect(entry.ok()).toBeTruthy();
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const last = page.getByText('Last reading', { exact: true });
  await expect(last).toBeInViewport();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const nav = page.getByRole('navigation', { name: 'Logbook sections' });
  await nav.getByRole('button', { name: 'Logbook', exact: true }).click();
  await expect(nav).toBeHidden();
  await expect(last).toBeInViewport();
});

test('phone menu switches single widgets without loading Dockview', async ({ page, book }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await expect(page.locator('app-logbook-item')).toBeVisible();
  await expect(page.locator('.dv-shell')).toHaveCount(0);
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  await menu.click();
  const nav = page.getByRole('navigation', { name: 'Logbook sections' });
  await expect(nav.getByText('Dashboard')).toHaveCount(0);
  await nav.getByRole('button', { name: /^Tasks/ }).click();
  await expect(nav).toBeHidden();
  await expect(page.locator('app-tasks')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Widget preferences' })).toHaveCount(0);
  const entry = await quickEntry(page);
  await entry.fill('Notes before switching');
  await expect(page.locator('app-logbook-item')).toBeHidden();
  await menu.click();
  await nav.getByRole('button', { name: 'Logbook', exact: true }).click();
  await expect(page.locator('app-logbook-item')).toBeVisible();
  await expect(page.locator('app-tasks')).toBeHidden();
  await menu.click();
  await nav.getByRole('button', { name: /^Tasks/ }).click();
  await expect(entry).toHaveValue('Notes before switching');
});

test('resizing and switching tabs keeps focus out of the editor', async ({ page, book }) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await page.getByRole('button', { name: 'Add widget' }).click();
  await page.getByRole('menuitem', { name: 'Logbook' }).click();
  const first = page.getByRole('tab', { name: 'Logbook view' });
  const second = page.getByRole('tab', { name: 'Logbook 2' });
  const editors = page.locator('app-logbook-item .ck-editor__editable');
  await expect(editors).toHaveCount(2);
  await editors.first().fill('First draft');
  await editors.last().fill('Second draft');

  const divider = page.locator('.dv-dockview .dv-sash.dv-enabled:visible').first();
  // Wait for the menu backdrop to release pointer events before using raw mouse coordinates.
  await divider.hover();
  const rect = await divider.boundingBox();
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 50, y, { steps: 8 });
  await expect(divider).toBeFocused();
  await page.mouse.up();
  await expect.poll(async () => (await divider.boundingBox()).x).toBeGreaterThan(rect.x + 40);
  await expect(page.locator('.composer:focus-within')).toHaveCount(0);

  await second.hover();
  await second.locator('.dash__grip').dragTo(first);
  await expect(page.locator('.dv-groupview:not(.dv-groupview-edge)')).toHaveCount(1);
  const visible = page.locator('app-logbook-item .ck-editor__editable:visible');
  const firstActive = (await first.getAttribute('aria-selected')) === 'true';
  for (const selectFirst of [!firstActive, firstActive]) {
    await visible.click();
    const tab = selectFirst ? first : second;
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(visible).toHaveText(selectFirst ? 'First draft' : 'Second draft');
    await expect(visible).not.toBeFocused();
  }
});

test('grouped widgets and the collapsed task panel survive reload', async ({ page, book }) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const tasks = page.getByRole('button', { name: /^Tasks/ });
  await expect(page.locator('app-tasks')).toBeVisible();
  await tasks.click();
  await expect(tasks).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: 'Add widget' }).click();
  await page.getByRole('menuitem', { name: 'Logbook' }).click();
  await expect(page.getByRole('tab', { name: 'Logbook 2' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit dashboard' })).toHaveCount(0);
  const groups = page.locator('.dv-groupview:not(.dv-groupview-edge)');
  await expect(groups).toHaveCount(2);
  const newTab = page.getByRole('tab', { name: 'Logbook 2' });
  const target = page.getByRole('tab', { name: 'Logbook view' });
  const source = groups.filter({ has: newTab });
  const draft = richTextEditor(page.locator('app-logbook-item').last());
  await draft.replaceText('Keep this draft when moving');
  await source.locator('.dv-void-container').dragTo(target);
  await source.getByRole('button', { name: 'Widget preferences' }).dragTo(target);
  const title = newTab.locator('.dv-default-tab-content');
  const grip = newTab.locator('.dash__grip');
  await expect(grip).toBeHidden();
  const before = await title.boundingBox();
  await title.hover();
  await expect(grip).toBeHidden();
  await expect(grip).toBeVisible();
  const handle = await grip.boundingBox();
  const tab = await newTab.boundingBox();
  expect(handle.x).toBeGreaterThanOrEqual(before.x + before.width);
  expect(handle.x + handle.width).toBeLessThanOrEqual(tab.x + tab.width);
  await expect(
    grip.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return document.elementFromPoint(rect.left + 2, rect.top + rect.height / 2) === element;
    }),
  ).resolves.toBe(true);
  expect(await title.boundingBox()).toEqual(before);
  await title.dragTo(target);
  await newTab.dragTo(target, { sourcePosition: { x: 6, y: 20 } });
  await expect(groups).toHaveCount(2);
  const saved = page.waitForRequest((request) => {
    if (request.method() !== 'PATCH' || !request.url().endsWith('/views/' + book.viewId))
      return false;
    const layout = request.postDataJSON().configuration.dockviewLayout;
    return layout.grid.root.data[0]?.data.views?.length === 2;
  });
  await title.hover();
  await expect(grip).toBeVisible();
  await grip.dragTo(target);
  await newTab.click();
  await expect(draft.editable).toContainText('Keep this draft when moving');
  await expect(groups).toHaveCount(1);
  expect((await (await saved).response())?.ok()).toBeTruthy();
  await reloadTimeline(page);
  await expect(newTab).toBeVisible();
  await expect(groups).toHaveCount(1);
  await expect(tasks).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('app-tasks')).toBeHidden();
  await page.getByRole('tab', { name: 'Logbook view' }).click();
  await expect(target).toHaveAttribute('aria-selected', 'true');
  await groups.getByRole('button', { name: 'Remove widget' }).click();
  await expect(page.getByRole('dialog')).toContainText('Remove Logbook view?');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await tasks.click();
  await expect(page.locator('app-tasks')).toBeVisible();
});

test('sidebar adds widgets directly and header removal protects existing content', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const add = page.getByRole('button', { name: 'Add widget', exact: true });
  const taskPanel = page.locator('.dv-groupview-edge');
  const rail = page.getByRole('navigation', { name: 'Logbook sections' });
  await expect(page.locator('app-tasks')).toBeVisible();
  await expect(rail.getByText('Dashboard', { exact: true })).toHaveCount(0);
  await expect(rail.getByText('Logbook', { exact: true })).toHaveCount(0);
  const edge = await taskPanel.boundingBox();
  const sidebar = await rail.boundingBox();
  expect(edge.x).toBeCloseTo(sidebar.x + sidebar.width, 0);
  await expect(page.locator('.dv-dockview')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await add.click();
  await expect(page.getByRole('menuitem', { name: 'Tasks' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Single entry' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Add widget' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('app-dashboard-item')).toHaveCount(2);
  await expect(taskPanel.getByRole('button', { name: 'Remove widget' })).toHaveCount(0);
  await taskPanel.getByRole('button', { name: 'Collapse Tasks' }).click();
  await expect(page.locator('app-tasks')).toBeHidden();
  await rail.getByRole('button', { name: /^Tasks/ }).click();
  await add.click();
  await page.getByRole('menuitem', { name: 'Logbook' }).click();
  const extra = page
    .locator('.dv-groupview')
    .filter({ has: page.getByRole('tab', { name: 'Logbook 2' }) });
  const remove = extra.getByRole('button', { name: 'Remove widget' });
  await remove.click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(remove).toBeVisible();
  await remove.click();
  await dialog.getByRole('button', { name: 'Remove widget' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('app-logbook-item')).toHaveCount(1);
  await expect(extra).toHaveCount(0);
  await expect(page.locator('app-tasks')).toBeVisible();
  await expect(page.locator('app-logbook-item')).toBeVisible();
});

test('renaming a tab updates its title and keeps its draft', async ({ page, book }) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const editor = richTextEditor(page.locator('app-logbook-item'));
  await editor.replaceText('Unsent entry');
  for (const title of ['Day shift', 'Night shift']) {
    await page.getByRole('button', { name: 'Widget preferences' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Title', { exact: true }).fill(title);
    const saved = page.waitForResponse(
      (r) => r.request().method() === 'PATCH' && r.url().includes('/views/'),
    );
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('tab', { name: title })).toBeVisible();
    expect((await saved).ok()).toBeTruthy();
    await expect(editor.editable).toContainText('Unsent entry');
  }
  await reloadTimeline(page);
  await expect(page.getByRole('tab', { name: 'Night shift' })).toBeVisible();
});

test('first save keeps the personal view selected and remembers collapsed Tasks', async ({
  page,
  book,
}) => {
  await expect(await book.api.delete(`views/${book.viewId}`)).toBeOK();
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await expect(page.locator('app-tasks')).toBeVisible();
  const saved = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().includes('/views'),
  );
  const tasks = page.getByRole('button', { name: /^Tasks/ });
  await tasks.click();
  const response = await saved;
  expect(response.ok()).toBeTruthy();
  const { configuration } = response.request().postDataJSON();
  expect(configuration.widgetConfig).toMatchObject([{ config: { general: { type: 'logbook' } } }]);
  expect(configuration.dockviewLayout.edgeGroups.left.visible).toBe(false);
  await page.getByRole('button', { name: 'Views', exact: true }).click();
  await expect(page.getByRole('menuitemradio')).toHaveAttribute('aria-checked', 'true');
  await reloadTimeline(page);
  await expect(tasks).toHaveAttribute('aria-expanded', 'false');
});

test('Tasks and widget order survive grouping, reordering and closing tabs', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const tasks = page.getByRole('button', { name: /^Tasks/ });
  const input = await quickEntry(page);
  const title = 'Align detector';
  const done = page.locator('app-task').filter({ hasText: title }).getByRole('checkbox');
  const tab = (name: string) => page.getByRole('tab', { name, exact: true });
  const tabs = page.getByRole('tab');
  const groups = page.locator('.dv-groupview:not(.dv-groupview-edge)');
  const dragBefore = async (source: string, target: string) => {
    await tab(source).hover();
    // The left half of a tab inserts before it.
    await tab(source)
      .locator('.dash__grip')
      .dragTo(tab(target), { targetPosition: { x: 10, y: 16 } });
  };
  await test.step('Complete a task and collapse the panel with a second draft', async () => {
    await input.fill(title);
    await input.press('Enter');
    await done.check();
    await quickEntry(page);
    await input.fill('Pending task');
    await page.getByRole('button', { name: 'Collapse Tasks' }).click();
    await expect(tasks).toHaveAttribute('aria-expanded', 'false');
    await expect(input).toBeHidden();
  });

  await test.step('Add two widgets and group them with the original logbook', async () => {
    for (const name of ['Logbook 2', 'Logbook 3']) {
      await page.getByRole('button', { name: 'Add widget' }).click();
      await expect(page.getByRole('menuitem', { name: 'Tasks' })).toHaveCount(0);
      await page.getByRole('menuitem', { name: 'Logbook' }).click();
      await expect(tab(name)).toBeVisible();
    }
    await expect(groups).toHaveCount(3);
    await dragBefore('Logbook 2', 'Logbook view');
    await expect(groups).toHaveCount(2);
    await dragBefore('Logbook 3', 'Logbook 2');
    await expect(groups).toHaveCount(1);
    await expect(tabs).toHaveText(['Logbook 3', 'Logbook 2', 'Logbook view']);
  });

  await test.step('Reorder tabs within the group and recover the task draft', async () => {
    await tasks.click();
    await expect(input).toHaveValue('Pending task');
    await expect(done).toBeChecked();
    await input.clear();
    const saved = page.waitForResponse((response) => {
      const request = response.request();
      if (request.method() !== 'PATCH' || !response.url().endsWith('/views/' + book.viewId))
        return false;
      const layout = request.postDataJSON().configuration.dockviewLayout;
      const order = layout.grid.root.data[0]?.data.views;
      return order?.length === 3 && layout.panels[order[0]].title === 'Logbook 2';
    });
    await dragBefore('Logbook 2', 'Logbook 3');
    await expect(tabs).toHaveText(['Logbook 2', 'Logbook 3', 'Logbook view']);
    expect((await saved).ok()).toBeTruthy();
    await reloadTimeline(page);
    await expect(tabs).toHaveText(['Logbook 2', 'Logbook 3', 'Logbook view']);
  });

  await test.step('Close the middle tab and verify the remaining order after reload', async () => {
    await tab('Logbook 3').click();
    await groups.getByRole('button', { name: 'Remove widget' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Remove Logbook 3?');
    const write = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' &&
        response.url().endsWith('/views/' + book.viewId) &&
        response.request().postDataJSON().configuration.widgetConfig.length === 2,
    );
    await dialog.getByRole('button', { name: 'Remove widget' }).click();
    await expect(tabs).toHaveText(['Logbook 2', 'Logbook view']);
    expect((await write).ok()).toBeTruthy();
    await reloadTimeline(page);
    await expect(tabs).toHaveText(['Logbook 2', 'Logbook view']);
    await expect(groups).toHaveCount(1);
    await expect(tasks).toHaveAttribute('aria-expanded', 'true');
    await expect(done).toBeChecked();
  });
});

test('drafts survive crossing the phone breakpoint in both directions', async ({ page, book }) => {
  await page.goto('/logbooks/' + book.id + '/dashboard');
  const task = await quickEntry(page);
  const editor = richTextEditor(page.locator('app-logbook-item')).editable;
  await task.fill('Task draft');
  await editor.fill('Entry draft');
  const width = (width: number) => page.setViewportSize({ width, height: 800 });
  await width(959);
  await expect(page.locator('.dv-shell')).toHaveCount(0);
  await page.getByText('Write an entry').click();
  const dialog = page.getByRole('dialog');
  const mobileEditor = dialog.locator('.ck-editor__editable').first();
  await mobileEditor.fill('Phone draft');
  await width(1024);
  await expect(page.locator('.dv-shell')).toHaveCount(1);
  await expect(mobileEditor).toHaveText('Phone draft');
  await expect(editor).toHaveText('Entry draft');
  // The mobile dialog hides the background from role queries while it stays open.
  const draft = page.locator('app-tasks').getByLabel('New task', { exact: true });
  await expect(draft).toBeVisible();
  await expect(draft).toHaveValue('Task draft');
});

test('each Tasks click takes effect even just before switching to a phone', async ({
  page,
  book,
}) => {
  await page.goto('/logbooks/' + book.id + '/dashboard');
  const tasks = page.getByRole('button', { name: /^Tasks/ });
  const input = page.locator('app-tasks');
  await expect(input).toBeVisible();
  const toggles: boolean[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().endsWith('/views/' + book.viewId)) {
      toggles.push(request.postDataJSON().configuration.dockviewLayout.edgeGroups.left.visible);
    }
  });
  await tasks.dblclick();
  await expect.poll(() => toggles).toEqual([false, true]);
  await expect(input).toBeVisible();
  await tasks.click();
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(page.getByText('Write an entry')).toBeVisible();
  await expect(input).toBeHidden();
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect(tasks).toHaveAttribute('aria-expanded', 'false');
  await expect(input).toBeHidden();
});

test('returning to desktop restores the selected tab and its draft', async ({ page, book }) => {
  await page.goto('/logbooks/' + book.id + '/dashboard');
  await page.getByRole('button', { name: 'Add widget' }).click();
  await page.getByRole('menuitem', { name: 'Logbook' }).click();
  const first = page.getByRole('tab', { name: 'Logbook view' });
  const second = page.getByRole('tab', { name: 'Logbook 2' });
  await second.hover();
  await second.locator('.dash__grip').dragTo(first);
  await expect(page.locator('.dv-groupview:not(.dv-groupview-edge)')).toHaveCount(1);
  const selected = (await first.getAttribute('aria-selected')) === 'true' ? second : first;
  await selected.click();
  await expect(selected).toHaveAttribute('aria-selected', 'true');
  const editable = page.locator('app-logbook-item .ck-editor__editable:visible');
  await editable.fill('Unfinished measurement');
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(page.locator('.dv-shell')).toHaveCount(0);
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect(selected).toHaveAttribute('aria-selected', 'true');
  await expect(editable).toHaveText('Unfinished measurement');
});

test('reject duplicate widget IDs and keep titles, drafts and removal actions separate', async ({
  page,
  book,
}) => {
  const response = await book.api.get('views/' + book.viewId);
  await expect(response).toBeOK();
  const { configuration } = await response.json();
  const original = configuration.widgetConfig[0];
  original.id = 'log';
  const another = structuredClone(original);
  another.config.general.title = 'Another logbook';
  configuration.widgetConfig.push(another);
  const duplicate = await book.api.patch('views/' + book.viewId, { data: { configuration } });
  expect(duplicate.status()).toBe(422);
  another.id = 'another';
  await expect(await book.api.patch('views/' + book.viewId, { data: { configuration } })).toBeOK();
  await page.goto('/logbooks/' + book.id + '/dashboard');
  const editors = page.locator('app-logbook-item .ck-editor__editable:visible');
  await expect(editors).toHaveCount(2);
  await editors.first().fill('Keep this draft');
  const extra = page
    .locator('.dv-groupview')
    .filter({ has: page.getByRole('tab', { name: 'Another logbook' }) });
  await extra.getByRole('button', { name: 'Remove widget' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Remove Another logbook?');
  await dialog.getByRole('button', { name: 'Remove widget' }).click();
  await expect(editors).toHaveCount(1);
  await expect(editors).toHaveText('Keep this draft');
  await expect(page.getByRole('tab', { name: 'Logbook view' })).toBeVisible();
});

test('Add widget shortcut respects preferences and search', async ({ page, book }) => {
  await page.goto('/logbooks/' + book.id + '/dashboard');
  const add = page.getByRole('menuitem', { name: 'Logbook' });
  const shortcut = () => page.keyboard.press('Control+Shift+d');
  await page.getByRole('button', { name: 'Widget preferences' }).click();
  const title = page.getByLabel('Title', { exact: true });
  await title.focus();
  await shortcut();
  await expect(title).toBeFocused();
  await expect(add).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.locator('button.searchButton').click();
  const search = page.getByPlaceholder('Search', { exact: true });
  await expect(search).toBeFocused();
  await shortcut();
  await expect(search).toBeFocused();
  await expect(add).toHaveCount(0);
  await page.getByRole('button', { name: 'Close search' }).click();
  await shortcut();
  await add.click();
  await expect(page.getByRole('tab', { name: 'Logbook 2' })).toBeVisible();
});

test('an empty phone view opens Tasks directly', async ({ page, book }) => {
  await expect(
    await book.api.patch('views/' + book.viewId, {
      data: { configuration: { isTemplate: false, widgetConfig: [] } },
    }),
  ).toBeOK();
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/logbooks/' + book.id + '/dashboard');
  await expect(page.locator('app-tasks')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add task', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Views', exact: true }).click();
  await expect(page.getByRole('menuitemradio')).toBeVisible();
});

test('removing the last feed reopens collapsed Tasks on desktop', async ({ page, book }) => {
  await page.goto('/logbooks/' + book.id + '/dashboard');
  const tasks = page.locator('app-tasks');
  await expect(tasks).toBeVisible();
  await page.getByRole('button', { name: 'Collapse Tasks' }).click();
  await expect(tasks).toBeHidden();
  await page.getByRole('button', { name: 'Remove widget' }).click();
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      response.url().includes('/views/') &&
      response.request().postDataJSON().configuration?.widgetConfig.length === 0,
  );
  await page.getByRole('dialog').getByRole('button', { name: 'Remove widget' }).click();
  expect((await saved).ok()).toBeTruthy();
  await expect(tasks).toBeVisible();
  await page.reload();
  await expect(tasks).toBeVisible();
});

test('only dragging the Tasks divider saves a new width', async ({ page, book }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto('/logbooks/' + book.id + '/dashboard');
  const side = page.locator('.dv-groupview-edge');
  const divider = page.locator(
    '.dv-shell > .dv-split-view-container > .dv-sash-container > .dv-sash:visible',
  );
  await expect(side).toBeVisible();
  const width = async () => Math.round((await side.boundingBox()).width);
  const initial = await width();
  expect(initial).toBeGreaterThanOrEqual(410);
  let writes = 0;
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().endsWith('/views/' + book.viewId)) {
      ++writes;
    }
  });
  await divider.click();
  const rect = await divider.boundingBox();
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 6 });
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' && response.url().endsWith('/views/' + book.viewId),
  );
  await page.mouse.up();
  expect((await saved).ok()).toBeTruthy();
  const resized = await width();
  expect(resized).toBeGreaterThan(initial + 45);
  expect(writes).toBe(1);
  await reloadTimeline(page);
  await expect.poll(width).toBe(resized);
});

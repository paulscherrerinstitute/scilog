import {
  test,
  expect,
  openTimeline,
  reloadTimeline,
  apiURL,
  frontendURL,
  principal,
  password,
} from './fixtures';
import { richTextEditor } from './rich-text-editor';

test('a task needs text, keeps no surrounding spaces and is added only by Enter', async ({
  page,
  book,
}) => {
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const field = page.getByPlaceholder('Add task');
  const tasks = page.locator('app-task');
  await expect(field).toBeVisible();

  await field.fill('   ');
  await field.press('Enter');
  await field.fill('  Check the detector  ');
  await field.press('Enter');
  await expect(tasks).toHaveCount(1);
  await expect(tasks.first()).toContainText('Check the detector');
  const saved = await book.api.get('tasks', {
    params: { filter: JSON.stringify({ where: { parentId: book.id } }) },
  });
  expect((await saved.json()).map((task: { content: string }) => task.content)).toEqual([
    'Check the detector',
  ]);

  await field.fill('Calibrate');
  await field.press('Shift+Enter');
  await page.waitForTimeout(500);
  await expect(tasks).toHaveCount(1);
  await field.press('Enter');
  await expect(tasks).toHaveCount(2);
});

test('a double click on Create logbook creates one logbook', async ({ page, book }) => {
  const name = `Created once ${Date.now()}`;
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url() === `${apiURL}logbooks`) {
      posts.push(request.url());
    }
  });
  await page.goto('/overview');
  await page.getByRole('button', { name: 'Add logbook' }).click();
  await page.getByRole('menuitem', { name: 'New logbook' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title', { exact: true }).fill(name);
  await dialog.getByLabel('Location', { exact: true }).click();
  await page.getByRole('option', { name: 'test', exact: true }).click();
  await dialog.getByLabel('Owner group', { exact: true }).fill('admin');
  try {
    await dialog.getByRole('button', { name: 'Create logbook', exact: true }).dblclick();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.cover__title').filter({ hasText: name })).toHaveCount(1);
    await page.waitForTimeout(500);
    expect(posts).toHaveLength(1);
  } finally {
    const found = await book.api.get('logbooks', {
      params: { filter: JSON.stringify({ where: { name } }) },
    });
    for (const logbook of await found.json()) {
      await expect(await book.api.delete(`logbooks/${logbook.id}`)).toBeOK();
    }
  }
});

test('the settings keep the open widget and its draft, and are one step for Back', async ({
  page,
  book,
}) => {
  const asked: string[] = [];
  page.on('dialog', (dialog) => {
    asked.push(dialog.message());
    void dialog.accept();
  });
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await expect(page.getByPlaceholder('Add task')).toBeVisible();
  const feed = page.locator('app-logbook-item');
  const draft = richTextEditor(feed);
  await expect(draft.editable).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Logbook sections' })
    .getByRole('button', { name: 'Logbook', exact: true })
    .click();
  await expect(page).toHaveURL(/\/dashboard-item\?id=0$/);
  await expect(draft.editable).toBeVisible();
  await draft.replaceText('<p>Not sent yet</p>');
  const settings = page.getByRole('dialog');
  const openSettings = async () => {
    await page.getByRole('button', { name: 'Account' }).click();
    await page.getByRole('menuitem', { name: 'Settings' }).click();
    await expect(settings.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect(page).toHaveURL(/\/dashboard-item\(settings:profileSettings\)\?id=0$/);
  };
  const closed = async () => {
    await expect(settings).toHaveCount(0);
    await expect(page).toHaveURL(/\/dashboard-item\?id=0$/);
    await expect(draft.editable).toContainText('Not sent yet');
  };

  await openSettings();
  const sections = settings.getByRole('navigation', { name: 'Settings' });
  await sections.getByRole('link', { name: 'Views' }).click();
  await expect(page).toHaveURL(/\(settings:viewSettings\)\?id=0$/);
  await sections.getByRole('link', { name: 'Profile' }).click();
  await expect(page).toHaveURL(/\(settings:profileSettings\)\?id=0$/);
  await settings.getByRole('button', { name: 'Close settings' }).click();
  await closed();

  await openSettings();
  await page.goBack();
  await closed();
  expect(asked).toEqual([]);

  await reloadTimeline(page);
  await expect(feed).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByPlaceholder('Add task')).toBeVisible();
  await expect(settings).toHaveCount(0);
});

test('an entry dialog with text in it stays open on Escape and on a click beside it', async ({
  page,
  book,
}) => {
  await openTimeline(page, book);
  const entry = await book.api.post('basesnippets', {
    data: {
      snippetType: 'paragraph',
      parentId: book.id,
      ownerGroup: 'admin',
      textcontent: '<p>Beam is back</p>',
      linkType: 'paragraph',
    },
  });
  expect(entry.ok(), await entry.text()).toBeTruthy();
  const card = page.locator('app-snippet').filter({ hasText: 'Beam is back' });
  await expect(card).toBeVisible();

  for (const action of ['Reply', 'Edit']) {
    await card.getByRole('button', { name: 'Entry actions' }).click();
    await page.getByRole('menuitem', { name: action, exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('.ck-editor__editable')).toBeVisible();
    await dialog.locator('.ck-editor__editable').click();
    await page.keyboard.type(' Noted');

    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await page.waitForTimeout(300);
    await expect(dialog, `${action} stays open`).toBeVisible();

    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toBeHidden();
  }
});

test('signing in says when a field is empty and cannot be started twice', async ({ book }) => {
  const context = await book.newContext();
  const page = await context.newPage();
  await page.goto('/login');
  const signIn = page.getByRole('button', { name: 'Sign in', exact: true });
  await signIn.click();
  await expect(page.getByRole('alert')).toContainText('Enter your user name and your password.');

  await page.getByLabel('User name').fill(principal);
  await page.getByLabel('Password', { exact: true }).fill(password);
  let answer: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (answer = resolve));
  let logins = 0;
  await page.route('**/users/login', async (route) => {
    logins++;
    await held;
    await route.continue();
  });
  await signIn.click();
  await expect(signIn).toBeDisabled();
  await page.getByLabel('Password', { exact: true }).press('Enter');
  answer();
  await expect(page).toHaveURL(`${frontendURL}/overview`);
  expect(logins).toBe(1);
});

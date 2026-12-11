import type { Page, Request } from '@playwright/test';
import { test, expect, apiURL, submitEntry, type LiveBook } from './fixtures';
import { richTextEditor } from './rich-text-editor';

async function testLocation(book: LiveBook) {
  const locations = await book.api.get('locations', {
    params: { filter: JSON.stringify({ where: { name: 'test' } }) },
  });
  const [location] = await locations.json();
  return location as { id: string; ownerGroup: string };
}

async function anotherLogbook(book: LiveBook, name: string) {
  const { id } = await testLocation(book);
  const created = await book.api.post('logbooks', {
    data: { name, location: id, ownerGroup: 'admin', accessGroups: [], description: 'Views test' },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  return (await created.json()).id as string;
}

async function addView(book: LiveBook, view: Record<string, unknown>) {
  const created = await book.api.post('views', {
    data: { ownerGroup: 'admin', configuration: { isTemplate: false, widgetConfig: [] }, ...view },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  return (await created.json()).id as string;
}

async function nameOf(book: LiveBook) {
  return (await (await book.api.get(`logbooks/${book.id}`)).json()).name as string;
}

const openLogbook = (page: Page, name: string) =>
  page.locator('.cover__title').filter({ hasText: name }).click();

async function changeLogbook(page: Page, name: string) {
  await page.getByRole('link', { name: 'Logbooks', exact: true }).click();
  await openLogbook(page, name);
}

async function openViewSettings(page: Page) {
  await page.getByRole('button', { name: 'Views', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save or edit views' }).click();
  return page.getByRole('dialog');
}

async function offeredViews(page: Page) {
  await page.getByRole('button', { name: 'Views', exact: true }).click();
  await expect(page.getByRole('menuitemradio').first()).toBeVisible();
  const names = await page.getByRole('menuitemradio').locator('span span').allInnerTexts();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  return names.map((name) => name.trim());
}

test('a view of the location is still offered in its other logbooks after a rename', async ({
  page,
  book,
}) => {
  const stamp = Date.now();
  const location = await testLocation(book);
  const view = await addView(book, {
    name: `Shift ${stamp}`,
    location: location.id,
    ownerGroup: location.ownerGroup,
    parentId: location.id,
  });
  const other = await anotherLogbook(book, `Views ${stamp}`);
  page.on('dialog', (dialog) => void dialog.accept());
  try {
    await page.goto(`/logbooks/${book.id}/dashboard`);
    await expect(page.getByPlaceholder('Add task')).toBeVisible();
    const settings = await openViewSettings(page);
    await settings.getByRole('tab', { name: 'Edit a view' }).click();
    await settings.getByRole('combobox', { name: 'View to edit' }).click();
    await page.getByRole('option', { name: `Shift ${stamp}` }).click();
    await settings.getByRole('textbox', { name: 'Name' }).fill(`Night ${stamp}`);
    await settings.getByRole('button', { name: 'Save changes' }).click();
    await expect(settings.getByText('Changes saved')).toBeVisible();

    const stored = await (await book.api.get(`views/${view}`)).json();
    expect(stored).toMatchObject({ name: `Night ${stamp}`, parentId: location.id });
    await settings.getByRole('button', { name: 'Close settings' }).click();
    await changeLogbook(page, `Views ${stamp}`);
    await expect(page).toHaveURL(new RegExp(`/logbooks/${other}/dashboard`));
    expect(await offeredViews(page)).toContain(`Night ${stamp}`);
  } finally {
    await expect(await book.api.delete(`views/${view}`)).toBeOK();
    await expect(await book.api.delete(`logbooks/${other}`)).toBeOK();
  }
});

test('a view that is saved late is offered only in its own logbook', async ({ page, book }) => {
  const stamp = Date.now();
  const other = await anotherLogbook(book, `Views ${stamp}`);
  page.on('dialog', (dialog) => void dialog.accept());
  let answer: () => void;
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(`${apiURL}views`, async (route) => {
    if (route.request().method() === 'POST') await held;
    await route.continue();
  });
  try {
    await page.goto(`/logbooks/${book.id}/dashboard`);
    await expect(page.getByPlaceholder('Add task')).toBeVisible();
    const settings = await openViewSettings(page);
    const name = settings.getByRole('textbox', { name: 'Name' }).first();
    await expect(name).not.toHaveValue('');
    await name.fill(`Late ${stamp}`);
    await settings.getByRole('button', { name: 'Save view' }).click();
    await settings.getByRole('button', { name: 'Close settings' }).click();
    await changeLogbook(page, `Views ${stamp}`);
    await expect(page).toHaveURL(new RegExp(`/logbooks/${other}/dashboard`));
    await expect(page.getByPlaceholder('Add task')).toBeVisible();

    const saved = page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url() === `${apiURL}views`,
    );
    answer!();
    expect((await saved).ok()).toBeTruthy();
    expect(await offeredViews(page)).not.toContain(`Late ${stamp}`);

    await changeLogbook(page, await nameOf(book));
    await expect(page).toHaveURL(new RegExp(`/logbooks/${book.id}/dashboard`));
    await expect(page.getByPlaceholder('Add task')).toBeVisible();
    expect(await offeredViews(page)).toContain(`Late ${stamp}`);
  } finally {
    await expect(await book.api.delete(`logbooks/${other}`)).toBeOK();
  }
});

async function addSnippet(book: LiveBook, parentId: string, snippet: Record<string, unknown>) {
  const created = await book.api.post('basesnippets', {
    data: { parentId, ownerGroup: 'admin', ...snippet },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
}

// Keeps back what the server answers about one logbook until it is released.
async function holdAnswersAbout(page: Page, id: string) {
  const held: Request[] = [];
  let open: () => void;
  const released = new Promise<void>((resolve) => (open = resolve));
  await page.route(
    (url) => url.href.startsWith(apiURL) && decodeURIComponent(url.href).includes(id),
    async (route) => {
      if (route.request().method() === 'GET') {
        held.push(route.request());
        await released;
      }
      await route.continue();
    },
  );
  const release = async () => {
    open();
    await Promise.all(held.map(async (request) => (await request.response())?.finished()));
  };
  return { held, release };
}

async function twoLogbooks(book: LiveBook, page: Page) {
  const name = await nameOf(book);
  const otherName = `Views ${Date.now()}`;
  const other = await anotherLogbook(book, otherName);
  await addView(book, { name: 'View of the first', parentId: book.id });
  for (const [parentId, which] of [
    [book.id, 'first'],
    [other, 'second'],
  ]) {
    await addSnippet(book, parentId, {
      snippetType: 'paragraph',
      linkType: 'paragraph',
      textcontent: `<p>Entry of the ${which}</p>`,
    });
    await addSnippet(book, parentId, { snippetType: 'task', content: `Task of the ${which}` });
  }
  const entry = (which: string) => page.getByText(`Entry of the ${which}`, { exact: true });
  const task = (which: string) => page.getByText(`Task of the ${which}`, { exact: true });
  return { name, other, otherName, entry, task };
}

for (const { start, order } of [
  { start: 'its card', order: 'before' },
  { start: 'its card', order: 'after' },
  { start: 'its address', order: 'after' },
]) {
  test(`a logbook opened right after one left by ${start} shows only its own, answered ${order} it`, async ({
    page,
    book,
  }) => {
    const { name, other, otherName, entry, task } = await twoLogbooks(book, page);
    page.on('dialog', (dialog) => void dialog.accept());
    const first = await holdAnswersAbout(page, book.id);
    const second = await holdAnswersAbout(page, other);
    try {
      if (start === 'its card') {
        await page.goto('/overview');
        await openLogbook(page, name);
      } else {
        await page.goto(`/logbooks/${book.id}/dashboard`);
      }
      await expect.poll(() => first.held.length).toBeGreaterThan(0);
      await changeLogbook(page, otherName);
      await expect.poll(() => second.held.length).toBeGreaterThan(0);
      if (order === 'before') await first.release();
      await second.release();
      await expect(entry('second')).toBeVisible();
      if (order === 'after') await first.release();

      const sent = await submitEntry(page, 'Entry written after that');
      expect(sent.parentId).toBe(other);
      await expect(page.getByText('Entry written after that', { exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: otherName })).toBeVisible();
      await expect(task('second')).toBeVisible();
      await expect(entry('first')).toHaveCount(0);
      await expect(task('first')).toHaveCount(0);
      expect(await offeredViews(page)).not.toContain('View of the first');
    } finally {
      await expect(await book.api.delete(`logbooks/${other}`)).toBeOK();
    }
  });
}

test('two steps back in the history show the logbook of that address, nothing of the other', async ({
  page,
  book,
}) => {
  const { name, other, otherName, entry, task } = await twoLogbooks(book, page);
  page.on('dialog', (dialog) => void dialog.accept());
  try {
    await page.goto('/overview');
    await openLogbook(page, name);
    await expect(entry('first')).toBeVisible();
    await changeLogbook(page, otherName);
    await expect(entry('second')).toBeVisible();

    const first = await holdAnswersAbout(page, book.id);
    await page.evaluate(() => history.go(-2));
    await expect(page).toHaveURL(new RegExp(`/logbooks/${book.id}/dashboard`));
    await expect(entry('second')).toHaveCount(0);
    await first.release();
    await expect(entry('first')).toBeVisible();
    await expect(task('first')).toBeVisible();
    await expect(page.getByRole('heading', { name })).toBeVisible();
    const sent = await submitEntry(page, 'Entry written after that');
    expect(sent.parentId).toBe(book.id);
    await expect(page.getByText('Entry written after that', { exact: true })).toBeVisible();
    await expect(entry('second')).toHaveCount(0);
    expect(await offeredViews(page)).toContain('View of the first');
  } finally {
    await expect(await book.api.delete(`logbooks/${other}`)).toBeOK();
  }
});

const feedOf = (parentId: string, title = 'Logbook view', tags: string[] = []) => ({
  cols: 2,
  rows: 4,
  x: 1,
  y: 0,
  config: {
    general: { type: 'logbook', title },
    filter: { targetId: parentId, additionalLogbooks: [], tags, excludeTags: [] },
    view: { order: ['defaultOrder ASC'], hideMetadata: false, showSnippetHeader: false },
  },
});
const tasksOf = (parentId: string) => ({
  cols: 1,
  rows: 4,
  x: 0,
  y: 0,
  config: { general: { type: 'tasks', title: 'Tasks' }, filter: { targetId: parentId }, view: {} },
});
const showing = (...widgetConfig: unknown[]) => ({
  configuration: { isTemplate: false, widgetConfig },
});

type StoredView = { id: string; name: string; configuration: { widgetConfig: unknown[] } };

async function viewsOf(book: LiveBook, parentId = book.id) {
  const views = await book.api.get('views', {
    params: { filter: JSON.stringify({ where: { parentId } }) },
  });
  return (await views.json()) as StoredView[];
}

async function chooseView(page: Page, name: string | RegExp) {
  await page.getByRole('button', { name: 'Views', exact: true }).click();
  await page.getByRole('menuitemradio', { name }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
}

function answerQuestions(page: Page) {
  const answers = { asked: [] as string[], leave: false };
  page.on('dialog', (dialog) => {
    answers.asked.push(dialog.message());
    void (answers.leave ? dialog.accept() : dialog.dismiss());
  });
  return answers;
}

test('another view does not take away an entry that was not sent', async ({ page, book }) => {
  await addView(book, {
    name: 'Night shift',
    parentId: book.id,
    ...showing(feedOf(book.id), tasksOf(book.id)),
  });
  const questions = answerQuestions(page);
  const feed = page.locator('app-logbook-item');
  const editor = richTextEditor(feed);
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await expect(editor.editable).toBeVisible();
  const text = `Ion pump restarted ${Date.now()}`;
  await page.route(`${apiURL}basesnippets`, (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 503 }) : route.fallback(),
  );
  await editor.replaceText(text);
  await feed.getByRole('button', { name: 'Send', exact: true }).click();
  const notSent = feed.getByText('An entry was not sent.');
  await expect(notSent).toBeVisible();
  await page.unroute(`${apiURL}basesnippets`);

  await chooseView(page, 'Night shift');
  const question = 'Change the view? What you have not sent or saved yet will be lost.';
  expect(questions.asked).toEqual([question]);
  await feed.getByRole('button', { name: 'Try again' }).click();
  await expect(notSent).toHaveCount(0);
  await expect(feed.getByText(text, { exact: true })).toBeVisible();
  const stored = await book.api.get('basesnippets', {
    params: { filter: JSON.stringify({ where: { textcontent: `<p>${text}</p>` } }) },
  });
  expect((await stored.json()).map(({ parentId }: { parentId: string }) => parentId)).toEqual([
    book.id,
  ]);
  await chooseView(page, 'Night shift');
  expect(questions.asked).toEqual([question]);

  await expect(editor.editable).toBeVisible();
  await editor.replaceText('Tell the next shift');
  await chooseView(page, /_personal$/);
  expect(questions.asked).toEqual([question, question]);
  await expect(editor.editable).toHaveText('Tell the next shift');
  questions.leave = true;
  await chooseView(page, /_personal$/);
  await expect(editor.editable).not.toContainText('Tell the next shift');
});

test('the page of one feed asks before another widget takes its place', async ({ page, book }) => {
  const [personal] = await viewsOf(book);
  const changed = await book.api.patch(`views/${personal.id}`, {
    data: showing(
      feedOf(book.id, 'Everything'),
      tasksOf(book.id),
      feedOf(book.id, 'Beam only', ['beam']),
    ),
  });
  expect(changed.ok(), await changed.text()).toBeTruthy();
  for (const tag of ['cryo', 'beam']) {
    await addSnippet(book, book.id, {
      snippetType: 'paragraph',
      linkType: 'paragraph',
      textcontent: `<p>About the ${tag}</p>`,
      tags: [tag],
    });
  }
  const questions = answerQuestions(page);
  const feed = page.locator('app-logbook-item');
  const editor = richTextEditor(feed);
  const menu = page.getByRole('navigation', { name: 'Logbook sections' });
  await page.goto(`/logbooks/${book.id}/dashboard-item?id=0`);
  await expect(feed.getByText('About the cryo')).toBeVisible();
  await editor.replaceText('Tell the next shift');

  const openTasks = () => menu.getByRole('button', { name: 'Tasks' }).click();
  const openBeam = async () => {
    await menu.getByRole('button', { name: 'Logbook' }).click();
    await page.getByRole('menuitem', { name: 'Beam only' }).click();
  };
  const question = 'Leave this page? What you have not sent or saved yet will be lost.';
  for (const [index, openAnother] of [openTasks, openBeam].entries()) {
    await openAnother();
    await expect.poll(() => questions.asked).toEqual(Array(index + 1).fill(question));
    await expect(page).toHaveURL(/dashboard-item\?id=0$/);
    await expect(editor.editable).toHaveText('Tell the next shift');
  }

  questions.leave = true;
  await openBeam();
  await expect(page).toHaveURL(/dashboard-item\?id=2$/);
  await expect(feed.getByText('About the beam')).toBeVisible();
  await expect(feed.getByText('About the cryo')).toHaveCount(0);
  await expect(editor.editable).not.toContainText('Tell the next shift');
  await openTasks();
  await expect(page.getByPlaceholder('Add task')).toBeVisible();
  expect(questions.asked).toHaveLength(3);
});

test('the page of one feed keeps a draft in a view that has a feed in this place', async ({
  page,
  book,
}) => {
  const [feed, tasks] = [feedOf(book.id), tasksOf(book.id)];
  await addView(book, { name: 'Feed here', parentId: book.id, ...showing(feed, tasks) });
  await addView(book, { name: 'Tasks here', parentId: book.id, ...showing(tasks, feed) });
  const questions = answerQuestions(page);
  const editor = richTextEditor(page.locator('app-logbook-item'));
  await page.goto(`/logbooks/${book.id}/dashboard-item?id=0`);
  await expect(editor.editable).toBeVisible();
  await editor.replaceText('Tell the next shift');
  await chooseView(page, 'Feed here');
  expect(questions.asked).toEqual([]);
  await expect(editor.editable).toHaveText('Tell the next shift');

  await chooseView(page, 'Tasks here');
  const question = 'Change the view? What you have not sent yet will be lost.';
  expect(questions.asked).toEqual([question]);
  await expect(editor.editable).toHaveText('Tell the next shift');
  questions.leave = true;
  await chooseView(page, 'Tasks here');
  await expect(page.getByPlaceholder('Add task')).toBeVisible();
});

async function addWidget(page: Page) {
  await page.getByRole('button', { name: 'Edit dashboard' }).click();
  await page.getByRole('button', { name: 'Add widget' }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
}

test('a layout is saved as it was made, whatever view is opened meanwhile', async ({
  page,
  book,
}) => {
  await addView(book, { name: 'Night shift', parentId: book.id, ...showing(feedOf(book.id)) });
  const questions = answerQuestions(page);
  const sent: number[] = [];
  let answer: () => void;
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(`${apiURL}views/*`, async (route) => {
    if (route.request().method() === 'PATCH') {
      sent.push(route.request().postDataJSON().configuration.widgetConfig.length);
      await held;
    }
    await route.continue();
  });
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await expect(page.getByPlaceholder('Add task')).toBeVisible();
  await addWidget(page);
  await addWidget(page);
  await expect.poll(() => sent).toEqual([3]);
  await chooseView(page, 'Night shift');
  answer!();
  await expect.poll(() => sent).toEqual([3, 4]);
  await expect
    .poll(async () => {
      const personal = (await viewsOf(book)).find(({ name }) => name.endsWith('_personal'));
      return personal?.configuration.widgetConfig.length;
    })
    .toBe(4);
  expect(questions.asked).toEqual([]);
});

test('an unfinished change of the dashboard is dropped with the view', async ({ page, book }) => {
  await addView(book, { name: 'Night shift', parentId: book.id, ...showing(feedOf(book.id)) });
  const questions = answerQuestions(page);
  const tiles = page.locator('gridster-item');
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await expect(page.getByPlaceholder('Add task')).toBeVisible();
  await page.getByRole('button', { name: 'Edit dashboard' }).click();
  await page.getByRole('button', { name: 'Remove widget' }).last().click();
  await expect(tiles).toHaveCount(1);
  await chooseView(page, 'Night shift');
  expect(questions.asked).toHaveLength(1);
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeVisible();
  questions.leave = true;
  await chooseView(page, 'Night shift');
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0);
  await expect(page.locator('app-logbook-item')).toBeVisible();
  await expect(page.getByPlaceholder('Add task')).toHaveCount(0);
  await chooseView(page, /_personal$/);
  await expect(page.getByPlaceholder('Add task')).toBeVisible();
});

test('a first layout that is saved late stays in its own logbook', async ({ page, book }) => {
  const stamp = Date.now();
  const names = [`First ${stamp}`, `Second ${stamp}`];
  const [first, second] = [
    await anotherLogbook(book, names[0]),
    await anotherLogbook(book, names[1]),
  ];
  const questions = answerQuestions(page);
  questions.leave = true;
  let answer: () => void;
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(`${apiURL}views`, async (route) => {
    if (route.request().postData()?.includes(first)) await held;
    await route.continue();
  });
  const layoutsOf = async (parentId: string) =>
    (await viewsOf(book, parentId)).map(({ configuration }) => configuration.widgetConfig.length);
  try {
    await page.goto('/overview');
    for (const name of names) {
      await openLogbook(page, name);
      await expect(page.getByPlaceholder('Add task')).toBeVisible();
      await addWidget(page);
      if (name === names[0]) {
        await page.getByRole('link', { name: 'Logbooks', exact: true }).click();
      }
    }
    await expect.poll(() => layoutsOf(second)).toEqual([3]);
    expect(await layoutsOf(first)).toEqual([]);
    answer!();
    await expect.poll(() => layoutsOf(first)).toEqual([3]);
    await addWidget(page);
    await expect.poll(() => layoutsOf(second)).toEqual([4]);
    expect(await layoutsOf(first)).toEqual([3]);
  } finally {
    for (const id of [first, second])
      await expect(await book.api.delete(`logbooks/${id}`)).toBeOK();
  }
});

for (const { what, size } of [
  { what: 'a reply' },
  { what: 'a new entry on a phone', size: { width: 390, height: 844 } },
]) {
  test(`Back asks before it closes ${what} that was not sent`, async ({ page, book }) => {
    if (size) await page.setViewportSize(size);
    await addSnippet(book, book.id, {
      snippetType: 'paragraph',
      linkType: 'paragraph',
      textcontent: '<p>Beam is back</p>',
    });
    const questions = answerQuestions(page);
    const feed = page.locator('app-logbook-item');
    await page.goto('/overview');
    await openLogbook(page, await nameOf(book));
    await expect(feed.getByText('Beam is back')).toBeVisible();
    if (size) {
      await feed.getByRole('button', { name: 'Write an entry' }).click();
    } else {
      await feed.locator('app-snippet').getByRole('button', { name: 'Entry actions' }).click();
      await page.getByRole('menuitem', { name: 'Reply' }).click();
    }
    const dialog = page.locator('mat-dialog-container');
    const editor = richTextEditor(dialog);
    await editor.replaceText('Pump is running again');

    await page.evaluate(() => history.back());
    await expect
      .poll(() => questions.asked)
      .toEqual(['Leave this page? What you have not sent or saved yet will be lost.']);
    await expect(page).toHaveURL(new RegExp(`/logbooks/${book.id}/`));
    await expect(editor.editable).toHaveText('Pump is running again');

    questions.leave = true;
    await page.evaluate(() => history.back());
    await expect(page).toHaveURL(/\/overview$/);
    await expect(dialog).toHaveCount(0);
  });
}

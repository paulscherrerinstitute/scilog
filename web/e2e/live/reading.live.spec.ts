import type { Locator, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, openTimeline, submitEntry, type LiveBook } from './fixtures';

async function addEntry(book: LiveBook, textcontent: string, tags: string[] = []) {
  const response = await book.api.post('basesnippets', {
    data: {
      snippetType: 'paragraph',
      linkType: 'paragraph',
      parentId: book.id,
      ownerGroup: 'admin',
      textcontent,
      tags,
    },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()) as { id: string };
}

const tagsIn = (scope: Locator) =>
  scope
    .locator('mat-chip-row button[aria-label^="Remove tag "]')
    .evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute('aria-label')!.replace('Remove tag ', '')),
    );

async function addTaggedBlocks(book: LiveBook, count: number) {
  for (let index = 1; index <= count; index++) {
    await addEntry(
      book,
      `<h2>Scan block ${index}</h2><p>${'Counts as expected. '.repeat(10)}</p>`,
      [`block-${index}`],
    );
  }
}

test('a series of entries keeps the tags that were set for it under the editor', async ({
  page,
  book,
}) => {
  await addTaggedBlocks(book, 12);
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  const row = timeline.locator('app-tag-editor');
  await expect.poll(() => tagsIn(row)).toEqual(['block-12']);
  await row.locator('button[aria-label="Remove tag block-12"]').click();
  await row.getByLabel('Add tags').fill('series-b');
  await row.getByLabel('Add tags').press('Enter');
  await expect.poll(() => tagsIn(row)).toEqual(['series-b']);

  for (const text of ['Series B, first', 'Series B, second', 'Series B, third']) {
    const created = await submitEntry(page, text);
    await expect(timeline.locator('app-snippet').filter({ hasText: text })).toBeVisible();
    const stored = await book.api.get(`basesnippets/${created.id}`);
    expect((await stored.json()).tags, `tags of "${text}"`).toEqual(['series-b']);
    await expect
      .poll(() => tagsIn(row), `tags under the editor after "${text}"`)
      .toEqual(['series-b']);
  }
});

test('on a narrow screen a new entry starts with the tags of the newest entry', async ({
  page,
  book,
}) => {
  await addTaggedBlocks(book, 12);
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  await expect(
    timeline.getByRole('heading', { name: 'Scan block 12', exact: true }),
  ).toBeInViewport();
  await page.setViewportSize({ width: 390, height: 844 });
  await timeline.getByRole('button', { name: 'Write an entry', exact: true }).click();
  const dialog = page.locator('mat-dialog-container');
  await expect(dialog.locator('app-tag-editor')).toBeVisible();
  await expect.poll(() => tagsIn(dialog)).toEqual(['block-12']);
  const text = dialog.locator('.ck-editor__editable');
  await text.click();
  const bottomOf = async (what: Locator) => {
    const box = await what.boundingBox();
    return box ? box.y + box.height : NaN;
  };
  await expect.poll(() => bottomOf(text)).toBeGreaterThan(700);
});

async function addReadingBlocks(book: LiveBook, count: number) {
  for (let index = 1; index <= count; index++) {
    await addEntry(
      book,
      `<h2>Reading block ${index}</h2><p>${'Counts as expected. '.repeat(8 + (index % 4) * 6)}</p>`,
    );
  }
}

function watchInsertions(page: Page) {
  const delivered = new Set<string>();
  page.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) => {
      const event = JSON.parse(String(payload)).event;
      if (event?.operationType === 'insert') delivered.add(event.fullDocument?.textcontent);
    }),
  );
  return delivered;
}

const topIn = async (feed: Locator, entry: Locator) => {
  const [entryBox, feedBox] = await Promise.all([entry.boundingBox(), feed.boundingBox()]);
  return entryBox && feedBox ? entryBox.y - feedBox.y : NaN;
};

async function othersWrite(book: LiveBook, delivered: Set<string>) {
  const texts = [1, 2, 3].map((index) => `<p>Written elsewhere ${index} ${randomUUID()}</p>`);
  for (const text of texts) {
    const response = await book.api.post('basesnippets', {
      data: {
        snippetType: 'paragraph',
        linkType: 'paragraph',
        parentId: book.id,
        ownerGroup: 'admin',
        textcontent: text,
      },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
  }
  await expect.poll(() => texts.every((text) => delivered.has(text))).toBe(true);
}

async function largestShift(page: Page, feed: Locator, entry: Locator, top: number) {
  let largest = 0;
  for (const end = Date.now() + 1000; Date.now() < end;) {
    largest = Math.max(largest, Math.abs((await topIn(feed, entry)) - top));
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  }
  return largest;
}

test('a reader who scrolled up after sending stays at what they read while others write', async ({
  page,
  book,
}) => {
  await addReadingBlocks(book, 16);
  const delivered = watchInsertions(page);
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  const feed = timeline.locator('.logbook-content');
  const sent = await submitEntry(page, 'Sent before reading on');
  await expect(timeline.locator(`[data-entry-id="${sent.id}"]`)).toBeInViewport();

  const reading = timeline.getByRole('heading', { name: 'Reading block 14', exact: true });
  await feed.hover();
  await expect(async () => {
    if (!(await reading.isVisible()) || (await topIn(feed, reading)) < 0) {
      await page.mouse.wheel(0, -150);
    }
    expect(await topIn(feed, reading)).toBeGreaterThan(40);
  }).toPass();
  await expect(reading).toBeInViewport();
  const top = await topIn(feed, reading);

  await othersWrite(book, delivered);
  expect(await largestShift(page, feed, reading, top)).toBeLessThan(8);
  await expect(reading).toBeInViewport();
});

test('a reader who picked a search result after sending stays there while others write', async ({
  page,
  book,
}) => {
  await addReadingBlocks(book, 16);
  await addEntry(book, '<h2>Calibration note</h2><p>uniqueCalibrationNote</p>');
  await addReadingBlocks(book, 4);
  const delivered = watchInsertions(page);
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  const feed = timeline.locator('.logbook-content');
  const sent = await submitEntry(page, 'Sent before searching');
  await expect(timeline.locator(`[data-entry-id="${sent.id}"]`)).toBeInViewport();

  await page.locator('button.searchButton').click();
  await page.getByPlaceholder('Search', { exact: true }).fill('uniqueCalibrationNote');
  await page
    .locator('app-search-window button')
    .filter({ has: page.locator('mat-icon', { hasText: /^search$/ }) })
    .click();
  await page
    .locator('app-search app-snippet')
    .filter({ has: page.getByRole('heading', { name: 'Calibration note', exact: true }) })
    .click();
  await expect(page.locator('app-search')).toHaveCount(0);
  const picked = timeline.getByRole('heading', { name: 'Calibration note', exact: true });
  await expect(picked).toBeInViewport();
  await expect
    .poll(async () => {
      const before = await topIn(feed, picked);
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
      return Math.abs((await topIn(feed, picked)) - before);
    })
    .toBeLessThan(1);
  const top = await topIn(feed, picked);

  await othersWrite(book, delivered);
  expect(await largestShift(page, feed, picked, top)).toBeLessThan(8);
  await expect(picked).toBeInViewport();
});

test('with the newest on top, new entries show at the top but leave a reader further down in place', async ({
  page,
  book,
}) => {
  await addReadingBlocks(book, 16);
  const views = await book.api.get('views', {
    params: { filter: JSON.stringify({ where: { parentId: book.id } }) },
  });
  expect(views.ok(), await views.text()).toBeTruthy();
  const [view] = await views.json();
  view.configuration.widgetConfig[0].config.view.order = ['defaultOrder DESC'];
  await expect(
    await book.api.patch(`views/${view.id}`, { data: { configuration: view.configuration } }),
  ).toBeOK();
  const delivered = watchInsertions(page);
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  const feed = timeline.locator('.logbook-content');

  await othersWrite(book, delivered);
  await expect(
    timeline.locator('app-snippet').filter({ hasText: 'Written elsewhere 3' }).first(),
  ).toBeInViewport();

  const reading = timeline.getByRole('heading', { name: 'Reading block 13', exact: true });
  await feed.hover();
  await expect(async () => {
    if (!(await reading.isVisible()) || (await topIn(feed, reading)) > 200) {
      await page.mouse.wheel(0, 150);
    }
    expect(await topIn(feed, reading)).toBeLessThan(200);
    expect(await topIn(feed, reading)).toBeGreaterThan(40);
  }).toPass();
  const top = await topIn(feed, reading);

  await othersWrite(book, delivered);
  expect(await largestShift(page, feed, reading, top)).toBeLessThan(8);
  await expect(reading).toBeInViewport();
});

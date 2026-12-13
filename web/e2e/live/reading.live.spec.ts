import type { Locator } from '@playwright/test';
import {
  test,
  expect,
  isBufferRequest,
  openTimeline,
  submitEntry,
  type LiveBook,
} from './fixtures';

async function addEntry(
  book: LiveBook,
  textcontent: string,
  tags: string[] = [],
  defaultOrder?: number,
) {
  const response = await book.api.post('basesnippets', {
    data: {
      snippetType: 'paragraph',
      linkType: 'paragraph',
      parentId: book.id,
      ownerGroup: 'admin',
      textcontent,
      tags,
      defaultOrder,
    },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()) as { id: string; defaultOrder: number };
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

async function showNewestOnTop(book: LiveBook) {
  const views = await book.api.get('views', {
    params: { filter: JSON.stringify({ where: { parentId: book.id } }) },
  });
  expect(views.ok(), await views.text()).toBeTruthy();
  const [view] = await views.json();
  view.configuration.widgetConfig[0].config.view.order = ['defaultOrder DESC'];
  await expect(
    await book.api.patch(`views/${view.id}`, { data: { configuration: view.configuration } }),
  ).toBeOK();
}

for (const onTop of ['oldest', 'newest']) {
  test(`an entry that is announced after a newer one shows where it belongs, with the ${onTop} on top`, async ({
    page,
    book,
  }) => {
    if (onTop === 'newest') await showNewestOnTop(book);
    let { defaultOrder } = await addEntry(book, '<h2>Scan 1</h2>');
    for (let scan = 2; scan <= 60; scan++) {
      ({ defaultOrder } = await addEntry(book, `<h2>Scan ${scan}</h2>`));
    }
    await openTimeline(page, book);
    const headings = page.locator('app-logbook-item app-snippet h2');
    for (const [scan, later] of [
      [63, 3000],
      [61, 1000],
      [62, 2000],
    ]) {
      await addEntry(book, `<h2>Scan ${scan}</h2>`, [], defaultOrder + later);
      await expect(headings.filter({ hasText: `Scan ${scan}` })).toBeVisible();
    }
    const newestFirst = async () => {
      const all = await headings.allInnerTexts();
      return (onTop === 'newest' ? all : all.reverse()).slice(0, 4);
    };
    await expect.poll(newestFirst).toEqual(['Scan 63', 'Scan 62', 'Scan 61', 'Scan 60']);
  });
}

const scansIn = async (feed: Locator) =>
  (await feed.locator('app-snippet h2').allInnerTexts()).map((text) =>
    Number(text.replace('Scan ', '')),
  );

async function readTo(feed: Locator, scan: number, deltaY: number) {
  const page = feed.page();
  const entry = feed.getByRole('heading', { name: `Scan ${scan}`, exact: true });
  const top = () => feed.evaluate((el) => el.scrollTop);
  const seen: number[][] = [];
  await feed.hover();
  await expect(async () => {
    seen.push(await scansIn(feed));
    const before = await top();
    await page.mouse.wheel(0, deltaY);
    await page.waitForTimeout(100);
    expect(await top(), 'the feed goes no further').toBe(before);
    await expect(entry).toBeInViewport({ timeout: 100 });
  }).toPass({ intervals: [50] });
  seen.push(await scansIn(feed));
  for (const all of seen) {
    const step = Math.sign(all.at(-1)! - all[0]);
    expect(all, `on the way to scan ${scan}`).toEqual(all.map((_, at) => all[0] + step * at));
  }
  const read = new Set(seen.flat());
  const [first, last] = [Math.min(...read), Math.max(...read)];
  expect(read.size, `scans from ${first} to ${last}`).toBe(last - first + 1);
}

test('with the newest on top, every entry shows once and in its place, also when others write meanwhile', async ({
  page,
  book,
}) => {
  await showNewestOnTop(book);
  const write = async (from: number, to: number) => {
    for (let scan = from; scan <= to; scan++) {
      await addEntry(book, `<h2>Scan ${scan}</h2><p>${'Counts as expected. '.repeat(8)}</p>`);
    }
  };
  const oldest = await addEntry(book, '<h2>Scan 1</h2>');
  await write(2, 60);
  await openTimeline(page, book);
  const feed = page.locator('app-logbook-item .logbook-content');

  await readTo(feed, 1, 900);
  await write(61, 63);
  await expect(
    await book.api.patch(`basesnippets/${oldest.id}`, {
      data: { textcontent: '<h2>Scan 1</h2><p>Checked by the next shift.</p>' },
    }),
  ).toBeOK();
  await expect(feed.getByText('Checked by the next shift.')).toBeInViewport();
  expect((await scansIn(feed)).at(-1)).toBe(1);
  await readTo(feed, 63, -900);
  await readTo(feed, 1, 900);
});

test('older entries load also when the panel is still narrow while the first ones are measured', async ({
  page,
  book,
}) => {
  // On a slow computer the browser reports the size of the panel after the list measured its entries.
  await page.addInitScript(() => {
    window.ResizeObserver = class extends ResizeObserver {
      constructor(report: ResizeObserverCallback) {
        super((entries, observer) => setTimeout(() => report(entries, observer), 250));
      }
    };
  });
  await showNewestOnTop(book);
  for (let scan = 1; scan <= 60; scan++) {
    await addEntry(book, `<h2>Scan ${scan}</h2><p>${'Counts as expected. '.repeat(8)}</p>`);
  }
  await openTimeline(page, book);
  await readTo(page.locator('app-logbook-item .logbook-content'), 1, 900);
});

test('a reader away from the newest stays in place when an entry arrives after the window grew', async ({
  page,
  book,
}) => {
  await page.setViewportSize({ width: 1100, height: 720 });
  for (let scan = 1; scan <= 60; scan++) {
    await addEntry(book, `<h2>Scan ${scan}</h2><p>${'Counts as expected. '.repeat(24)}</p>`);
  }
  await openTimeline(page, book);
  const feed = page.locator('app-logbook-item .logbook-content');
  const scan = (number: number) =>
    feed.getByRole('heading', { name: `Scan ${number}`, exact: true });
  await expect(scan(60)).toBeInViewport();
  await feed.hover();
  await expect(async () => {
    await page.mouse.wheel(0, -300);
    await expect(scan(45)).toBeInViewport({ timeout: 200 });
  }).toPass({ intervals: [100] });

  const heightOf = async () => (await feed.locator('app-snippet').last().boundingBox())!.height;
  const narrow = await heightOf();
  await page.setViewportSize({ width: 1500, height: 720 });
  await expect.poll(heightOf, 'the entries are drawn anew').toBeLessThan(narrow);
  const inView = () =>
    feed.evaluate((el) => {
      const { top, bottom } = el.getBoundingClientRect();
      return [...el.querySelectorAll('app-snippet h2')]
        .map((h2) => ({ text: h2.textContent, at: h2.getBoundingClientRect().top - top }))
        .filter(({ at }) => at >= 0 && at < bottom - top);
    });
  let reading: Awaited<ReturnType<typeof inView>> = [];
  await expect(async () => {
    const last = reading;
    reading = await inView();
    expect(reading, 'the feed comes to rest').toEqual(last);
    expect(reading).not.toEqual([]);
  }).toPass({ intervals: [300] });
  await expect(scan(60), 'the reader is still away from the newest').not.toBeInViewport();

  await addEntry(book, '<h2>Scan 61</h2>');
  await expect(scan(61)).toBeAttached();
  await page.waitForTimeout(500);
  expect(await inView()).toEqual(reading);
});

for (const onTop of ['oldest', 'newest']) {
  test(`a page that did not load is asked for again, with the ${onTop} on top`, async ({
    page,
    book,
  }) => {
    if (onTop === 'newest') await showNewestOnTop(book);
    for (let scan = 1; scan <= 130; scan++) {
      await addEntry(book, `<h2>Scan ${scan}</h2><p>${'Counts as expected. '.repeat(16)}</p>`);
    }
    await openTimeline(page, book);
    const feed = page.locator('app-logbook-item .logbook-content');
    await expect(feed.getByRole('heading', { name: 'Scan 130', exact: true })).toBeInViewport();

    let pages = 0;
    await page.route(/\/basesnippets\?filter=/, (route) =>
      isBufferRequest(route.request()) && ++pages === 2
        ? route.fulfill({ status: 503 })
        : route.fallback(),
    );
    const older = onTop === 'newest' ? 900 : -900;
    await feed.hover();
    await expect(async () => {
      await page.mouse.wheel(0, older);
      expect(pages).toBeGreaterThan(1);
    }).toPass({ intervals: [100] });
    // At the end of what has loaded, only a turn the other way moves the feed.
    let back = false;
    await expect(async () => {
      back = !back;
      await page.mouse.wheel(0, back ? -older : older);
      expect(pages, 'the page is asked for again').toBeGreaterThan(2);
    }).toPass({ intervals: [100] });
    await readTo(feed, 1, older);
    await readTo(feed, 130, -older);
  });
}

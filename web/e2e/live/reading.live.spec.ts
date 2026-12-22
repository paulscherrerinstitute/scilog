import { join } from 'node:path';
import type { Locator, Page, Response } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  test,
  expect,
  frontendURL,
  isBufferRequest,
  loadTimeline,
  waitForEditorLayout,
  openTimeline,
  signInAsAdmin,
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

test('two short entries stay in place without a scroll range when the editor expands', async ({
  page,
  book,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await addEntry(book, '<p>First reading</p>');
  await addEntry(book, '<p>Second reading</p>');
  await loadTimeline(page, `/logbooks/${book.id}/dashboard`);
  const timeline = page.locator('app-logbook-item');
  const feed = timeline.locator('.logbook-content');
  const entries = feed.locator('.feed__item');
  const editor = timeline.locator('.composer .ck-editor__editable');
  const toolbar = timeline.locator('.composer .ck-toolbar');
  await expect(entries).toHaveCount(2);
  const range = () => feed.evaluate((el) => el.scrollHeight - el.clientHeight);
  const top = () => entries.first().evaluate((el) => el.getBoundingClientRect().top);
  await expect(toolbar).toBeHidden();
  await expect.poll(range).toBe(0);
  const before = await top();

  await editor.click();
  await expect(toolbar).toBeVisible();
  await waitForEditorLayout(page, editor, toolbar);
  expect(await range()).toBe(0);
  expect(await top()).toBeCloseTo(before, 0);

  await page.setViewportSize({ width: 1280, height: 640 });
  await waitForEditorLayout(page, editor, toolbar);
  expect(await range()).toBe(0);
  expect(await top()).toBeCloseTo(before, 0);
});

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

// vscroll shows a new entry in a timer task and fixes the scroll a frame later: skip reads after a feed change.
function drawnTop(page: Page, heading: string) {
  return page.evaluate(
    (heading) =>
      new Promise<number>((resolve) => {
        const feed = document.querySelector('app-logbook-item .logbook-content')!;
        let changed = false;
        const changes = new MutationObserver(() => (changed = true));
        changes.observe(feed, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
        });
        const frame = () => {
          changed = false;
          setTimeout(() => {
            if (changed) return requestAnimationFrame(frame);
            changes.disconnect();
            const entry = [...feed.querySelectorAll('h2')].find(
              (h2) => h2.textContent?.trim() === heading,
            );
            resolve(
              entry ? entry.getBoundingClientRect().top - feed.getBoundingClientRect().top : NaN,
            );
          });
        };
        requestAnimationFrame(frame);
      }),
    heading,
  );
}

async function watchShift(page: Page, heading: string) {
  const top = await drawnTop(page, heading);
  await page.evaluate(
    ({ heading, top }) => {
      const feed = document.querySelector('app-logbook-item .logbook-content')!;
      const watch = { largest: 0, reads: 0, on: true };
      (window as unknown as { shiftWatch: typeof watch }).shiftWatch = watch;
      let changed = false;
      const changes = new MutationObserver(() => (changed = true));
      changes.observe(feed, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
      const read = () => {
        if (changed) return;
        const entry = [...feed.querySelectorAll('h2')].find(
          (h2) => h2.textContent?.trim() === heading,
        );
        const at = entry
          ? entry.getBoundingClientRect().top - feed.getBoundingClientRect().top
          : Infinity;
        watch.largest = Math.max(watch.largest, Math.abs(at - top));
        watch.reads++;
      };
      const frame = () => {
        changed = false;
        setTimeout(read);
        if (watch.on) requestAnimationFrame(frame);
        else changes.disconnect();
      };
      requestAnimationFrame(frame);
    },
    { heading, top },
  );
  const watched = (on: boolean) =>
    page.evaluate((on) => {
      const watch = (
        window as unknown as { shiftWatch: { largest: number; reads: number; on: boolean } }
      ).shiftWatch;
      watch.on = on;
      return watch;
    }, on);
  return async () => {
    const { reads } = await watched(true);
    await page.waitForTimeout(1000);
    await expect
      .poll(async () => (await watched(true)).reads - reads, {
        message: 'drawn frames read after others wrote',
        timeout: 15_000,
      })
      .toBeGreaterThanOrEqual(10);
    return (await watched(false)).largest;
  };
}

/** Turn the wheel until the entry starts near the top of the feed, where it can be read. */
async function scrollToRead(feed: Locator, entry: Locator, towards: 'up' | 'down') {
  const [from, to] = [40, 200];
  await feed.hover();
  await expect(async () => {
    const at = (await entry.isVisible()) ? await topIn(feed, entry) : NaN;
    const inPlace = at > from && at < to;
    if (!inPlace) {
      const step = Number.isNaN(at) ? (towards === 'down' ? 150 : -150) : at - (from + to) / 2;
      await feed.page().mouse.wheel(0, step);
    }
    expect(inPlace, `the entry starts at ${at}`).toBe(true);
  }).toPass();
}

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
  await expect.poll(async () => (await scansIn(feed)).at(-1)).toBe(1);
  await readTo(feed, 63, -900);
  await write(64, 66);
  await expect(feed.getByRole('heading', { name: 'Scan 66', exact: true })).toBeInViewport();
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

test('with the newest on top, an entry that arrives while newer entries load leaves none out', async ({
  page,
  book,
}) => {
  await showNewestOnTop(book);
  const add = (scan: number) =>
    addEntry(book, `<h2>Scan ${scan}</h2><p>${'Counts as expected. '.repeat(16)}</p>`);
  for (let scan = 1; scan <= 160; scan++) await add(scan);
  const delivered = watchInsertions(page);
  await openTimeline(page, book);
  const feed = page.locator('app-logbook-item .logbook-content');
  await readTo(feed, 1, 2500);
  const [newest] = await scansIn(feed);

  // Hold the next page towards the newest entry until another one was announced.
  let held = 0;
  let arrived: Promise<Response | null> | undefined;
  await page.route(/\/basesnippets\?filter=/, async (route) => {
    if (!isBufferRequest(route.request()) || ++held > 1) return route.fallback();
    await add(161);
    await expect
      .poll(() => [...delivered].some((text) => text?.startsWith('<h2>Scan 161<')))
      .toBe(true);
    arrived = route.request().response();
    await route.fallback();
  });
  await feed.hover();
  await expect(async () => {
    await page.mouse.wheel(0, -900);
    expect(held, 'a page was asked for').toBeGreaterThan(0);
  }).toPass({ intervals: [50] });
  await expect.poll(() => !!arrived).toBe(true);
  await (await arrived!)!.finished();
  await expect
    .poll(async () => {
      const all = await scansIn(feed);
      return all[0] > newest && all.every((scan, at) => scan === all[0] - at);
    }, 'no entry is left out')
    .toBe(true);
  await readTo(feed, 161, -900);
});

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
  await scrollToRead(feed, reading, 'up');
  await expect(reading).toBeInViewport();
  const shift = await watchShift(page, 'Reading block 14');

  await othersWrite(book, delivered);
  expect(await shift()).toBeLessThan(8);
  await expect(reading).toBeInViewport();
});

const fromTheEnd = (feed: Locator) =>
  feed.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);

async function staysAtWhatIsRead(page: Page, book: LiveBook, delivered: Set<string>) {
  const feed = page.locator('app-logbook-item .logbook-content');
  await expect(async () => {
    const before = await fromTheEnd(feed);
    await page.waitForTimeout(300);
    expect(await fromTheEnd(feed), 'the feed has come to rest').toBe(before);
  }).toPass();
  expect(await fromTheEnd(feed)).toBeGreaterThan(150);
  const heading = await feed.evaluate((el) => {
    const { top } = el.getBoundingClientRect();
    const inSight = [...el.querySelectorAll('h2')].find(
      (h2) => h2.getBoundingClientRect().top > top + 40,
    );
    return inSight!.textContent!.trim();
  });
  const shift = await watchShift(page, heading);
  await othersWrite(book, delivered);
  expect(await shift()).toBeLessThan(8);
}

test('a reader who holds the scroll bar for a moment before dragging it stays at what they read', async ({
  playwright,
  browserName,
  launchOptions,
  book,
}) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can be started with its scroll bars');
  await addReadingBlocks(book, 16);
  const browser = await playwright.chromium.launch({
    ...launchOptions,
    ignoreDefaultArgs: ['--hide-scrollbars'],
  });
  try {
    const context = await browser.newContext({ baseURL: frontendURL });
    await signInAsAdmin(context, book.token);
    const page = await context.newPage();
    const delivered = watchInsertions(page);
    await openTimeline(page, book);
    const bar = await page.locator('app-logbook-item .logbook-content').evaluate((el) => {
      const { right, bottom } = el.getBoundingClientRect();
      const width = (el as HTMLElement).offsetWidth - el.clientWidth;
      return { x: right - width / 2, y: bottom - 40, width };
    });
    expect(bar.width).toBeGreaterThan(0);
    await page.mouse.move(bar.x, bar.y);
    await page.mouse.down();
    await page.waitForTimeout(1200);
    await page.mouse.move(bar.x, bar.y - 60, { steps: 10 });
    await page.mouse.up();
    await staysAtWhatIsRead(page, book, delivered);
  } finally {
    await browser.close();
  }
});

test('a reader who rests a finger on the feed before dragging it stays at what they read', async ({
  page,
  browserName,
  book,
}) => {
  test.skip(browserName !== 'chromium', 'Touch input requires Chromium CDP');
  await addReadingBlocks(book, 16);
  const delivered = watchInsertions(page);
  await openTimeline(page, book);
  const cdp = await page.context().newCDPSession(page);
  const { x, y } = (await page.locator('app-logbook-item .logbook-content').boundingBox())!;
  const finger = async (type: 'touchStart' | 'touchMove' | 'touchEnd', down = 0) => {
    const touchPoints = type === 'touchEnd' ? [] : [{ x: x + 100, y: y + 60 + down }];
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  };
  await finger('touchStart');
  await page.waitForTimeout(1200);
  for (let down = 10; down <= 320; down += 10) await finger('touchMove', down);
  await finger('touchEnd');
  await staysAtWhatIsRead(page, book, delivered);
});

test('the feed still follows when an entry is deleted just after the reader came back to the newest one', async ({
  page,
  book,
}) => {
  await addReadingBlocks(book, 16);
  const mistake = await addEntry(book, '<p>Written by mistake</p>');
  await addEntry(book, '<p>Beam is back</p>');
  await openTimeline(page, book);
  const feed = page.locator('app-logbook-item .logbook-content');
  await expect(feed.getByText('Beam is back')).toBeInViewport();
  const turnTheWheel = async (deltaY: number) => {
    await page.mouse.wheel(0, deltaY);
    return fromTheEnd(feed);
  };
  await feed.hover();
  await expect.poll(() => turnTheWheel(-300)).toBeGreaterThan(200);
  await expect.poll(() => turnTheWheel(300)).toBeLessThan(2);

  await expect(await book.api.delete(`basesnippets/${mistake.id}`)).toBeOK();
  await expect(feed.getByText('Written by mistake')).toHaveCount(0);
  for (const text of ['Scan 12 started', 'Scan 12 done']) {
    await addEntry(book, `<p>${text}</p>`);
    await expect(feed.getByText(text)).toBeInViewport();
    await expect.poll(() => fromTheEnd(feed)).toBeLessThan(2);
  }
});

/** Turn the wheel until the feed rests a little above its end, where the last entry can be read. */
async function scrollAlmostToTheEnd(feed: Locator) {
  await feed.hover();
  await expect(async () => {
    await feed.page().mouse.wheel(0, (await fromTheEnd(feed)) - 30);
    await feed.page().waitForTimeout(200);
    expect(Math.abs((await fromTheEnd(feed)) - 30)).toBeLessThan(10);
  }).toPass();
}

test('a reader who comes back almost to the newest entry stays there until they reach it', async ({
  page,
  book,
}) => {
  await addReadingBlocks(book, 16);
  const delivered = watchInsertions(page);
  await openTimeline(page, book);
  const feed = page.locator('app-logbook-item .logbook-content');
  const turnTheWheel = async (deltaY: number) => {
    await page.mouse.wheel(0, deltaY);
    return fromTheEnd(feed);
  };
  await feed.hover();
  await expect.poll(() => turnTheWheel(-300)).toBeGreaterThan(200);
  await scrollAlmostToTheEnd(feed);
  const shift = await watchShift(page, 'Reading block 16');
  await othersWrite(book, delivered);
  expect(await shift()).toBeLessThan(8);
  const jump = page.getByRole('button', { name: /^Jump to the newest entry/ });
  await expect(jump).toHaveAccessibleName('Jump to the newest entry, 3 new entries');
  await scrollAlmostToTheEnd(feed);
  await expect(jump).toHaveAccessibleName('Jump to the newest entry, 3 new entries');

  await expect.poll(() => turnTheWheel(300)).toBeLessThan(2);
  await expect(jump).toBeHidden();
  await addEntry(book, '<p>Beam is back</p>');
  await expect(feed.getByText('Beam is back')).toBeInViewport();
  await expect.poll(() => fromTheEnd(feed)).toBeLessThan(2);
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
  const shift = await watchShift(page, 'Calibration note');

  await othersWrite(book, delivered);
  expect(await shift()).toBeLessThan(8);
  await expect(picked).toBeInViewport();
});

test('with the newest on top, a reader at the top sees the newest of what others write', async ({
  page,
  book,
}) => {
  await addReadingBlocks(book, 16);
  await showNewestOnTop(book);
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  const feed = timeline.locator('.logbook-content');
  const heading = (name: string) => timeline.getByRole('heading', { name, exact: true });
  const top = () => feed.evaluate((el) => el.scrollTop);

  for (let shift = 1; shift <= 5; shift++) {
    for (const note of [1, 2, 3, 4, 5]) await addEntry(book, `<h2>Shift ${shift}.${note}</h2>`);
    await expect(heading(`Shift ${shift}.5`)).toBeInViewport();
    await expect.poll(top).toBe(0);
  }
  // Firefox scrolls one page at most for each turn of the wheel.
  const topAfterWheel = async (deltaY: number) => {
    await page.mouse.wheel(0, deltaY);
    return top();
  };
  await feed.hover();
  for (let pause = 0; pause <= 400; pause += 100) {
    await expect.poll(() => topAfterWheel(900)).toBeGreaterThan(600);
    await expect.poll(() => topAfterWheel(-900)).toBe(0);
    await page.waitForTimeout(pause);
    await addEntry(book, `<h2>Written ${pause} ms after a look at older entries</h2>`);
    await expect(heading(`Written ${pause} ms after a look at older entries`)).toBeInViewport();
    await expect.poll(top).toBe(0);
  }
});

test('with the newest on top, new entries show at the top but leave a reader further down in place', async ({
  page,
  book,
}) => {
  await addReadingBlocks(book, 16);
  await showNewestOnTop(book);
  const delivered = watchInsertions(page);
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  const feed = timeline.locator('.logbook-content');

  await othersWrite(book, delivered);
  await expect(
    timeline.locator('app-snippet').filter({ hasText: 'Written elsewhere 3' }).first(),
  ).toBeInViewport();

  const reading = timeline.getByRole('heading', { name: 'Reading block 13', exact: true });
  await scrollToRead(feed, reading, 'down');
  const shift = await watchShift(page, 'Reading block 13');

  await othersWrite(book, delivered);
  expect(await shift()).toBeLessThan(8);
  await expect(reading).toBeInViewport();
});

test('an uploaded picture opens over the logbook instead of in another tab', async ({
  page,
  context,
  book,
}) => {
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  const editor = timeline.locator('.ck-editor__editable[contenteditable=true]');
  const marker = `Detector flat field ${Date.now()}`;
  await editor.fill(marker);
  await editor.press('End');
  await editor.press('Enter');
  const chooser = page.waitForEvent('filechooser');
  await timeline.getByRole('button', { name: 'Upload image from computer', exact: true }).click();
  await (await chooser).setFiles(join(__dirname, '../assets/attachment-edit.png'));
  await expect(editor.locator('img')).toBeVisible();
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && response.url().endsWith('/basesnippets'),
  );
  await timeline
    .locator('button')
    .filter({ has: page.locator('mat-icon', { hasText: /^send$/ }) })
    .click();
  const created = await saved;
  expect(created.ok(), await created.text()).toBeTruthy();

  const picture = timeline
    .locator('app-snippet')
    .filter({ has: page.getByText(marker, { exact: true }) })
    .getByRole('link', { name: /^View picture/ });
  const tabs: Page[] = [];
  context.on('page', (tab) => tabs.push(tab));
  await picture.click();
  const viewer = page.getByRole('dialog', { name: 'Picture of this entry', exact: true });
  await expect
    .poll(() => viewer.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  expect(tabs, 'The picture stays in this tab').toEqual([]);
  await viewer.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(viewer).toHaveCount(0);

  await picture.focus();
  await page.keyboard.press('Enter');
  await expect(viewer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(picture).toBeFocused();
  expect(tabs).toEqual([]);
});

test('the viewer pages through the pictures of an entry with what the author wrote about them', async ({
  page,
  book,
}) => {
  await addEntry(
    book,
    '<p>Reference spectra</p>' +
      '<figure class="image"><img src="/reading-regression-edge.svg" alt="Fe K-edge of the references">' +
      '<figcaption>Fe K-edge of the references R1 to R3</figcaption></figure>' +
      '<figure class="image"><img src="/reading-regression-difference.svg" alt="Difference spectra of S1"></figure>',
  );
  await page.route('**/reading-regression-*.svg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000"><rect width="1600" height="1000" fill="#345471"/></svg>',
    }),
  );
  try {
    await openTimeline(page, book);
    const first = page.locator('app-logbook-item').getByRole('button', {
      name: 'View picture: Fe K-edge of the references R1 to R3',
      exact: true,
    });
    await first.focus();
    await page.keyboard.press('Enter');
    const viewer = page.getByRole('dialog', { name: 'Pictures of this entry', exact: true });
    await expect(viewer.getByText('Picture 1 of 2', { exact: true })).toBeVisible();
    await expect(
      viewer.getByText('Fe K-edge of the references R1 to R3', { exact: true }),
    ).toBeVisible();
    await expect(viewer.getByRole('button', { name: 'Previous picture' })).toBeDisabled();

    const shown = viewer.locator('.viewer__picture');
    const fitted = await shown.boundingBox();
    const next = await viewer.getByRole('button', { name: 'Next picture' }).boundingBox();
    expect(next.x, 'The button to the next picture lies beside it').toBeGreaterThanOrEqual(
      fitted.x + fitted.width,
    );
    await viewer.getByRole('button', { name: 'Real size' }).click();
    await expect.poll(async () => (await shown.boundingBox()).width).toBe(1600);
    const stage = viewer.locator('.viewer__stage');
    const left = await stage.evaluate((element) => element.scrollLeft);
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => stage.evaluate((element) => element.scrollLeft)).toBe(left + 120);
    await expect(viewer.getByText('Picture 1 of 2', { exact: true })).toBeVisible();
    await viewer.getByRole('button', { name: 'Real size' }).click();
    await expect.poll(async () => (await shown.boundingBox()).width).toBeLessThan(1600);

    await page.keyboard.press('ArrowRight');
    await expect(viewer.getByText('Picture 2 of 2', { exact: true })).toBeVisible();
    await expect(viewer.getByText('Difference spectra of S1', { exact: true })).toBeVisible();
    await expect(viewer.getByRole('button', { name: 'Next picture' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    await expect(first).toBeFocused();
  } finally {
    await page.unrouteAll({ behavior: 'wait' });
  }
});

test('a tag on an entry shows only the entries with that tag', async ({ page, book }) => {
  await addEntry(book, '<p>Mirror pitch realigned</p>', ['alignment']);
  await addEntry(book, '<p>Ion pump restarted</p>', ['vacuum']);
  await addEntry(book, '<p>Slits recentred</p>', ['alignment', 'optics']);
  await addEntry(book, '<p>Window flange checked</p>', ['optics']);
  await openTimeline(page, book);
  const feed = page.locator('app-logbook-item');
  const entries = feed.locator('app-snippet');
  await expect(entries).toHaveCount(4);

  await feed
    .getByRole('button', { name: 'Show only entries with the tag alignment', exact: true })
    .first()
    .click();
  const bar = feed.getByRole('group', { name: 'Tag filter' });
  await expect(bar.getByRole('status')).toHaveText('2 entries');
  await expect(entries).toHaveCount(2);
  await expect(entries.filter({ hasText: 'Ion pump restarted' })).toHaveCount(0);
  await expect(page.locator('app-search')).toHaveCount(0);

  await feed
    .getByRole('button', { name: 'Show only entries with the tag optics', exact: true })
    .click();
  await expect(bar.getByRole('status')).toHaveText('1 entry');
  await expect(entries).toHaveText([/Slits recentred/]);

  await bar.getByRole('button', { name: 'Remove the tag alignment from the filter' }).click();
  await expect(bar.getByRole('status')).toHaveText('2 entries');
  await expect(entries).toHaveText([/Slits recentred/, /Window flange checked/]);
  await expect(bar.getByRole('button', { name: /^Remove the tag/ })).toHaveAccessibleName(
    'Remove the tag optics from the filter',
  );
  await bar.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(bar).toHaveCount(0);
  await expect(entries).toHaveCount(4);
});

async function showFeeds(book: LiveBook, feeds: { title: string; tags: string[] }[]) {
  const view = `views/${book.viewId}`;
  const { configuration } = await (await book.api.get(view)).json();
  const [{ config }] = configuration.widgetConfig;
  configuration.widgetConfig = feeds.map(({ title, tags }) => ({
    config: {
      general: { ...config.general, title },
      filter: { ...config.filter, tags },
      view: { ...config.view, order: ['defaultOrder DESC'] },
    },
  }));
  await expect(await book.api.patch(view, { data: { configuration } })).toBeOK();
}

test('a tag narrows only the feed it was clicked in', async ({ page, book }) => {
  await showFeeds(book, [
    { title: 'Shift', tags: ['beam'] },
    { title: 'Logbook view', tags: ['ops'] },
  ]);
  await addEntry(book, '<p>Shared handover</p>', ['handover', 'beam', 'ops']);
  await addEntry(book, '<p>Handover for the operators</p>', ['handover', 'ops']);
  for (let index = 1; index <= 25; index++) {
    await addEntry(book, `<h2>Scan ${index}</h2><p>Counts as expected.</p>`, ['beam', 'ops']);
  }
  await addEntry(book, '<p>Handover at the beamline</p>', ['handover', 'beam']);
  await page.goto(`/logbooks/${book.id}/dashboard`);
  const [shift, usual] = [0, 1].map((index) => page.locator('app-logbook-item').nth(index));
  await expect(shift.getByText('Handover at the beamline')).toBeInViewport();
  await expect(usual.getByRole('heading', { name: 'Scan 25', exact: true })).toBeInViewport();

  await shift
    .getByRole('button', { name: 'Show only entries with the tag handover', exact: true })
    .first()
    .click();
  await expect(shift.getByRole('group', { name: 'Tag filter' }).getByRole('status')).toHaveText(
    '2 entries',
  );
  await expect(shift.locator('app-snippet')).toHaveText([
    /Handover at the beamline/,
    /Shared handover/,
  ]);
  await expect(usual.getByRole('group', { name: 'Tag filter' })).toHaveCount(0);
  await expect(usual.getByRole('heading', { name: 'Scan 25', exact: true })).toBeInViewport();
});

test('a picked tag shows its entries with their comments and with what they reply to', async ({
  page,
  book,
}) => {
  const under = async (parentId: string, linkType: string, text: string, tags: string[]) =>
    expect(
      await book.api.post('basesnippets', {
        data: {
          snippetType: 'paragraph',
          linkType,
          parentId,
          ownerGroup: 'admin',
          textcontent: `<p>${text}</p>`,
          tags,
        },
      }),
    ).toBeOK();
  // The comment was written before its entry got "followup"; the reply quotes an entry without it.
  const entry = await addEntry(book, '<p>Mirror pitch realigned</p>', ['alignment', 'followup']);
  await under(entry.id, 'comment', 'Checked again after the fill', ['alignment']);
  const reply = await addEntry(book, '<p>Agreed, repeat tomorrow</p>', ['followup']);
  await under(reply.id, 'quote', 'Beam position drifted overnight', ['alignment']);
  await addEntry(book, '<p>Ion pump restarted</p>', ['vacuum']);
  await openTimeline(page, book);
  const feed = page.locator('app-logbook-item');

  await feed
    .getByRole('button', { name: 'Show only entries with the tag followup', exact: true })
    .first()
    .click();
  await expect(feed.getByRole('group', { name: 'Tag filter' }).getByRole('status')).toHaveText(
    '2 entries',
  );
  await expect(feed.getByText('Ion pump restarted')).toHaveCount(0);
  await expect(feed.getByText('Checked again after the fill')).toBeVisible();
  await expect(
    feed.locator('blockquote').getByText('Beam position drifted overnight'),
  ).toBeVisible();

  await under(entry.id, 'comment', 'And once more at noon', []);
  await expect(feed.getByText('And once more at noon')).toBeVisible();

  await feed
    .getByRole('button', { name: 'Search for the tag alignment', exact: true })
    .first()
    .click();
  await expect(page.getByPlaceholder('Search', { exact: true })).toHaveValue('#alignment');
  await expect(
    page.locator('app-search app-snippet').filter({ hasText: 'Mirror pitch realigned' }),
  ).toHaveCount(1);
});

test('entry numbers are hidden while a picked tag narrows the feed', async ({ page, book }) => {
  const view = `views/${book.viewId}`;
  const { configuration } = await (await book.api.get(view)).json();
  configuration.widgetConfig[0].config.view.showSnippetHeader = true;
  await expect(await book.api.patch(view, { data: { configuration } })).toBeOK();
  await addEntry(book, '<p>Mirror pitch realigned</p>', ['alignment']);
  await addEntry(book, '<p>Ion pump restarted</p>', ['vacuum']);
  await openTimeline(page, book);
  const feed = page.locator('app-logbook-item');
  const numbers = feed.locator('.entry__no');
  await expect(numbers).toHaveText(['#1', '#2']);

  await feed
    .getByRole('button', { name: 'Show only entries with the tag vacuum', exact: true })
    .click();
  await expect(feed.locator('app-snippet')).toHaveCount(1);
  await expect(numbers).toHaveCount(0);

  await feed
    .getByRole('group', { name: 'Tag filter' })
    .getByRole('button', { name: 'Clear', exact: true })
    .click();
  await expect(numbers).toHaveText(['#1', '#2']);
});

test('the focus follows the tag filter when the keyboard changes it', async ({ page, book }) => {
  await addEntry(book, '<p>Mirror pitch realigned</p>', ['alignment', 'optics']);
  await addEntry(book, '<p>Ion pump restarted</p>', ['vacuum']);
  await openTimeline(page, book);
  const feed = page.locator('app-logbook-item');
  const entries = feed.locator('app-snippet');
  const bar = feed.getByRole('group', { name: 'Tag filter' });
  const remove = (tag: string) =>
    bar.getByRole('button', { name: `Remove the tag ${tag} from the filter` });

  for (const tag of ['alignment', 'optics']) {
    await feed
      .getByRole('button', { name: `Show only entries with the tag ${tag}`, exact: true })
      .focus();
    await page.keyboard.press('Enter');
    await expect(remove(tag)).toBeFocused();
    await expect(entries).toHaveCount(1);
    await expect(remove(tag)).toBeFocused();
  }

  await remove('alignment').focus();
  await page.keyboard.press('Enter');
  await expect(remove('optics')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(bar).toHaveCount(0);
  await expect(feed.locator('.logbook-content')).toBeFocused();
  await expect(entries).toHaveCount(2);

  await feed
    .getByRole('button', { name: 'Show only entries with the tag vacuum', exact: true })
    .focus();
  await page.keyboard.press('Enter');
  await expect(remove('vacuum')).toBeFocused();
  await bar.getByRole('button', { name: 'Clear', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(feed.locator('.logbook-content')).toBeFocused();
});

for (const onTop of ['oldest', 'newest']) {
  test(`an older entry stays where it is read when its tag is picked and cleared, with the ${onTop} on top`, async ({
    page,
    book,
  }) => {
    if (onTop === 'newest') await showNewestOnTop(book);
    for (let scan = 1; scan <= 60; scan++) {
      await addEntry(book, `<h2>Scan ${scan}</h2><p>${'Counts as expected. '.repeat(12)}</p>`, [
        scan % 2 ? 'odd' : 'even',
      ]);
    }
    await openTimeline(page, book);
    const timeline = page.locator('app-logbook-item');
    const feed = timeline.locator('.logbook-content');
    const bar = timeline.getByRole('group', { name: 'Tag filter' });
    const reading = timeline.getByRole('heading', { name: 'Scan 21', exact: true });
    await scrollToRead(feed, reading, onTop === 'newest' ? 'down' : 'up');
    const before = await topIn(feed, reading);

    await timeline
      .locator('app-snippet')
      .filter({ has: page.getByRole('heading', { name: 'Scan 21', exact: true }) })
      .getByRole('button', { name: 'Show only entries with the tag odd', exact: true })
      .click();
    await expect(bar.getByRole('status')).toHaveText('30 entries');
    await expect(timeline.getByRole('heading', { name: 'Scan 20', exact: true })).toHaveCount(0);
    // The bar takes its height from the feed, so the entry stands that much higher on the page.
    await expect.poll(() => topIn(feed, reading)).toBeCloseTo(before, -1);

    // Widening the feed puts entries between the ones shown: the first one in sight stays.
    const first = timeline.getByRole('heading', {
      name: `Scan ${onTop === 'newest' ? 23 : 19}`,
      exact: true,
    });
    const firstAt = await topIn(feed, first);
    await bar.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(bar).toHaveCount(0);
    await expect(timeline.getByRole('heading', { name: 'Scan 20', exact: true })).toBeVisible();
    await expect.poll(() => topIn(feed, first)).toBeCloseTo(firstAt, -1);
    await expect(reading).toBeInViewport();
  });
}

for (const onTop of ['oldest', 'newest']) {
  test(`clearing a tag that few entries have goes back to what was read, with the ${onTop} on top`, async ({
    page,
    book,
  }) => {
    if (onTop === 'newest') await showNewestOnTop(book);
    for (let scan = 1; scan <= 60; scan++) {
      await addEntry(book, `<h2>Scan ${scan}</h2><p>${'Counts as expected. '.repeat(12)}</p>`, [
        scan === 5 || scan === 21 ? 'rare' : 'usual',
      ]);
    }
    await openTimeline(page, book);
    const timeline = page.locator('app-logbook-item');
    const feed = timeline.locator('.logbook-content');
    const bar = timeline.getByRole('group', { name: 'Tag filter' });
    const reading = timeline.getByRole('heading', { name: 'Scan 21', exact: true });
    await scrollToRead(feed, reading, onTop === 'newest' ? 'down' : 'up');

    await timeline
      .locator('app-snippet')
      .filter({ has: page.getByRole('heading', { name: 'Scan 21', exact: true }) })
      .getByRole('button', { name: 'Show only entries with the tag rare', exact: true })
      .click();
    await expect(bar.getByRole('status')).toHaveText('2 entries');
    await expect(timeline.locator('app-snippet')).toHaveCount(2);

    await bar.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(bar).toHaveCount(0);
    await expect(timeline.getByRole('heading', { name: 'Scan 22', exact: true })).toBeAttached();
    await expect(reading).toBeInViewport();
  });
}

test('with the newest on top, a new entry above the one whose tag was picked is announced', async ({
  page,
  book,
}) => {
  await showNewestOnTop(book);
  const text = `<p>${'Counts as expected. '.repeat(12)}</p>`;
  for (let scan = 1; scan <= 40; scan++) {
    await addEntry(book, `<h2>Scan ${scan}</h2>${text}`, [scan <= 21 ? 'early' : 'late']);
  }
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  const feed = timeline.locator('.logbook-content');
  const reading = timeline.getByRole('heading', { name: 'Scan 21', exact: true });
  await scrollToRead(feed, reading, 'down');
  await timeline
    .locator('app-snippet')
    .filter({ has: page.getByRole('heading', { name: 'Scan 21', exact: true }) })
    .getByRole('button', { name: 'Show only entries with the tag early', exact: true })
    .click();
  const count = timeline.getByRole('group', { name: 'Tag filter' }).getByRole('status');
  await expect(count).toHaveText('21 entries');
  await expect(timeline.getByRole('heading', { name: 'Scan 22', exact: true })).toHaveCount(0);
  await expect(reading).toBeInViewport();

  await addEntry(book, `<h2>Repeat of scan 21</h2>${text}`, ['early']);
  await expect(count).toHaveText('22 entries');
  const jump = timeline.locator('button.float');
  await expect(jump).toContainText('1 new entry');
  await jump.click();
  await expect(timeline.getByRole('heading', { name: 'Repeat of scan 21' })).toBeInViewport();
});

async function countStartsAgain(feed: Locator, jump: Locator, deltaY: number) {
  await expect(jump).toBeHidden();
  await feed.hover();
  await expect(async () => {
    await feed.page().mouse.wheel(0, deltaY);
    await expect(jump).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(jump).toHaveAccessibleName('Jump to the newest entry');
}

test('entries that arrive while reading further up are counted until the reader goes to them', async ({
  page,
  book,
}) => {
  for (let index = 1; index <= 40; index++) {
    await addEntry(book, `<h2>Shift note ${index}</h2><p>${'Beam stable. '.repeat(12)}</p>`);
  }
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  await expect(
    timeline.getByRole('heading', { name: 'Shift note 40', exact: true }),
  ).toBeInViewport();
  const jump = timeline.getByRole('button', { name: /^Jump to the newest entry/ });
  await expect(jump).toBeHidden();
  await timeline.locator('.logbook-content').hover();
  await expect(async () => {
    await page.mouse.wheel(0, -900);
    await expect(jump).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(jump).toHaveAccessibleName('Jump to the newest entry');

  await addEntry(book, '<p>Arrived while reading: injection at 14:02</p>');
  await expect(jump).toHaveAccessibleName('Jump to the newest entry, 1 new entry');
  await addEntry(book, '<p>Arrived while reading: top-up resumed</p>');
  await expect(jump).toHaveAccessibleName('Jump to the newest entry, 2 new entries');
  await expect(jump).toContainText('2 new entries');

  await jump.click();
  await expect(
    timeline.getByText('Arrived while reading: top-up resumed', { exact: true }),
  ).toBeInViewport();
  await countStartsAgain(timeline.locator('.logbook-content'), jump, -900);
});

test('the count of new entries stays when the feed guesses the height of older ones anew', async ({
  page,
  book,
}) => {
  // A few more tall entries than short ones: after some short arrivals, short is the usual height.
  for (let index = 1; index <= 130; index++) {
    const isTall = index % 2 === 1 || index > 122;
    await addEntry(book, `<p>Shift note ${index}${isTall ? '<br>Beam stable.'.repeat(4) : ''}</p>`);
  }
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  const feed = timeline.locator('.logbook-content');
  await expect(feed.getByText('Shift note 130')).toBeInViewport();
  const jump = timeline.getByRole('button', { name: /^Jump to the newest entry/ });
  await feed.hover();
  await expect(async () => {
    await page.mouse.wheel(0, -300);
    expect(await fromTheEnd(feed)).toBeGreaterThan(600);
  }).toPass();

  for (let count = 1; count <= 8; count++) {
    await addEntry(book, `<p>Arrived while reading ${count}</p>`);
    await expect(jump).toHaveAccessibleName(
      `Jump to the newest entry, ${count} new ${count === 1 ? 'entry' : 'entries'}`,
    );
  }
});

test('a feed for several tags shows and counts what others write with any one of them', async ({
  page,
  book,
}) => {
  await showFeeds(book, [{ title: 'Logbook view', tags: ['beam', 'ops'] }]);
  for (let index = 1; index <= 30; index++) {
    await addEntry(book, `<h2>Shift note ${index}</h2><p>Beam stable.</p>`, ['beam', 'ops']);
  }
  await openTimeline(page, book, undefined, ['beam', 'ops']);
  const timeline = page.locator('app-logbook-item');
  const jump = timeline.getByRole('button', { name: /^Jump to the newest entry/ });
  await addEntry(book, '<p>Injection at 14:02</p>', ['beam']);
  await expect(timeline.getByText('Injection at 14:02', { exact: true })).toBeInViewport();

  await timeline.locator('.logbook-content').hover();
  await expect(async () => {
    await page.mouse.wheel(0, 900);
    await expect(jump).toBeVisible({ timeout: 500 });
  }).toPass();
  await addEntry(book, '<p>Vacuum checked</p>', ['vacuum']);
  await addEntry(book, '<p>Top-up resumed</p>', ['ops', 'vacuum']);
  await expect(jump).toHaveAccessibleName('Jump to the newest entry, 1 new entry');
  await jump.click();
  await expect(timeline.getByText('Top-up resumed', { exact: true })).toBeInViewport();
  await expect(timeline.getByText('Vacuum checked', { exact: true })).toHaveCount(0);
});

test('with the newest on top, a reader who scrolls down as an entry arrives stays there and is told', async ({
  page,
  book,
}) => {
  await addReadingBlocks(book, 30);
  await showNewestOnTop(book);
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  const feed = timeline.locator('.logbook-content');
  await feed.evaluate((feed) => {
    new MutationObserver((_, observer) => {
      if (!feed.textContent?.includes('Injection at 14:02')) return;
      observer.disconnect();
      feed.dispatchEvent(new WheelEvent('wheel', { deltaY: 900 }));
      feed.scrollTop = 900;
      const { top } = feed.getBoundingClientRect();
      const read = [...feed.querySelectorAll('h2')].find(
        (h2) => h2.getBoundingClientRect().top > top + 100,
      );
      (window as unknown as { read?: string | null }).read = read?.textContent;
    }).observe(feed, { childList: true, subtree: true });
  });

  await addEntry(book, '<p>Injection at 14:02</p>');
  const jump = timeline.getByRole('button', { name: /^Jump to the newest entry/ });
  await expect(jump).toHaveAccessibleName('Jump to the newest entry, 1 new entry');
  expect(await feed.evaluate((feed) => feed.scrollTop)).toBeGreaterThan(600);
  const read = await page.evaluate(() => (window as unknown as { read: string }).read);
  await expect(
    feed.getByRole('heading', { name: read, exact: true }),
    'what the reader was on',
  ).toBeInViewport();
  await jump.click();
  await expect(timeline.getByText('Injection at 14:02', { exact: true })).toBeInViewport();
  await countStartsAgain(feed, jump, 900);
});

async function addEntryAt(book: LiveBook, when: Date, textcontent: string) {
  const response = await book.api.post('basesnippets', {
    data: {
      snippetType: 'paragraph',
      linkType: 'paragraph',
      parentId: book.id,
      ownerGroup: 'admin',
      textcontent,
      createdAt: when.toISOString(),
      defaultOrder: when.getTime() * 1000,
    },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

async function recordDayLabels(page: Page) {
  await page.addInitScript(() => {
    const shown: string[] = [];
    (window as unknown as { dayLabels: string[] }).dayLabels = shown;
    new MutationObserver(() => {
      const label = document.querySelector('.feed__day');
      const text = label?.textContent?.trim() ?? '';
      if (label?.classList.contains('is-visible') && shown.at(-1) !== text) shown.push(text);
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class'],
    });
  });
  return () =>
    page.evaluate(() => (window as unknown as { dayLabels: string[] }).dayLabels.splice(0));
}

const nameOfDay = (day: Date) => {
  const parts: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' };
  if (day.getFullYear() !== new Date().getFullYear()) parts.year = 'numeric';
  return new Intl.DateTimeFormat('en-GB', parts).format(day);
};

test('while the feed scrolls, a label names the day of the entries in sight', async ({
  page,
  book,
}) => {
  const day = (daysAgo: number) => {
    const date = new Date();
    date.setDate(date.getDate() - daysAgo);
    date.setHours(10, 0, 0, 0);
    return date;
  };
  const posted = (when: Date, textcontent: string) => addEntryAt(book, when, textcontent);
  const oldest = day(3);
  for (const [daysAgo, label] of [
    [3, 'Calibration'],
    [1, 'Alignment'],
  ] as const) {
    for (let index = 1; index <= 4; index++) {
      const when = day(daysAgo);
      when.setMinutes(index);
      await posted(when, `<h2>${label} ${index}</h2><p>${'Beam stable. '.repeat(40)}</p>`);
    }
  }
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  const label = timeline.locator('.feed__day');
  await expect(label).toHaveCount(1);

  await timeline.locator('.logbook-content').hover();
  await expect(async () => {
    await page.mouse.wheel(0, -2000);
    await expect(timeline.getByRole('heading', { name: 'Calibration 1' })).toBeInViewport({
      timeout: 500,
    });
  }).toPass();
  const name = await page.evaluate(nameOfDay, oldest);
  await expect(label).toHaveClass(/is-visible/);
  await expect(label).toHaveText(name);
  await expect(label).not.toHaveClass(/is-visible/, { timeout: 4000 });

  await expect(async () => {
    await page.mouse.wheel(0, 2000);
    await expect(timeline.getByRole('heading', { name: 'Alignment 4' })).toBeInViewport({
      timeout: 500,
    });
  }).toPass();
  await expect(label).toHaveClass(/is-visible/);
  await expect(label).toHaveText(/^\s*(Yesterday|Today)\s*$/);
});

test('with the newest on top, the day label shows below the button to the newest entry', async ({
  page,
  book,
}) => {
  await addReadingBlocks(book, 16);
  await showNewestOnTop(book);
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  const label = timeline.locator('.feed__day');
  const jump = timeline.getByRole('button', { name: /^Jump to the newest entry/ });
  await timeline.locator('.logbook-content').hover();
  await expect(async () => {
    await page.mouse.wheel(0, 300);
    await expect(label).toHaveClass(/is-visible/, { timeout: 500 });
    await expect(jump).toBeVisible({ timeout: 500 });
  }).toPass();
  const gap = async () => {
    const [button, day] = [(await jump.boundingBox())!, (await label.boundingBox())!];
    return day.y - button.y - button.height;
  };
  await expect.poll(gap, 'both fade in with a small movement').toBeGreaterThanOrEqual(0);
});

test('the day label is right also while older entries are still on their way', async ({
  page,
  book,
}) => {
  const names: string[] = [];
  for (let daysAgo = 46; daysAgo > 1; daysAgo--) {
    const when = new Date();
    when.setDate(when.getDate() - daysAgo);
    names.push(await page.evaluate(nameOfDay, when));
    for (const hour of [10, 11]) {
      when.setHours(hour);
      await addEntryAt(book, when, `<h2>${names.at(-1)}</h2>`);
    }
  }
  await openTimeline(page, book);
  const feed = page.locator('app-logbook-item .logbook-content');
  await expect(feed.locator('h2').last()).toBeInViewport();

  let asked = 0;
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route(/\/basesnippets\?filter=/, async (route) => {
    if (isBufferRequest(route.request())) {
      asked++;
      await answered;
    }
    await route.fallback();
  });
  const look = () =>
    feed.evaluate(async (el) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const { top, bottom } = el.getBoundingClientRect();
      const first = [...el.querySelectorAll('app-snippet')].find((entry) => {
        const at = entry.getBoundingClientRect();
        return at.bottom > top && at.top < bottom;
      });
      const label = document.querySelector('app-logbook-item .feed__day')!;
      return {
        day: first?.querySelector('h2')!.textContent ?? 'no entry',
        label: label.classList.contains('is-visible') ? label.textContent!.trim() : 'no label',
      };
    });
  await feed.hover();
  await expect(async () => {
    await page.mouse.wheel(0, -120);
    expect(asked).toBe(1);
  }).toPass({ intervals: [100] });

  const named = new Set<string>();
  for (let turn = 1; turn <= 3; turn++) {
    await page.mouse.wheel(0, -120);
    await expect(async () => {
      const { day, label } = await look();
      expect(label).toBe(day);
      named.add(day);
    }).toPass({ timeout: 1000 });
  }
  expect(named.size).toBeGreaterThan(1);

  await expect(async () => {
    await page.mouse.wheel(0, -300);
    expect((await look()).day, 'the reader is past the loaded entries').toBe('no entry');
  }).toPass({ intervals: [50] });
  expect((await look()).label).toBe('no label');

  await expect(async () => {
    await page.mouse.wheel(0, 100);
    expect((await look()).day, 'one of them is in sight again').not.toBe('no entry');
  }).toPass({ intervals: [50] });
  const before = await look();
  expect(before.label).toBe(before.day);
  expect(asked).toBe(1);

  answer();
  await expect.poll(async () => (await look()).day, { intervals: [50] }).not.toBe(before.day);
  await expect(async () => {
    const { day, label } = await look();
    expect([day, 'no label']).toContain(label);
  }).toPass({ timeout: 500 });

  let turns = 0;
  await expect(async () => {
    // At the top of the feed, only a turn the other way moves it.
    await page.mouse.wheel(0, ++turns % 4 ? -900 : 300);
    expect((await look()).label).toBe(names[0]);
  }).toPass({ intervals: [100] });
});

test('the day label still goes away on its timer while the reader writes', async ({
  page,
  book,
}) => {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  for (let index = 1; index <= 8; index++) {
    const when = new Date(yesterday);
    when.setMinutes(index);
    await addEntryAt(book, when, `<h2>Shift ${index}</h2><p>${'Beam stable. '.repeat(40)}</p>`);
  }
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  const label = timeline.locator('.feed__day');
  await expect(timeline.getByRole('heading', { name: 'Shift 8', exact: true })).toBeInViewport();

  await timeline.locator('.logbook-content').hover();
  await page.mouse.wheel(0, -600);
  await expect(label).toHaveClass(/is-visible/);
  await timeline.locator('.composer .ck-editor__editable').click();
  await page.keyboard.type('Beam is back');
  await expect(label).not.toHaveClass(/is-visible/, { timeout: 4000 });
});

test('the day label stays hidden while the feed moves by itself', async ({ page, book }) => {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  for (let index = 1; index <= 8; index++) {
    const when = new Date(yesterday);
    when.setMinutes(index);
    await addEntryAt(book, when, `<h2>Shift ${index}</h2><p>${'Beam stable. '.repeat(40)}</p>`);
  }
  const dayLabels = await recordDayLabels(page);
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  await expect(timeline.getByRole('heading', { name: 'Shift 8', exact: true })).toBeInViewport();
  await page.waitForTimeout(500);
  expect(await dayLabels(), 'on opening').toEqual([]);

  await addEntry(book, '<h2>Arrived while following</h2><p>New entry</p>');
  await expect(
    timeline.getByRole('heading', { name: 'Arrived while following', exact: true }),
  ).toBeInViewport();
  await page.waitForTimeout(500);
  expect(await dayLabels(), 'when an entry arrives').toEqual([]);
});

test('the day label stays hidden when an entry arrives while the reader presses on the feed', async ({
  page,
  book,
}) => {
  await addReadingBlocks(book, 16);
  await showNewestOnTop(book);
  const dayLabels = await recordDayLabels(page);
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  const feed = timeline.locator('.logbook-content');
  const label = timeline.locator('.feed__day');
  const jump = timeline.getByRole('button', { name: /^Jump to the newest entry/ });
  const top = () => feed.evaluate((el) => el.scrollTop);
  await feed.hover();
  await expect(async () => {
    await page.mouse.wheel(0, 900);
    await expect(jump).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(label).not.toHaveClass(/is-visible/, { timeout: 4000 });
  expect(await dayLabels(), 'while the reader scrolls').toHaveLength(1);
  const before = await top();

  await page.mouse.down();
  await addEntry(book, '<h2>Arrived meanwhile</h2><p>New entry</p>');
  await expect(jump).toHaveAccessibleName('Jump to the newest entry, 1 new entry');
  await expect.poll(top).toBeGreaterThan(before);
  await page.waitForTimeout(500);
  await page.mouse.up();
  expect(await dayLabels(), 'when an entry arrives').toEqual([]);
});

import { devices, type Locator, type Page } from '@playwright/test';
import { expect, openTimeline, test } from './fixtures';

const line = (index: number) => `Line ${index} of the shift note`;

/** Type lines into the focused editor, each its own paragraph, as Enter makes them. */
async function typeLines(page: Page, from: number, to: number) {
  for (let index = from; index <= to; index++) {
    if (index > from) await page.keyboard.press('Enter');
    await page.keyboard.type(line(index));
  }
}

const heightOf = (what: Locator) =>
  what.evaluate((element) => ({
    client: element.clientHeight,
    scroll: element.scrollHeight,
  }));

/** Add lines to the focused editor until its text starts to scroll; returns the last height without. */
async function fillUntilScroll(page: Page, text: Locator, from: number) {
  let index = from;
  let before = await heightOf(text);
  for (; index < from + 80; index++) {
    await page.keyboard.press('Enter');
    await page.keyboard.insertText(line(index));
    const now = await heightOf(text);
    if (now.scroll > now.client) return { before, after: now, index };
    // Until it scrolls, the box only grows.
    expect(now.client).toBeGreaterThanOrEqual(before.client);
    before = now;
  }
  throw new Error('the box never started to scroll');
}

/** Whether the box reaches the top of the feed, less the margin and the dock's padding. */
async function fillsTheFeed(page: Page) {
  const timeline = page.locator('app-logbook-item');
  const feedTop = (await timeline.locator('.feed').boundingBox()).y;
  const boxTop = (await timeline.locator('.composer').boundingBox()).y;
  expect(boxTop - feedTop).toBeGreaterThanOrEqual(0);
  expect(boxTop - feedTop).toBeLessThanOrEqual(24);
}

function composer(page: Page) {
  const timeline = page.locator('app-logbook-item');
  return {
    box: timeline.locator('.composer'),
    text: timeline.locator('.ck-editor__editable'),
    toolbar: timeline.locator('.ck-toolbar'),
    expand: timeline.getByRole('button', { name: 'Open the full editor' }),
    send: timeline.getByRole('button', { name: 'Send', exact: true }),
    tags: timeline.locator('.composer__tagline'),
  };
}

for (const name of ['Pixel 7', 'iPhone 13'] as const) {
  const phone = devices[name];
  test.describe(`writing on a phone (${name})`, () => {
    test.use({
      viewport: phone.viewport,
      deviceScaleFactor: phone.deviceScaleFactor,
      userAgent: phone.userAgent,
      hasTouch: true,
      // Firefox has no mobile emulation; the size and touch still apply there.
      isMobile: async ({ browserName }, use) => use(browserName !== 'firefox'),
    });

    test('the box rests on one line and grows with the text until the feed is gone', async ({
      page,
      book,
    }) => {
      await openTimeline(page, book);
      const { box, text, toolbar, send, expand, tags } = composer(page);
      await expect(box).toHaveClass(/composer--compact/);
      await expect(expand).toBeVisible();
      await expect(send).toHaveCount(0);
      await expect(tags).toBeHidden();
      const rest = await heightOf(text);
      expect((await box.boundingBox()).height).toBeLessThan(56);

      await text.click();
      await expect(toolbar).toBeHidden();
      await expect(tags).toHaveText(/Add tags/);
      await typeLines(page, 1, 6);
      await expect(send).toBeVisible();
      const six = await heightOf(text);
      expect(six.client).toBeGreaterThan(rest.client * 4);
      expect(six.scroll).toBe(six.client);

      // It scrolls only once it has taken the room of the feed above it.
      const { before, after, index } = await fillUntilScroll(page, text, 7);
      expect(Math.abs(after.client - before.client)).toBeLessThanOrEqual(24);
      await fillsTheFeed(page);
      // The scrollbar runs along the box's right edge, and the text keeps clear of the expand button.
      const edges = await box.evaluate((element) => {
        const scroller = element.querySelector('.ck-editor__editable').getBoundingClientRect();
        const tool = element.querySelector('.composer__tool').getBoundingClientRect();
        const lines = [...element.querySelectorAll('.ck-editor__editable p')];
        return {
          inner:
            element.getBoundingClientRect().right -
            parseFloat(getComputedStyle(element).borderRightWidth),
          scroller: scroller.right,
          tool: tool.left,
          text: Math.max(...lines.map((line) => line.getBoundingClientRect().right)),
        };
      });
      expect(edges.inner - edges.scroller).toBeGreaterThanOrEqual(0);
      expect(edges.inner - edges.scroller).toBeLessThanOrEqual(4);
      expect(edges.text).toBeLessThanOrEqual(edges.tool);
      await page.keyboard.press('Enter');
      await typeLines(page, index + 1, index + 3);
      expect((await heightOf(text)).client).toBe(after.client);
      // The newest line and the buttons stay in sight while the box scrolls inside.
      await expect(text.getByText(line(index + 3))).toBeInViewport();
      for (const control of [send, expand, tags, page.getByRole('button', { name: 'Add a photo' })])
        await expect(control).toBeInViewport();

      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('Backspace');
      await expect.poll(async () => (await heightOf(text)).client).toBe(rest.client);
      const feed = page.locator('app-logbook-item .logbook-content');
      expect((await feed.boundingBox()).height).toBeGreaterThan(200);
    });

    test('the tags can be set before anything is written', async ({ page, book }) => {
      await openTimeline(page, book);
      const timeline = page.locator('app-logbook-item');
      const { box, text, tags } = composer(page);
      await text.click();
      await tags.click();
      // The pressed line is gone; with the focus in the tag editor the empty box does not rest.
      const tagInput = timeline.getByLabel('Add tags');
      await expect(tagInput).toBeFocused();
      await tagInput.fill('phone');
      await tagInput.press('Enter');
      await expect(timeline.locator('mat-chip-row')).toHaveText([/^\s*phone\b/]);
      await expect(box).not.toHaveClass(/composer--rest/);
    });

    test('a tap of a finger on the resting box puts the cursor into the text', async ({
      page,
      book,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'Only Chromium can hold a touch down.');
      await openTimeline(page, book);
      const { box, text } = composer(page);
      const { x, y, width, height } = await text.boundingBox();
      const touchPoints = [{ x: x + width / 2, y: y + height / 2 }];
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
      // tap() lifts before the page is drawn again; a finger stays down for some frames.
      await page.waitForTimeout(80);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(box).not.toHaveClass(/composer--rest/);
      await expect(text).toBeFocused();
    });

    test('with the keyboard up the box still grows to the top of the feed', async ({
      page,
      book,
    }) => {
      // The keyboard leaves about half of a phone screen.
      await page.setViewportSize({ width: phone.viewport.width, height: 450 });
      await openTimeline(page, book);
      const { text, send, expand, tags } = composer(page);
      await text.click();
      await page.keyboard.insertText(line(1));
      await fillUntilScroll(page, text, 2);
      await fillsTheFeed(page);
      for (const control of [send, expand, tags]) await expect(control).toBeInViewport();
    });

    test('the feed keeps where the reader is while the box grows and shrinks', async ({
      page,
      book,
    }) => {
      // Enough entries for the feed to scroll.
      for (let entry = 1; entry <= 12; entry++) {
        const response = await book.api.post('basesnippets', {
          data: {
            snippetType: 'paragraph',
            linkType: 'paragraph',
            parentId: book.id,
            ownerGroup: 'admin',
            textcontent: `<p>Earlier note ${entry}</p><p>with a second line</p>`,
          },
        });
        expect(response.ok(), await response.text()).toBeTruthy();
      }
      await openTimeline(page, book);
      const feed = page.locator('app-logbook-item .logbook-content');
      const { text } = composer(page);
      const scrollTop = () => feed.evaluate((element) => Math.round(element.scrollTop));
      const newest = await scrollTop();
      // Mobile WebKit has no mouse wheel in Playwright, so scroll up the way a wheel does: the feed
      // hears the reader's wheel and then moves.
      await feed.evaluate((element) => {
        element.dispatchEvent(new WheelEvent('wheel', { deltaY: -300, bubbles: true }));
        element.scrollBy(0, -300);
      });
      await expect.poll(scrollTop).toBeLessThan(newest - 200);
      await text.click();
      const reading = await scrollTop();
      await page.keyboard.insertText(line(1));
      await fillUntilScroll(page, text, 2);
      expect(await scrollTop()).toBe(reading);
      // The button to the newest entry goes with the feed, not onto the title above it.
      await expect(page.locator('app-logbook-item .float')).not.toBeInViewport();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('Backspace');
      await expect.poll(async () => (await feed.boundingBox()).height).toBeGreaterThan(200);
      expect(await scrollTop()).toBe(reading);
    });

    test('a short logbook stays in sight when the keyboard comes up', async ({ page, book }) => {
      for (const reading of ['First', 'Second']) {
        const response = await book.api.post('basesnippets', {
          data: {
            snippetType: 'paragraph',
            linkType: 'paragraph',
            parentId: book.id,
            ownerGroup: 'admin',
            textcontent: `<p>${reading} reading</p>`,
          },
        });
        expect(response.ok(), await response.text()).toBeTruthy();
      }
      await openTimeline(page, book);
      const entries = page.locator('app-logbook-item app-snippet');
      await expect(entries).toHaveCount(2);
      await composer(page).text.click();
      await page.setViewportSize({ width: phone.viewport.width, height: 450 });
      const feed = page.locator('app-logbook-item .logbook-content');
      await expect.poll(async () => (await feed.boundingBox()).height).toBeLessThan(300);
      for (const reading of ['First', 'Second'])
        await expect(entries.getByText(`${reading} reading`)).toBeInViewport();
    });

    test('the full editor takes the draft and gives back what was not sent', async ({
      page,
      book,
    }) => {
      await openTimeline(page, book);
      const { text, expand, tags } = composer(page);
      await text.click();
      await typeLines(page, 1, 3);
      await tags.click();
      const tagInput = page.locator('app-logbook-item').getByLabel('Add tags');
      await tagInput.fill('phone');
      await tagInput.press('Enter');

      await expand.click();
      const dialog = page.getByRole('dialog');
      const full = dialog.locator('.ck-editor__editable');
      await expect(dialog.getByRole('heading', { name: 'New entry' })).toBeVisible();
      await expect(full).toContainText(line(1));
      await expect(full).toContainText(line(3));
      await expect(dialog.locator('mat-chip-row')).toHaveText([/^\s*phone\b/]);
      await expect(text).toHaveText('');
      await full.press('End');
      await page.keyboard.type(', checked');

      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(text).toContainText(line(1));
      await expect(text).toContainText(`${line(3)}, checked`);
      await expect(page.locator('app-logbook-item mat-chip-row')).toHaveText([/^\s*phone\b/]);
      await expect(text).toBeFocused();
      // One goes on writing where the note ends.
      await page.keyboard.type(' twice');
      await expect(text).toContainText(`${line(3)}, checked twice`);
    });

    test('tags set in an empty full editor come back on Cancel', async ({ page, book }) => {
      await openTimeline(page, book);
      const { text, expand } = composer(page);
      await expand.click();
      const dialog = page.getByRole('dialog');
      const dialogTags = dialog.getByLabel('Add tags');
      await dialogTags.fill('pending');
      await dialogTags.press('Enter');
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('app-logbook-item mat-chip-row')).toHaveText([/^\s*pending\b/]);
      await expect(text).toBeFocused();
    });

    test('many tags leave the text on the screen with the keyboard up', async ({ page, book }) => {
      const response = await book.api.post('basesnippets', {
        data: {
          snippetType: 'paragraph',
          linkType: 'paragraph',
          parentId: book.id,
          ownerGroup: 'admin',
          textcontent: '<p>Tagged</p>',
          tags: Array.from({ length: 9 }, (_, index) => `measurement-${index}`),
        },
      });
      expect(response.ok(), await response.text()).toBeTruthy();
      await page.setViewportSize({ width: phone.viewport.width, height: 450 });
      await openTimeline(page, book);
      const { text, send, expand, tags } = composer(page);
      await text.click();
      await page.keyboard.type(line(1));
      await tags.click();
      const tagInput = page.locator('app-logbook-item').getByLabel('Add tags');
      await expect(tagInput).toBeFocused();
      for (const control of [text, expand, send, tagInput]) await expect(control).toBeInViewport();
      // The open suggestions lie over the text.
      await tagInput.press('Escape');
      await text.click();
      await fillUntilScroll(page, text, 2);
      await fillsTheFeed(page);
      for (const control of [text, expand, send]) await expect(control).toBeInViewport();
    });

    test('after a send from the full editor the box holds the tags of that entry', async ({
      page,
      book,
    }) => {
      await openTimeline(page, book);
      const timeline = page.locator('app-logbook-item');
      const { text, expand, tags } = composer(page);
      const chips = (within: Locator) => within.locator('mat-chip-row');
      await text.click();
      await page.keyboard.type('Retagged in the full editor');
      await tags.click();
      const tagInput = timeline.getByLabel('Add tags');
      await tagInput.fill('alpha');
      await tagInput.press('Enter');

      await expand.click();
      const dialog = page.getByRole('dialog');
      await expect(chips(dialog)).toHaveText([/^\s*alpha\b/]);
      await dialog.getByRole('button', { name: 'Remove tag alpha' }).click();
      const dialogTags = dialog.getByLabel('Add tags');
      await dialogTags.fill('beta');
      await dialogTags.press('Enter');
      await dialog.getByRole('button', { name: 'Add entry' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(
        timeline.locator('app-snippet').getByText('Retagged in the full editor'),
      ).toBeVisible();

      await expect(chips(timeline.locator('.composer'))).toHaveText([/^\s*beta\b/]);
      // An empty box has no tags of its own again: the full editor starts from the newest entry.
      await expand.click();
      await expect(chips(dialog)).toHaveText([/^\s*beta\b/]);
    });

    test('a failed send leaves the buttons of a full-height draft on the screen', async ({
      page,
      book,
    }) => {
      await openTimeline(page, book);
      const timeline = page.locator('app-logbook-item');
      const { text, send } = composer(page);
      await text.click();
      await page.keyboard.insertText(line(1));
      await fillUntilScroll(page, text, 2);
      await page.route('**/basesnippets', (route) =>
        route.request().method() === 'POST' ? route.abort() : route.continue(),
      );
      await send.click();
      await expect(timeline.getByRole('alert')).toBeVisible();
      // The error line takes its height from the box, not from the buttons under it.
      await expect
        .poll(async () => {
          const dock = await timeline.locator('.dock').boundingBox();
          return dock.y + dock.height;
        })
        .toBeLessThanOrEqual(page.viewportSize().height);
    });

    test('a note sent from the full editor after a failed send leaves no error behind', async ({
      page,
      book,
    }) => {
      await openTimeline(page, book);
      const timeline = page.locator('app-logbook-item');
      const { text, send, expand } = composer(page);
      await text.click();
      await page.keyboard.type('Sent at the second attempt');
      await page.route('**/basesnippets', (route) =>
        route.request().method() === 'POST' ? route.abort() : route.continue(),
      );
      await send.click();
      await expect(timeline.getByRole('alert')).toBeVisible();
      await page.unroute('**/basesnippets');
      await expand.click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: 'Add entry' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(
        timeline.locator('app-snippet').getByText('Sent at the second attempt'),
      ).toBeVisible();
      await expect(timeline.getByRole('alert')).toHaveCount(0);
    });

    test('what floats over the feed does not spill out of it when the box takes its room', async ({
      page,
      book,
    }) => {
      await openTimeline(page, book);
      const hint = page.locator('.feed__empty').getByText('Write the first one below.');
      await expect(hint).toBeInViewport();
      const { text } = composer(page);
      await text.click();
      await page.keyboard.insertText(line(1));
      await fillUntilScroll(page, text, 2);
      await expect(hint).not.toBeInViewport();
    });

    test('in landscape with the keyboard up the line one writes stays readable', async ({
      page,
      book,
    }) => {
      await page.setViewportSize({ width: 863, height: 360 });
      await openTimeline(page, book);
      const { text } = composer(page);
      await text.click();
      await page.setViewportSize({ width: 863, height: 170 });
      await page.keyboard.type(line(1));
      await expect(text.getByText(line(1))).toBeInViewport({ ratio: 0.9 });
    });

    test('a slow press on the expand button of the resting box opens the full editor', async ({
      page,
      book,
    }) => {
      await openTimeline(page, book);
      const { expand } = composer(page);
      const before = await expand.boundingBox();
      await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
      await page.mouse.down();
      // A finger stays down longer than a scripted click; the button must not move meanwhile.
      await page.waitForTimeout(150);
      expect(await expand.boundingBox()).toEqual(before);
      await page.mouse.up();
      await expect(page.getByRole('dialog').locator('.ck-editor__editable')).toBeVisible();
    });

    test('an entry goes out from the box and from the full editor, and both end empty', async ({
      page,
      book,
    }) => {
      await openTimeline(page, book);
      const timeline = page.locator('app-logbook-item');
      const { text, send, expand } = composer(page);
      const saved = () =>
        page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' && response.url().endsWith('/basesnippets'),
        );

      await text.click();
      // Spaces alone are nothing to send.
      await page.keyboard.type('   ');
      await expect(send).toHaveCount(0);
      await page.keyboard.type('Sent from the chat box');
      const first = saved();
      await send.click();
      expect((await first).ok()).toBeTruthy();
      await expect(
        timeline.locator('app-snippet').getByText('Sent from the chat box'),
      ).toBeVisible();
      await expect(text).toHaveText('');
      await expect(send).toHaveCount(0);
      await expect(text).toBeFocused();

      await page.keyboard.type('Sent from the full editor');
      await expand.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.locator('.ck-editor__editable')).toHaveText('Sent from the full editor');
      const second = saved();
      await dialog.getByRole('button', { name: 'Add entry' }).click();
      expect((await second).ok()).toBeTruthy();
      await expect(dialog).toHaveCount(0);
      await expect(
        timeline.locator('app-snippet').getByText('Sent from the full editor'),
      ).toBeVisible();
      await expect(text).toHaveText('');
    });
  });
}

test('the desktop composer keeps its toolbar and Send button', async ({ page, book }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openTimeline(page, book);
  const { box, text, toolbar, expand, tags } = composer(page);
  await expect(box).not.toHaveClass(/composer--compact/);
  await expect(expand).toHaveCount(0);
  await expect(tags).toHaveCount(0);
  await expect(page.locator('app-logbook-item').getByLabel('Add tags')).toBeVisible();
  await text.click();
  await expect(toolbar).toBeVisible();
  await expect(composer(page).send).toHaveClass(/composer__send/);
});

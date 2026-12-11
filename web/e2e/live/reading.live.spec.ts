import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { test, expect, frontendURL, openTimeline, submitEntry, type LiveBook } from './fixtures';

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

test('a tag on an entry opens the search for that tag', async ({ page, book }) => {
  await addEntry(book, '<p>Mirror pitch realigned</p>', ['alignment']);
  await addEntry(book, '<p>Ion pump restarted</p>', ['vacuum']);
  await addEntry(book, '<p>Slits recentred</p>', ['alignment', 'optics']);
  await openTimeline(page, book);
  await page
    .locator('app-logbook-item')
    .getByRole('button', { name: 'Search for the tag alignment', exact: true })
    .first()
    .click();
  await expect(page.getByPlaceholder('Search', { exact: true })).toHaveValue('#alignment');
  const results = page.locator('app-search app-snippet');
  await expect(results).toHaveCount(2);
  await expect(results.filter({ hasText: 'Mirror pitch realigned' })).toHaveCount(1);
  await expect(results.filter({ hasText: 'Slits recentred' })).toHaveCount(1);
  await expect(
    page.locator('app-search').getByRole('button', { name: /^Search for the tag/ }),
  ).toHaveCount(0);
});

test('a copied link opens the logbook at that entry', async ({ page, context, book }) => {
  const ids: string[] = [];
  for (let index = 1; index <= 70; index++) {
    const entry = await addEntry(
      book,
      `<h2>Linked measurement ${index}</h2><p>Intensity ${index}</p>`,
    );
    ids.push(entry.id);
  }
  const [oldest, newest] = [ids[0], ids[ids.length - 1]];
  await page.addInitScript(() => {
    document.addEventListener('copy', () => {
      const field = document.activeElement as HTMLTextAreaElement | null;
      (window as unknown as { copiedLink?: string }).copiedLink = field?.value;
    });
  });
  await openTimeline(page, book);
  await page
    .locator('app-logbook-item app-snippet')
    .filter({ has: page.getByRole('heading', { name: 'Linked measurement 70', exact: true }) })
    .getByRole('button', { name: 'Entry actions' })
    .click();
  await page.getByRole('menuitem', { name: 'Copy link', exact: true }).click();
  await expect(page.getByText('Link to this entry copied', { exact: true })).toBeVisible();
  const link = await page.evaluate(() => (window as unknown as { copiedLink?: string }).copiedLink);
  expect(link).toBe(`${frontendURL}/logbooks/${book.id}/dashboard-item?id=0&entry=${newest}`);

  const reader = await context.newPage();
  const timeline = reader.locator('app-logbook-item');
  await reader.goto(link!.replace(newest, oldest));
  await expect(
    timeline.getByRole('heading', { name: 'Linked measurement 1', exact: true }),
  ).toBeInViewport();
  await expect(
    timeline.getByRole('button', { name: 'Jump to the newest entry', exact: true }),
  ).toBeVisible();

  await reader.goto(link!.replace(newest, '0'.repeat(24)));
  await expect(reader.getByText('The linked entry is not in this view.')).toBeVisible();
  await expect(
    timeline.getByRole('heading', { name: 'Linked measurement 70', exact: true }),
  ).toBeInViewport();
});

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
  await expect(jump).toBeHidden();
});

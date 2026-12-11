import type { Locator } from '@playwright/test';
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

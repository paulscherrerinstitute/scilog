import type { Locator, Page } from '@playwright/test';
import { test, expect, openTimeline } from './fixtures';
import { richTextEditor } from './rich-text-editor';

const toolbar = (page: Page) => page.locator('app-logbook-item .composer .ck-toolbar');
const leaveTheBox = (page: Page) =>
  page.locator('app-logbook-item .logbook-content').click({ position: { x: 8, y: 8 } });

test('the editor tools show while a new entry is written and hide in an empty box left alone', async ({
  page,
  book,
}) => {
  await openTimeline(page, book);
  const editor = richTextEditor(page.locator('app-logbook-item'));
  await expect(editor.editable).toBeVisible();
  await expect(toolbar(page)).toBeHidden();

  await editor.editable.click();
  await expect(toolbar(page)).toBeVisible();
  await leaveTheBox(page);
  await expect(toolbar(page)).toBeHidden();

  await editor.replaceText('Beam is back');
  await expect(toolbar(page)).toBeVisible();
  await leaveTheBox(page);
  await page.waitForTimeout(600);
  await expect(toolbar(page)).toBeVisible();
});

test('Alt+F10 in a resting entry box moves the cursor to the editor tools', async ({
  page,
  book,
}) => {
  await openTimeline(page, book);
  const editor = richTextEditor(page.locator('app-logbook-item'));
  await expect(editor.editable).toBeVisible();
  await editor.editable.focus();
  await expect(editor.editable).toBeFocused();
  await expect(toolbar(page)).toBeHidden();

  await page.keyboard.press('Alt+F10');
  await expect(toolbar(page).locator(':is(button, .ck-button):focus')).toHaveCount(1);
});

test('the row and column tools of a table sit on the table, not on the editor toolbar', async ({
  page,
  book,
}) => {
  const unknownTools: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('toolbarview-item-unavailable')) unknownTools.push(message.text());
  });
  await openTimeline(page, book);
  const editor = richTextEditor(page.locator('app-logbook-item'));
  await editor.editable.click();
  await expect(toolbar(page)).toBeVisible();
  const button = (scope: Locator, name: string) =>
    scope.getByRole('button', { name, exact: true, includeHidden: true });
  for (const name of ['Column', 'Row']) {
    await expect(button(toolbar(page), name), name).toHaveCount(0);
  }

  await button(toolbar(page), 'Insert table').click();
  await page.locator('.ck-insert-table-dropdown-grid-box').first().click();
  const tableTools = page.getByRole('toolbar', { name: 'Table toolbar' });
  await expect(button(tableTools, 'Column')).toBeVisible();
  await expect(button(tableTools, 'Row')).toBeVisible();
  expect(unknownTools).toEqual([]);
});

test.describe('on a touch screen', () => {
  test.skip(({ browserName }) => browserName === 'firefox', 'Firefox has no touch device mode');
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

  test('opening a logbook does not focus the editor, so no keyboard pops up', async ({
    page,
    book,
  }) => {
    await page.goto(`/logbooks/${book.id}/dashboard-item?id=0`);
    const editable = page.locator('app-logbook-item .ck-editor__editable[contenteditable=true]');
    await expect(editable).toBeVisible();
    await expect
      .poll(() =>
        editable.evaluate(
          (element) =>
            (element as HTMLElement & { ckeditorInstance?: { state: string } }).ckeditorInstance
              ?.state,
        ),
      )
      .toBe('ready');
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    await expect(editable).not.toBeFocused();
  });
});

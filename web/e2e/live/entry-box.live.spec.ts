import type { Locator, Page } from '@playwright/test';
import { test, expect, openTimeline, reloadTimeline } from './fixtures';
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

test('the emoji picker and autocomplete insert emoji in a saved entry', async ({ page, book }) => {
  await openTimeline(page, book);
  const feed = page.locator('app-logbook-item');
  const editor = richTextEditor(feed);
  await editor.replaceText('First scan complete ');
  await feed.getByRole('button', { name: 'Emoji', exact: true }).click();
  await page.locator('.ck-emoji__search input').fill('rocket');
  await page.getByRole('button', { name: 'rocket', exact: true }).click();
  await expect(editor.editable).toContainText('🚀');
  await page.keyboard.type(' :smile');
  await page.getByRole('button', { name: /😄/ }).click();
  await expect(editor.editable).toContainText('😄');
  await feed.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(feed.locator('article')).toContainText(['First scan complete 🚀 😄']);
});

test('Space converts standalone emoticons and Backspace undoes the conversion', async ({
  page,
  book,
}) => {
  await openTimeline(page, book);
  const editor = richTextEditor(page.locator('app-logbook-item'));
  await editor.editable.click();
  await page.keyboard.type(':)');
  await expect(editor.editable).toHaveText(':)');
  await page.keyboard.press('Space');
  await expect(editor.editable).toHaveText('🙂');
  await page.keyboard.press('Backspace');
  await expect(editor.editable).toHaveText(':)');

  await editor.replaceText('');
  await page.keyboard.type(':) :-) :( :-( :D :-D ;) ;-) :P :-P :O :-O end');
  await expect(editor.editable).toHaveText('🙂 🙂 🙁 🙁 😄 😄 😉 😉 😛 😛 😮 😮 end');
  await page.keyboard.press('Enter');
  await page.keyboard.type('x:) :/ :| 8) -> ... end');
  await expect(editor.editable.locator('p').last()).toHaveText('x:) :/ :| 8) -> ... end');
});

test('typed measurement bounds stay literal after saving and reloading', async ({ page, book }) => {
  await openTimeline(page, book);
  const feed = page.locator('app-logbook-item');
  const editor = richTextEditor(feed);
  const measurements = [
    'pressure <3 mbar after bake-out',
    'gap <3 mm, flux >3e12',
    '<3 h of beam left',
  ];
  await editor.editable.click();
  for (const [index, measurement] of measurements.entries()) {
    if (index) await page.keyboard.press('Enter');
    await page.keyboard.type(measurement);
  }
  await expect(editor.editable.locator('p')).toHaveText(measurements);
  await feed.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(feed.locator('article')).toContainText(measurements[0]);
  await reloadTimeline(page);
  for (const measurement of measurements) {
    await expect(feed.locator('article')).toContainText(measurement);
  }
});

test('emoticons stay literal in inline code and code blocks', async ({ page, book }) => {
  await openTimeline(page, book);
  const editor = richTextEditor(page.locator('app-logbook-item'));
  await editor.editable.click();
  await page.keyboard.type('`abc defg`');
  const inline = editor.editable.locator('p code');
  await inline.click();
  await page.keyboard.type(':) ');
  await expect(inline).toHaveText('abc :) defg');

  await editor.replaceText('');
  await page.keyboard.type('```');
  await page.keyboard.type(':-D end');
  await expect(editor.editable.locator('pre code')).toHaveText(':-D end');
});

test('Enter preserves ordinary colon text and starts a new paragraph', async ({ page, book }) => {
  await openTimeline(page, book);
  const editor = richTextEditor(page.locator('app-logbook-item'));
  await editor.editable.click();
  await expect(page.getByRole('button', { name: 'Emoji', exact: true })).toBeEnabled();

  const lines = [
    'beam is back :)',
    ':(',
    ':D',
    'beam is back :-)',
    'slice x[:5]',
    'config {"mode":"fly"}',
    ':zzqqzz',
  ];
  for (const line of lines) {
    await page.keyboard.type(line);
    // Let CKEditor's 100 ms suggestion debounce finish before pressing Enter.
    await page.waitForTimeout(300);
    await page.keyboard.press('Enter');
    await expect(editor.editable).toBeFocused();
  }
  await page.keyboard.type('next line');
  await expect(editor.editable.locator('p')).toHaveText([...lines, 'next line']);
});

test('emoji suggestions stay in view near the bottom edge', async ({ page, book }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await openTimeline(page, book);
  const editor = richTextEditor(page.locator('app-logbook-item'));
  await editor.editable.click();
  await expect(page.getByRole('button', { name: 'Emoji', exact: true })).toBeEnabled();
  await page.keyboard.type(':celebration');
  const suggestions = page.locator('.ck-mentions');
  await expect(suggestions.getByText('Show all emoji...')).toBeVisible();
  await expect(suggestions).toBeInViewport({ ratio: 1 });
});

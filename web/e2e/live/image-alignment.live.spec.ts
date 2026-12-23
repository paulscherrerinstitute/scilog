import { join } from 'node:path';
import type { Locator } from '@playwright/test';
import { test, expect, openTimeline, reloadTimelineForEdit } from './fixtures';
import { richTextEditor, entryCard, entryAction } from './rich-text-editor';

async function expectAlignment(
  scope: Locator,
  alignment: 'left' | 'center' | 'right',
  selector = 'figure.image img',
) {
  await expect
    .poll(() =>
      scope.locator(selector).evaluate((image) => {
        const container = image.closest('figure')!.parentElement!;
        const bounds = container.getBoundingClientRect();
        const style = getComputedStyle(container);
        const rect = image.getBoundingClientRect();
        const left = rect.left - bounds.left - container.clientLeft - parseFloat(style.paddingLeft);
        const free =
          container.clientWidth -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight) -
          rect.width;
        return free > 10 ? left / free : -1;
      }),
    )
    .toBeCloseTo({ left: 0, center: 0.5, right: 1 }[alignment], 2);
}

test('block image alignment follows the toolbar in drafts and saved entries', async ({
  page,
  book,
}) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  const editor = richTextEditor(timeline);
  await editor.replaceText('Image alignment');
  await editor.appendImage(join(__dirname, '../assets/attachment-edit.png'));
  await editor.resizeImage(0.5);
  await expectAlignment(editor.editable, 'center');
  for (const [label, alignment] of [
    ['Left aligned image', 'left'],
    ['Right aligned image', 'right'],
  ] as const) {
    await editor.editable.locator('img').click();
    await page.getByRole('button', { name: label, exact: true }).click();
    await expectAlignment(editor.editable, alignment);
  }
  for (const direction of ['left', 'center', 'right'] as const) {
    await timeline.getByRole('button', { name: 'Image alignment', exact: true }).click();
    await expect(timeline.getByRole('button', { name: 'Justify' })).toBeHidden();
    await timeline.getByRole('button', { name: 'Align ' + direction, exact: true }).click();
    await expectAlignment(editor.editable, direction);
  }
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && response.url().endsWith('/basesnippets'),
  );
  await timeline
    .locator('button')
    .filter({ has: page.locator('mat-icon', { hasText: /^send$/ }) })
    .click();
  const { id } = await (await saved).json();
  const card = entryCard(page, id);
  await expectAlignment(card, 'right');
  await reloadTimelineForEdit(page);
  await entryAction(card, 'Edit');
  const dialog = page.getByRole('dialog');
  const edit = richTextEditor(dialog);
  await expectAlignment(edit.editable, 'right');
  await edit.editable.locator('img').click();
  await page
    .locator('.ck-balloon-panel_visible button')
    .filter({ hasText: 'Centered image' })
    .click();
  await expectAlignment(edit.editable, 'center');
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expectAlignment(card, 'center');
});

test('text alignment applies to paragraphs and survives posting', async ({ page, book }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  const editor = richTextEditor(timeline);
  const text = 'Aligned paragraph';
  await editor.replaceText(text);
  for (const [name, alignment] of [
    ['Align right', 'right'],
    ['Justify', 'justify'],
    ['Align left', 'left'],
    ['Align center', 'center'],
  ]) {
    await timeline.getByRole('button', { name: 'Text alignment', exact: true }).click();
    await timeline.getByRole('button', { name, exact: true }).click();
    await expect(editor.editable.locator('p')).toHaveCSS(
      'text-align',
      alignment === 'left' ? /^(left|start)$/ : alignment,
    );
  }
  await timeline
    .locator('button')
    .filter({ has: page.locator('mat-icon', { hasText: /^send$/ }) })
    .click();
  await expect(timeline.locator('app-snippet-content p').filter({ hasText: text })).toHaveCSS(
    'text-align',
    'center',
  );
});

test('alignment targets cell text or the selected table and survives reopening', async ({
  page,
  book,
}) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await openTimeline(page, book);
  const timeline = page.locator('app-logbook-item');
  const editor = richTextEditor(timeline);
  const button = (name: string) => timeline.getByRole('button', { name, exact: true });
  await editor.replaceText('Table positioning');
  await editor.editable.press('Enter');
  await button('Insert table').click();
  await page.locator('.ck-insert-table-dropdown-grid-box').first().click();
  await page.keyboard.insertText('Cell');
  await button('Text alignment').click();
  await button('Align right').click();
  await expect(editor.editable.locator('td p')).toHaveCSS('text-align', 'right');
  const table = 'figure.table > table';
  await expectAlignment(editor.editable, 'left', table);
  await editor.editable.locator(':scope > p').first().click();
  await editor.editable.locator('figure.table').hover();
  await editor.editable.locator('figure.table .ck-widget__selection-handle').click();
  for (const direction of ['center', 'left', 'right'] as const) {
    await button('Table alignment').click();
    await expect(button('Justify')).toBeHidden();
    await button('Align ' + direction).click();
    await expectAlignment(editor.editable, direction, table);
  }
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && response.url().endsWith('/basesnippets'),
  );
  await timeline
    .locator('button')
    .filter({ has: page.locator('mat-icon', { hasText: /^send$/ }) })
    .click();
  const { id } = await (await saved).json();
  const card = entryCard(page, id);
  await expectAlignment(card, 'right', table);
  await reloadTimelineForEdit(page);
  await entryAction(card, 'Edit');
  const edit = richTextEditor(page.getByRole('dialog'));
  await expectAlignment(edit.editable, 'right', table);
  await expect(edit.editable.locator('td p')).toHaveCSS('text-align', 'right');
});

import { test, expect, openTimeline, submitEntry, signInAsAdmin } from './fixtures';
import { richTextEditor, entryCard } from './rich-text-editor';

test('comments and quoted replies arrive in another open logbook', async ({ page, book }) => {
  await openTimeline(page, book);
  const observerContext = await book.newContext();
  await signInAsAdmin(observerContext, book.token);
  const observer = await observerContext.newPage();
  await openTimeline(observer, book);
  const source = 'Detector alignment source';
  const entry = await submitEntry(page, source);
  await expect(observer.getByText(source, { exact: true })).toBeVisible();
  const card = entryCard(page, entry.id);

  for (const action of [
    { menu: 'Add comment', send: 'Add comment', text: 'Live alignment comment' },
    { menu: 'Reply', send: 'Send reply', text: 'Live quoted alignment reply' },
  ]) {
    await card.getByRole('button', { name: 'Entry actions' }).first().click();
    await page.getByRole('menuitem', { name: action.menu, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: action.menu });
    await richTextEditor(dialog).replaceText(action.text);
    await dialog.getByRole('button', { name: action.send, exact: true }).click();
    await expect(observer.getByText(action.text, { exact: true })).toBeVisible();
  }
  await expect(observer.getByText(source, { exact: true })).toHaveCount(2);
});

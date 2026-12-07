import { test, expect, openTimeline, submitEntry, signInAsAdmin } from './fixtures';

test('comments and quoted replies arrive in another open logbook', async ({ page, book }) => {
  await openTimeline(page, book);
  const observerContext = await book.newContext();
  await signInAsAdmin(observerContext, book.token);
  const observer = await observerContext.newPage();
  await openTimeline(observer, book);
  const source = 'Detector alignment source';
  await submitEntry(page, source);
  await expect(observer.getByText(source, { exact: true })).toBeVisible();
  const card = page.locator('app-logbook-item app-snippet').filter({
    has: page.getByText(source, { exact: true }),
  });

  for (const action of [
    { menu: 'Add comment', send: 'Add comment', text: 'Live alignment comment' },
    { menu: 'Reply', send: 'Send reply', text: 'Live quoted alignment reply' },
  ]) {
    await card.getByRole('button', { name: 'Entry actions' }).first().click();
    await page.getByRole('menuitem', { name: action.menu, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: action.menu });
    await dialog.locator('.ck-editor__editable').fill(action.text);
    await dialog.getByRole('button', { name: action.send, exact: true }).click();
    await expect(observer.getByText(action.text, { exact: true })).toBeVisible();
  }
  await expect(observer.getByText(source, { exact: true })).toHaveCount(2);
});

import { test, expect, openTimeline, submitEntry, signInAsAdmin } from './fixtures';

test('comments and quoted replies arrive in another open logbook', async ({ page, book }) => {
  await openTimeline(page, book);
  const observerContext = await book.newContext();
  await signInAsAdmin(observerContext, book.token);
  const observer = await observerContext.newPage();
  await openTimeline(observer, book);
  const source = 'Detector alignment source';
  const entry = await submitEntry(page, source);
  await expect(observer.getByText(source, { exact: true })).toBeVisible();
  const card = page.locator('app-logbook-item app-snippet').filter({
    has: page.getByText(source, { exact: true }),
  });

  for (const action of [
    { menu: 'Add comment', text: 'Live alignment comment' },
    { menu: 'Reply', text: 'Live quoted alignment reply' },
  ]) {
    await card.getByRole('button', { name: 'Entry actions' }).first().click();
    await page.getByRole('menuitem', { name: action.menu, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: action.menu });
    await dialog.locator('.ck-editor__editable').fill(action.text);
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(observer.getByText(action.text, { exact: true })).toBeVisible();
  }
  await expect(observer.getByText(source, { exact: true })).toHaveCount(2);
  const children = await book.api.get('basesnippets', {
    params: { filter: JSON.stringify({ where: { parentId: entry.id, snippetType: 'paragraph' } }) },
  });
  await expect(children).toBeOK();
  const comment = (await children.json()).find((child: { textcontent?: string }) =>
    child.textcontent?.includes('Live alignment comment'),
  );
  expect(comment, 'The comment is persisted under its source entry').toBeTruthy();
  await expect(
    await book.api.patch(`basesnippets/${comment.id}`, {
      data: { textcontent: '<p>Updated alignment comment</p>' },
    }),
  ).toBeOK();
  await expect(observer.getByText('Updated alignment comment', { exact: true })).toBeVisible();
  await expect(observer.getByText('Live alignment comment', { exact: true })).toHaveCount(0);
  const authorComment = page.locator('app-snippet app-snippet').filter({
    has: page.getByText('Updated alignment comment', { exact: true }),
  });
  const observerComment = observer.locator('app-snippet app-snippet').filter({
    has: observer.getByText('Updated alignment comment', { exact: true }),
  });
  await authorComment.getByRole('button', { name: 'Entry actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await expect(observerComment.locator('.editing')).toContainText('is editing');
  await observerComment.getByRole('button', { name: 'Entry actions' }).click();
  await expect(observer.getByRole('menuitem', { name: 'Edit', exact: true })).toBeDisabled();
  await observer.keyboard.press('Escape');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(observerComment.locator('.editing')).toHaveCount(0);
});

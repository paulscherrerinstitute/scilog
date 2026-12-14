import { test, expect, openTimeline, reloadTimelineForEdit } from './fixtures';

test('tag conditions agree across preview, saved feeds and live inserts', async ({
  page,
  book,
}) => {
  const insert = async (title: string, tags: string[]) => {
    const response = await book.api.post('basesnippets', {
      data: {
        snippetType: 'paragraph',
        parentId: book.id,
        ownerGroup: 'admin',
        linkType: 'paragraph',
        textcontent: '<p>' + title + '</p>',
        tags,
      },
    });
    await expect(response).toBeOK();
    return (await response.json()).id;
  };
  await insert('Detector only', ['detector']);
  await insert('Both devices', ['motor', 'detector']);
  await insert('Test motor', ['motor', 'test']);
  await openTimeline(page, book);
  await page.getByRole('button', { name: 'Widget preferences', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'Entries shown' }).click();
  const add = async (name: string) => {
    const input = dialog.getByPlaceholder('Add a tag').last();
    await input.fill(name);
    await input.press('Enter');
  };
  const mode = async (name: string) => {
    await dialog.locator('app-tag-filter-editor mat-select').last().click();
    await page.getByRole('option', { name, exact: true }).click();
  };
  await add('motor');
  await add('detector');
  await expect(dialog).toContainText('3 matching entries');
  await mode('All of');
  await expect(dialog).toContainText('1 matching entry');
  await mode('Exactly one of');
  await expect(dialog).toContainText('2 matching entries');
  await dialog.getByRole('button', { name: 'Add condition' }).click();
  await expect(dialog.locator('app-tag-filter-editor mat-select')).toHaveCount(2);
  await mode('None of');
  await add('test');
  await expect(dialog).toContainText('1 matching entry');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Both devices', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Detector only', { exact: true })).toBeVisible();
  await reloadTimelineForEdit(page);
  await expect(page.getByText('Detector only', { exact: true })).toBeVisible();
  await expect(page.getByText('Test motor', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Both devices', { exact: true })).toHaveCount(0);
  await insert('Live pair', ['detector', 'motor']);
  const id = await insert('Live motor', ['motor']);
  await expect(page.getByText('Live motor', { exact: true })).toBeVisible();
  await expect(page.getByText('Live pair', { exact: true })).toHaveCount(0);

  const retag = async (tags: string[]) => {
    await expect(await book.api.patch('basesnippets/' + id, { data: { tags } })).toBeOK();
  };
  await retag(['motor', 'detector']);
  await expect(page.getByText('Live motor', { exact: true })).toHaveCount(0);
  await retag(['detector']);
  await expect(page.getByText('Live motor', { exact: true })).toBeVisible();
});

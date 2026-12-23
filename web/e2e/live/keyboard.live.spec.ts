import { test, expect, openTimeline, type LiveBook } from './fixtures';

async function addEntry(book: LiveBook, textcontent: string, tags: string[]) {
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
}

test('the arrow keys go through the logbooks, and Enter opens one', async ({ page, book }) => {
  const { name, location, ownerGroup } = await (await book.api.get(`logbooks/${book.id}`)).json();
  const created = await book.api.post('logbooks', {
    data: { name: `${name}, another`, location, ownerGroup, accessGroups: [] },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const another = await created.json();
  try {
    await page.goto('/overview');
    const grid = page.getByRole('grid', { name: 'Logbooks' });
    const second = grid.getByRole('gridcell').nth(1);
    const address = await second.getByRole('link').getAttribute('href');
    await grid.focus();
    await page.keyboard.press('ArrowRight');
    await expect(grid).toHaveAttribute(
      'aria-activedescendant',
      (await second.getAttribute('id')) as string,
    );

    // Tab goes on to the menu of that logbook, and an arrow key back to the logbooks.
    await page.keyboard.press('Tab');
    await expect(second.getByRole('button', { name: 'Logbook actions' })).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`${address}$`));
  } finally {
    await book.api.delete(`logbooks/${another.id}`);
  }
});

test('the menu of an entry works with the keyboard', async ({ page, book }) => {
  await addEntry(book, '<p>An entry with a menu</p>', []);
  await openTimeline(page, book);
  const more = page
    .locator('app-snippet')
    .filter({ hasText: 'An entry with a menu' })
    .getByRole('button', { name: 'Entry actions' });
  await more.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();

  // A letter goes to the item that starts with it.
  await page.keyboard.press('Enter');
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('e');
  await expect(menu.getByRole('menuitem', { name: 'Edit', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('a search suggests tags, and its results are reached with the keyboard', async ({
  page,
  book,
}) => {
  await addEntry(book, '<p>Beam lost at four</p>', ['beamloss']);
  await addEntry(book, '<p>All quiet</p>', ['quiet']);
  await openTimeline(page, book);
  await page.keyboard.press('Control+Shift+F');
  const search = page.locator('app-search-window');
  const field = search.getByRole('combobox');
  await expect(field).toBeFocused();
  await expect(search.getByRole('button', { name: '#beamloss', exact: true })).toBeVisible();
  await field.pressSequentially('#beaml');
  await expect(search.getByRole('option', { name: '#beamloss' })).toBeVisible();

  // Enter takes the suggestion; the next one searches.
  await page.keyboard.press('Enter');
  await expect(field).toHaveValue('#beamloss ');
  await expect(page.locator('app-search')).toHaveCount(0);
  await page.keyboard.press('Enter');
  const result = page.locator('app-search').getByRole('option');
  await expect(result).toHaveCount(1);
  await expect(result).toContainText('Beam lost at four');

  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('listbox', { name: 'Matching entries' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(search).toHaveCount(0);
  await expect(page.locator('app-logbook-item').getByText('Beam lost at four')).toBeVisible();
});

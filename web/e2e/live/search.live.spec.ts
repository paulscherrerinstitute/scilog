import { test, expect, openTimeline } from './fixtures';

test('virtual timeline search navigates through real indexed API results', async ({
  page,
  book,
}) => {
  for (let index = 1; index <= 70; index++) {
    const response = await book.api.post('basesnippets', {
      data: {
        snippetType: 'paragraph',
        parentId: book.id,
        textcontent: `<h2>Live measurement ${index}</h2><p>Intensity ${index} ${index === 1 ? 'uniqueFirstMeasurement' : ''}</p>`,
        ownerGroup: 'admin',
        tags: ['measurement'],
      },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
  }
  // Descending order starts at index zero, avoiding the asynchronous jump to
  // the end of an ascending timeline while establishing the search precondition.
  const views = await book.api.get('views', {
    params: { filter: JSON.stringify({ where: { parentId: book.id } }) },
  });
  expect(views.ok(), await views.text()).toBeTruthy();
  const [view] = await views.json();
  view.configuration.widgetConfig[0].config.view.order = ['defaultOrder DESC'];
  await expect(
    await book.api.patch(`views/${view.id}`, { data: { configuration: view.configuration } }),
  ).toBeOK();

  await openTimeline(page, book);
  await expect(
    page.locator('app-logbook-item').getByRole('heading', {
      name: 'Live measurement 70',
      exact: true,
    }),
  ).toBeInViewport();
  const target = page.locator('app-logbook-item').getByRole('heading', {
    name: 'Live measurement 1',
    exact: true,
  });
  await expect(target).not.toBeInViewport();
  await page.keyboard.press('Control+Shift+f');
  await expect(page.getByPlaceholder('Search', { exact: true })).toBeVisible();
  await page.getByPlaceholder('Search', { exact: true }).fill('uniqueFirstMeasurement');
  await page
    .locator('app-search-window button')
    .filter({ has: page.locator('mat-icon', { hasText: /^search$/ }) })
    .click();
  const result = page
    .locator('app-search app-snippet')
    .filter({ has: page.getByRole('heading', { name: 'Live measurement 1', exact: true }) });
  await expect(result).toBeVisible();
  await expect(page.locator('app-search mat-spinner')).toHaveCount(0);
  await result.click();
  await expect(page.locator('app-search')).toHaveCount(0);
  await expect(target).toBeInViewport();
});

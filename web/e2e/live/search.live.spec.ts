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
  view.configuration.widgetConfig[0].config.view.showSnippetHeader = true;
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
  await page.locator('button.searchButton').click();
  const dialog = page.getByRole('dialog', { name: 'Search this logbook' });
  const query = dialog.getByPlaceholder('Search', { exact: true });
  const submit = dialog.getByRole('button', { name: 'Search', exact: true });
  const empty = page.locator('app-search').getByText('No entries match');
  await query.fill('missingMeasurement');
  await submit.click();
  await expect(empty).toBeVisible();

  await query.fill('uniqueFirstMeasurement');
  await submit.click();
  const result = page
    .locator('app-search app-snippet')
    .filter({ has: page.getByRole('heading', { name: 'Live measurement 1', exact: true }) });
  await expect(result).toBeVisible();
  await expect(empty).toHaveCount(0);
  await result.click();
  await expect(page.locator('app-search')).toHaveCount(0);
  await expect(target).toBeInViewport();

  // A new head shifts every server offset, even outside the visible buffer.
  const row = page
    .locator('app-logbook-item [data-sid]')
    .filter({ has: page.getByRole('heading', { name: 'Live measurement 1', exact: true }) });
  await expect(row).toHaveAttribute('data-sid', '69');
  await expect(row.locator('.entry__no')).toHaveText('#1');
  const insert = await book.api.post('basesnippets', {
    data: {
      snippetType: 'paragraph',
      parentId: book.id,
      ownerGroup: 'admin',
      textcontent: '<p>New measurement</p>',
      linkType: 'paragraph',
    },
  });
  expect(insert.ok(), await insert.text()).toBeTruthy();
  await expect(row).toHaveAttribute('data-sid', '70');
  await expect(row.locator('.entry__no')).toHaveText('#1');
  await expect(target).toBeInViewport();

  const newest = page.locator('app-logbook-item').getByText('New measurement', { exact: true });
  const jump = page.getByRole('button', { name: 'Jump to the newest entry' });
  await expect(newest).not.toBeInViewport();
  await jump.click();
  await expect(newest).toBeInViewport();
  await expect(jump).toBeHidden();

  // Scrolling a few entries down keeps the newest row buffered but out of view.
  const reading = page.locator('app-logbook-item').getByRole('heading', {
    name: 'Live measurement 64',
    exact: true,
  });
  await newest.click();
  await reading.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await expect(jump).toBeVisible();
  await expect(newest).toBeAttached();
  await expect(newest).not.toBeInViewport();
  const offset = () => reading.evaluate((element) => element.getBoundingClientRect().top);
  const before = await offset();
  await expect(
    await book.api.post('basesnippets', {
      data: {
        snippetType: 'paragraph',
        parentId: book.id,
        ownerGroup: 'admin',
        textcontent: '<p>Another measurement</p>',
        linkType: 'paragraph',
      },
    }),
  ).toBeOK();
  const added = page
    .locator('app-logbook-item [data-sid]')
    .filter({ hasText: 'Another measurement' });
  await expect(added.locator('.entry__no')).toHaveText('#72');
  await expect.poll(async () => Math.abs((await offset()) - before)).toBeLessThan(3);
  await expect(jump).toBeVisible();
});

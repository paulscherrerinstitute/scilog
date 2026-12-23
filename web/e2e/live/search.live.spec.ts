import { apiURL, test, expect, openTimeline } from './fixtures';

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

test('search reveals a hidden tab and returns from Tasks on a phone', async ({ page, book }) => {
  const text = 'uniqueSearchResult';
  await expect(
    await book.api.post('basesnippets', {
      data: {
        snippetType: 'paragraph',
        parentId: book.id,
        ownerGroup: 'admin',
        textcontent: '<p>' + text + '</p>',
      },
    }),
  ).toBeOK();
  await page.goto('/logbooks/' + book.id + '/dashboard');
  await page.getByRole('button', { name: 'Add widget' }).click();
  await page.getByRole('menuitem', { name: 'Logbook' }).click();
  const first = page.getByRole('tab', { name: 'Logbook view' });
  const second = page.getByRole('tab', { name: 'Logbook 2' });
  await second.hover();
  await second.locator('.dash__grip').dragTo(first);
  await expect(page.locator('.dv-groupview:not(.dv-groupview-edge)')).toHaveCount(1);
  await second.click();
  await expect(first).toHaveAttribute('aria-selected', 'false');
  async function search() {
    await page.locator('button.searchButton').click();
    const dialog = page.getByRole('dialog', { name: 'Search this logbook' });
    await dialog.getByPlaceholder('Search', { exact: true }).fill(text);
    await page.keyboard.press('Enter');
    await page.locator('app-search app-snippet').getByText(text, { exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }
  await search();
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await page.setViewportSize({ width: 392, height: 811 });
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: /^Tasks/ }).click();
  await expect(page.locator('app-tasks')).toBeVisible();
  await search();
  await expect(page.locator('app-tasks')).toBeHidden();
  await expect(page.locator('app-logbook-item:visible').getByText(text)).toBeVisible();
});

for (const scenario of ['after the last logbook widget is removed', 'when loading views fails']) {
  test('search stays readable ' + scenario, async ({ page, book }) => {
    const text = 'retainedSearchResult';
    await expect(
      await book.api.post('basesnippets', {
        data: {
          snippetType: 'paragraph',
          parentId: book.id,
          ownerGroup: 'admin',
          textcontent: '<p>' + text + '</p>',
        },
      }),
    ).toBeOK();
    const failed = scenario === 'when loading views fails';
    if (failed) await page.route(apiURL + 'views?*', (route) => route.fulfill({ status: 503 }));
    const failure = failed
      ? page.waitForResponse((r) => r.status() === 503 && r.url().startsWith(apiURL + 'views'))
      : null;
    await page.goto('/logbooks/' + book.id + '/dashboard');
    if (failure) await failure;
    else {
      await page.getByRole('button', { name: 'Remove widget' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Remove widget' }).click();
    }
    await expect(page.locator('app-logbook-item')).toHaveCount(0);
    await page.locator('button.searchButton').click();
    const dialog = page.getByRole('dialog', { name: 'Search this logbook' });
    await dialog.getByPlaceholder('Search', { exact: true }).fill(text);
    await page.keyboard.press('Enter');
    await expect(dialog.getByText(/Read-only results/)).toBeVisible();
    const result = dialog.getByText(text, { exact: true });
    await result.click();
    await expect(result).toBeVisible();
    await expect(dialog).toBeVisible();
  });
}

test('phone search reaches an old entry in a newly opened feed after its initial count', async ({
  page,
  book,
}) => {
  const { configuration } = await (await book.api.get('views/' + book.viewId)).json();
  const first = configuration.widgetConfig[0];
  configuration.widgetConfig.push({ ...structuredClone(first), id: 'second' });
  first.config.general.title = 'Shift notes';
  first.config.filter.tagConditions = [{ mode: 'any', tags: ['shift'] }];
  await expect(await book.api.patch('views/' + book.viewId, { data: { configuration } })).toBeOK();
  for (let i = 0; i < 150; ++i) {
    await expect(
      await book.api.post('basesnippets', {
        data: {
          snippetType: 'paragraph',
          parentId: book.id,
          ownerGroup: 'admin',
          textcontent: i !== 65 ? '<p>Measurement ' + i + '</p>' : '<p>FirstDetectorReading</p>',
        },
      }),
    ).toBeOK();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/logbooks/' + book.id + '/dashboard');
  await expect(page.getByText('No entries yet')).toBeVisible();
  await expect(page.locator('app-logbook-item')).toHaveCount(1);
  await page.locator('button.searchButton').click();
  await page.getByPlaceholder('Search', { exact: true }).fill('FirstDetectorReading');
  await page.keyboard.press('Enter');
  const result = page.locator('app-search app-snippet').filter({ hasText: 'FirstDetectorReading' });
  await expect(result).toBeVisible();
  // Force the index to arrive before the new feed can position itself at the newest row.
  const indexed = page.waitForResponse((r) => r.url().startsWith(apiURL + 'basesnippets/index='));
  await page.route(
    apiURL + 'basesnippets/count*',
    async (route) => {
      await indexed;
      await route.continue();
    },
    { times: 1 },
  );
  await result.click();
  expect((await indexed).ok()).toBeTruthy();
  const feed = page.locator('app-logbook-item:visible');
  await expect(feed.getByText('FirstDetectorReading')).toBeInViewport();
});

test('a renamed widget keeps its tag filters when searching for another tag', async ({
  page,
  book,
}) => {
  const { configuration } = await (await book.api.get('views/' + book.viewId)).json();
  const { general, filter } = configuration.widgetConfig[0].config;
  general.title = 'Shift notes';
  filter.tagConditions = [
    { mode: 'any', tags: ['shift'] },
    { mode: 'none', tags: ['archived'] },
  ];
  await expect(await book.api.patch('views/' + book.viewId, { data: { configuration } })).toBeOK();
  for (const tags of [
    ['analysis'],
    ['shift'],
    ['shift', 'analysis'],
    ['shift', 'analysis', 'archived'],
  ]) {
    await expect(
      await book.api.post('basesnippets', {
        data: {
          snippetType: 'paragraph',
          parentId: book.id,
          ownerGroup: 'admin',
          tags,
          textcontent: '<p>Reading ' + tags.join(' ') + '</p>',
        },
      }),
    ).toBeOK();
  }
  await page.goto('/logbooks/' + book.id + '/dashboard');
  await page.locator('button.searchButton').click();
  await page.getByPlaceholder('Search', { exact: true }).fill('#analysis');
  await page.keyboard.press('Enter');
  const results = page.locator('app-search app-snippet');
  await expect(results.getByText('Reading shift analysis', { exact: true })).toBeVisible();
  await expect(results).toHaveCount(1);
  await results.click();
  await expect(
    page.locator('app-logbook-item').getByText('Reading shift analysis', { exact: true }),
  ).toBeInViewport();
});

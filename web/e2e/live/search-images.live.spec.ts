import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

async function selectMeasurement(page: Page, index: number) {
  await page.locator('button.searchButton').click();
  await page.getByPlaceholder('Search', { exact: true }).fill(`largeImageMeasurement${index}`);
  await page
    .locator('app-search-window button')
    .filter({ has: page.locator('mat-icon', { hasText: /^search$/ }) })
    .click();
  const heading = { name: `Large measurement ${index}`, exact: true };
  await page.locator('app-search').getByRole('heading', heading).click();
  await expect(page.locator('app-search')).toHaveCount(0);
  return page.locator('app-logbook-item').getByRole('heading', heading);
}

for (const view of ['dashboard', 'dashboard-item?id=0']) {
  test(`search stays anchored in ${view} as large detector images load`, async ({ page, book }) => {
    test.setTimeout(120_000);
    const tallEntries = new Set([118, 119, 120, 121, 247, 248]);
    for (let index = 1; index <= 320; index++) {
      const tallContent = tallEntries.has(index)
        ? `<figure class="image"><img src="/search-regression-detector-${index}.svg" alt="Detector image ${index}"></figure>` +
          '<p>Alignment measurements from this detector scan.</p>'.repeat(45)
        : '';
      const response = await book.api.post('basesnippets', {
        data: {
          snippetType: 'paragraph',
          parentId: book.id,
          ownerGroup: 'admin',
          textcontent: `<h2>Large measurement ${index}</h2><p>largeImageMeasurement${index}</p>${tallContent}`,
        },
      });
      expect(response.ok(), await response.text()).toBeTruthy();
    }
    let releaseImages!: () => void;
    const ready = new Promise<void>((resolve) => (releaseImages = resolve));
    // Keep the API real; control only image timing to exercise late size changes.
    await page.route('**/search-regression-detector-*.svg', async (route) => {
      if (new URL(route.request().url()).pathname.endsWith('-119.svg')) await ready;
      await route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="2400"><rect width="1800" height="2400" fill="#345471"/></svg>',
      });
    });
    try {
      await page.setViewportSize({ width: 1600, height: 1100 });
      await page.goto(`/logbooks/${book.id}/${view}`);
      await expect(page.locator('app-logbook-item .ck-editor__editable')).toBeVisible();
      const timeline = page.locator('app-logbook-item .logbook-content');
      const enclosingScroll = () =>
        timeline.evaluate((element) => {
          const offsets: number[] = [];
          for (let parent = element.parentElement; parent; parent = parent.parentElement) {
            offsets.push(parent.scrollTop, parent.scrollLeft);
          }
          return offsets;
        });
      const initialLayout = await enclosingScroll();
      const first = await selectMeasurement(page, 120);
      await expect(first).toBeInViewport({ ratio: 0.99 });
      // Visibility can precede completion of the initial anchor alignment.
      await expect
        .poll(() =>
          first.evaluate((element) => {
            const item = element.closest('app-snippet')!.parentElement!;
            const viewport = element.closest('.logbook-content')!;
            return Math.abs(
              item.getBoundingClientRect().top -
                viewport.getBoundingClientRect().top -
                viewport.clientTop,
            );
          }),
        )
        .toBeLessThan(2);
      const originalTop = await first.evaluate((element) => element.getBoundingClientRect().top);
      releaseImages();
      await expect
        .poll(() =>
          timeline
            .getByAltText('Detector image 119', { exact: true })
            .evaluate((element: HTMLImageElement) => element.naturalHeight),
        )
        .toBe(2400);
      await expect(first).toBeInViewport({ ratio: 0.99 });
      await expect
        .poll(async () =>
          Math.abs(
            (await first.evaluate((element) => element.getBoundingClientRect().top)) - originalTop,
          ),
        )
        .toBeLessThan(3);
      expect(await enclosingScroll()).toEqual(initialLayout);
      for (const index of [248, 119]) {
        const target = await selectMeasurement(page, index);
        await expect(target).toBeInViewport({ ratio: 0.99 });
        expect(await enclosingScroll()).toEqual(initialLayout);
      }
      await expect.poll(() => timeline.locator('app-snippet').count()).toBeLessThan(320);
    } finally {
      releaseImages();
      await page.unrouteAll({ behavior: 'wait' });
    }
  });
}

import { test, expect, openTimeline } from './fixtures';
import { Page } from '@playwright/test';

async function jumpToMeasurement(page: Page, index: number) {
  const heading = `Measurement ${index}`;
  await page.locator('button.searchButton').click();
  const search = page.locator('app-search-window');
  await search.getByPlaceholder('Search', { exact: true }).fill(heading);
  await search
    .locator('button')
    .filter({
      has: page.locator('mat-icon', { hasText: /^search$/ }),
    })
    .click();
  const result = page.locator('app-search').getByRole('heading', { name: heading, exact: true });
  await expect(result).toBeVisible();
  await result.click();
  await expect(page.locator('app-search')).toHaveCount(0);
  return page.locator('app-logbook-item').getByRole('heading', { name: heading, exact: true });
}

test('repeated timeline searches keep retained memory bounded', async ({
  page,
  browserName,
  book,
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Heap collection requires Chromium CDP');
  test.setTimeout(120_000);
  const tallEntries = new Set([118, 119, 120, 121, 247, 248]);
  for (let index = 1; index <= 320; index++) {
    const tallContent = tallEntries.has(index)
      ? `<figure class="image"><img src="/memory-detector-${index}.svg" alt="Detector image ${index}"></figure>` +
        '<p>Alignment measurements from this detector scan.</p>'.repeat(45)
      : '';
    const response = await book.api.post('basesnippets', {
      data: {
        snippetType: 'paragraph',
        parentId: book.id,
        ownerGroup: 'admin',
        textcontent: `<h2>Measurement ${index}</h2><p>Recorded intensity ${index}.</p>${tallContent}`,
        tags: ['measurement'],
      },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
  }
  await page.route('**/memory-detector-*.svg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="2400"/>',
    }),
  );
  await openTimeline(page, book);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Runtime.enable');
  const samples: { heapBytes: number; nodes: number }[] = [];
  try {
    // Warm the same entries before measuring growth. Keep console entries intact:
    // clearing them would conceal retention caused by logging component instances.
    for (let cycle = 0; cycle < 6; cycle++) {
      for (const index of [120, 248, 80]) {
        await expect(await jumpToMeasurement(page, index)).toBeInViewport();
      }
      await cdp.send('HeapProfiler.collectGarbage');
      const { usedSize } = await cdp.send('Runtime.getHeapUsage');
      const { nodes } = await cdp.send('Memory.getDOMCounters');
      samples.push({ heapBytes: usedSize, nodes });
    }
    await testInfo.attach('memory-samples', {
      body: JSON.stringify(samples, null, 2),
      contentType: 'application/json',
    });
    const growth = samples[5].heapBytes - samples[1].heapBytes;
    // Allow 16 MiB for runtime/browser variation after two warm-up cycles.
    // Restoring the component log retained over 40 MiB over these four cycles.
    expect(growth, JSON.stringify(samples)).toBeLessThan(16 * 1024 * 1024);
  } finally {
    await cdp.detach();
  }
});

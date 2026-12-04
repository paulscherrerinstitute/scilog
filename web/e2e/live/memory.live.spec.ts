import { test, expect, openTimeline } from './fixtures';
import { Page } from '@playwright/test';

async function jumpToMeasurement(page: Page, index: number, submit: 'click' | 'Enter') {
  const heading = `Measurement ${index}`;
  await page.locator('button.searchButton').click();
  const search = page.locator('app-search-window');
  await search.getByPlaceholder('Search', { exact: true }).fill(heading);
  if (submit === 'Enter') {
    await search.getByPlaceholder('Search', { exact: true }).press('Enter');
  } else {
    await search
      .locator('button')
      .filter({
        has: page.locator('mat-icon', { hasText: /^search$/ }),
      })
      .click();
  }
  const result = page.locator('app-search').getByRole('heading', { name: heading, exact: true });
  await expect(result).toBeVisible();
  await result.click();
  await expect(page.locator('app-search')).toHaveCount(0);
  return page.locator('app-logbook-item').getByRole('heading', { name: heading, exact: true });
}

for (const submit of ['click', 'Enter'] as const) {
  test(`repeated timeline searches via ${submit} keep retained memory bounded`, async ({
    page,
    browserName,
    book,
  }, testInfo) => {
    test.skip(browserName !== 'chromium', 'Heap collection requires Chromium CDP');
    test.setTimeout(120_000);
    const snippetIds: string[] = [];
    try {
      const tallEntries = new Set([118, 119, 120, 121, 247, 248]);
      for (let index = 1; index <= 320; index++) {
        const tallContent = tallEntries.has(index)
          ? `<figure class="image"><img src="/memory-detector-${index}.svg" alt="Detector image ${index}"></figure>` +
            '<p>Alignment measurements from this detector scan.</p>'.repeat(45)
          : '';
        const response = await book.api.post('basesnippets', {
          data: {
            snippetType: 'paragraph',
            versionable: false,
            parentId: book.id,
            ownerGroup: 'admin',
            textcontent: `<h2>Measurement ${index}</h2><p>Recorded intensity ${index}.</p>${tallContent}`,
            tags: ['measurement'],
          },
        });
        expect(response.ok(), await response.text()).toBeTruthy();
        snippetIds.push((await response.json()).id);
      }
      await page.route('**/memory-detector-*.svg', (route) =>
        route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="2400"/>',
        }),
      );
      await openTimeline(page, book);
      const newestEntries = page.locator('app-logbook-item button.float').filter({
        has: page.locator('mat-icon', { hasText: /^keyboard_double_arrow_down$/ }),
      });
      // Native scrolling must refresh the controls without another Angular interaction.
      await page.locator('app-logbook-item .logbook-content').evaluate((element) => {
        element.scrollTop -= 150;
      });
      await expect(newestEntries).toBeVisible();
      await newestEntries.click();
      await expect(newestEntries).toBeHidden();
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Runtime.enable');
      const samples: { heapBytes: number; nodes: number }[] = [];
      try {
        // Warm the same entries before measuring growth. Keep console entries intact:
        // clearing them would conceal retention caused by logging component instances.
        for (let cycle = 0; cycle < 6; cycle++) {
          for (const index of [120, 248, 80]) {
            await expect(await jumpToMeasurement(page, index, submit)).toBeInViewport();
          }
          // Virtual scrolling can briefly leave an outgoing buffer reachable.
          // Sample across frames and GC cycles; a console-retained graph remains
          // reachable throughout, while temporary rendering buffers can clear.
          const observations: { heapBytes: number; nodes: number }[] = [];
          for (let observation = 0; observation < 6; observation++) {
            await page.waitForTimeout(100);
            await cdp.send('HeapProfiler.collectGarbage');
            const { usedSize } = await cdp.send('Runtime.getHeapUsage');
            const { nodes } = await cdp.send('Memory.getDOMCounters');
            observations.push({ heapBytes: usedSize, nodes });
          }
          samples.push(
            observations.reduce((best, sample) => (sample.nodes < best.nodes ? sample : best)),
          );
        }
        await testInfo.attach('memory-samples', {
          body: JSON.stringify(samples, null, 2),
          contentType: 'application/json',
        });
        const growth = samples[5].heapBytes - samples[1].heapBytes;
        // Allow 16 MiB for runtime/browser variation after two warm-up cycles.
        // Restoring the component log retained over 40 MiB over these four cycles.
        expect(growth, JSON.stringify(samples)).toBeLessThan(16 * 1024 * 1024);
        // The same warmed entries should not retain a search window per keypress.
        // Allow 1000 nodes for rendering variation; the event log retained over 3000.
        const nodeGrowth = samples[5].nodes - samples[1].nodes;
        expect(nodeGrowth, JSON.stringify(samples)).toBeLessThan(1000);
      } finally {
        await cdp.detach();
      }
    } finally {
      const failures: string[] = [];
      for (const id of snippetIds) {
        try {
          const response = await book.api.delete(`basesnippets/${id}`);
          if (!response.ok()) failures.push(`${id}: ${response.status()}`);
        } catch (error) {
          failures.push(`${id}: ${String(error)}`);
        }
      }
      expect(failures, 'All disposable measurement snippets were deleted').toEqual([]);
    }
  });
}

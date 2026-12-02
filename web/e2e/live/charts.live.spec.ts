import { test, expect, signInAsAdmin } from './fixtures';

test('plot data renders and remote updates repaint the production chart', async ({
  page,
  book,
}) => {
  const plotResponse = await book.api.post('basesnippets', {
    data: {
      snippetType: 'plot',
      name: 'Live intensity',
      parentId: book.id,
      ownerGroup: 'admin',
      plottable: [
        { x: 1, y: 10 },
        { x: 2, y: 20 },
        { x: 3, y: 15 },
      ],
    },
  });
  expect(plotResponse.ok(), await plotResponse.text()).toBeTruthy();
  const plot = await plotResponse.json();
  const unrelatedResponse = await book.api.post('basesnippets', {
    data: {
      snippetType: 'plot',
      name: 'Unrelated intensity',
      parentId: book.id,
      ownerGroup: 'admin',
      plottable: [{ x: 1, y: 50 }],
    },
  });
  expect(unrelatedResponse.ok(), await unrelatedResponse.text()).toBeTruthy();
  const unrelated = await unrelatedResponse.json();
  const viewsResponse = await book.api.get('views', {
    params: { filter: JSON.stringify({ where: { parentId: book.id } }) },
  });
  expect(viewsResponse.ok(), await viewsResponse.text()).toBeTruthy();
  const [view] = await viewsResponse.json();
  view.configuration.widgetConfig.push({
    cols: 2,
    rows: 3,
    x: 1,
    y: 4,
    config: {
      general: { type: 'graph', title: 'Live intensity plot' },
      filter: { targetId: plot.id },
      view: {},
    },
  });
  expect(
    (
      await book.api.patch(`views/${view.id}`, { data: { configuration: view.configuration } })
    ).ok(),
  ).toBeTruthy();
  const observerContext = await book.newContext();
  await signInAsAdmin(observerContext, book.token);
  const observer = await observerContext.newPage();
  const captureCanvasText = () => {
    const prototype = CanvasRenderingContext2D.prototype;
    const { clearRect, fillText } = prototype;
    prototype.clearRect = function (...args) {
      delete this.canvas.dataset.drawnText;
      return clearRect.apply(this, args);
    };
    prototype.fillText = function (...args) {
      const labels = this.canvas.dataset.drawnText ?? '';
      this.canvas.dataset.drawnText = `${labels}\n${args[0]}`;
      if (args[0] === 'Wrong plot') this.canvas.dataset.drewUnrelatedPlot = 'true';
      return fillText.apply(this, args);
    };
  };
  await Promise.all([page, observer].map((view) => view.addInitScript(captureCanvasText)));
  await Promise.all([page, observer].map((view) => view.goto(`/logbooks/${book.id}/dashboard`)));
  const canvas = page.locator('app-chart canvas');
  const observerCanvas = observer.locator('app-chart canvas');
  await expect(observerCanvas).toHaveAttribute('data-drawn-text', /^Live intensity$/m);
  await expect(canvas).toBeVisible();
  await expect
    .poll(async () => {
      const bounds = await canvas.boundingBox();
      return Boolean(bounds && bounds.width > 0 && bounds.height > 0);
    })
    .toBe(true);
  await expect(canvas).toHaveAttribute('data-drawn-text', /^Live intensity$/m);
  await expect(canvas).toHaveAttribute('data-drawn-text', /^(?:10|15|20)$/m);
  const initialWidth = (await canvas.boundingBox())!.width;
  await page.setViewportSize({ width: 1024, height: 800 });
  await expect.poll(async () => (await canvas.boundingBox())?.width).toBeLessThan(initialWidth);
  await expect(canvas).toHaveAttribute('data-drawn-text', /^Live intensity$/m);
  // A rendered HTTP snapshot can precede WebSocket registration. Retry a unique
  // probe until both clients have received an update before testing live changes.
  let probe = 0;
  await expect(async () => {
    const name = `Subscription probe ${++probe}`;
    const response = await book.api.patch(`basesnippets/${plot.id}`, { data: { name } });
    expect(response.ok(), await response.text()).toBeTruthy();
    await expect(canvas).toHaveAttribute('data-drawn-text', new RegExp(`^${name}$`, 'm'), {
      timeout: 1000,
    });
    await expect(observerCanvas).toHaveAttribute('data-drawn-text', new RegExp(`^${name}$`, 'm'), {
      timeout: 1000,
    });
  }).toPass({ timeout: 15_000 });
  // Both plots share the logbook and match the server's plot subscription.
  // The selected chart must use only the configured plot ID.
  const unrelatedUpdate = await book.api.patch(`basesnippets/${unrelated.id}`, {
    data: { name: 'Wrong plot', plottable: [{ x: 1, y: 1_000_000 }] },
  });
  expect(unrelatedUpdate.ok(), await unrelatedUpdate.text()).toBeTruthy();
  const updated = await book.api.patch(`basesnippets/${plot.id}`, {
    data: {
      name: 'Updated live intensity',
      plottable: [
        { x: 1, y: 10_000 },
        { x: 2, y: 20_000 },
        { x: 3, y: 30_000 },
      ],
    },
  });
  expect(updated.ok(), await updated.text()).toBeTruthy();
  await expect(canvas).toHaveAttribute('data-drawn-text', /^Updated live intensity$/m);
  await expect(canvas).toHaveAttribute('data-drawn-text', /^(?:10|15|20|25|30),?000$/m);
  await expect(observerCanvas).toHaveAttribute('data-drawn-text', /^Updated live intensity$/m);
  await expect(observerCanvas).toHaveAttribute('data-drawn-text', /^(?:10|15|20|25|30),?000$/m);
  await expect(canvas).not.toHaveAttribute('data-drew-unrelated-plot', 'true');
  await expect(observerCanvas).not.toHaveAttribute('data-drew-unrelated-plot', 'true');
});

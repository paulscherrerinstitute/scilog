import { test, expect, apiURL, frontendURL, principal, password, openTimeline } from './fixtures';
import type { Browser, WebSocket } from '@playwright/test';

// The Angular development server also opens a live-reload socket.
const socketURL = new URL(apiURL);
socketURL.protocol = socketURL.protocol === 'https:' ? 'wss:' : 'ws:';

async function sessionContext(browser: Browser, token: string) {
  const context = await browser.newContext({ baseURL: frontendURL });
  await context.addInitScript(
    ({ origin, token }) => {
      if (location.origin !== origin || sessionStorage.getItem('test-session-seeded')) return;
      localStorage.setItem('id_token', token);
      localStorage.setItem('id_session', 'browser-test-session');
      sessionStorage.setItem('test-session-seeded', 'true');
    },
    { origin: frontendURL, token },
  );
  return context;
}

test('one admin session socket isolates restricted entries and survives widget rearrangement', async ({
  page,
  book,
}) => {
  const response = await book.api.get('views', {
    params: { filter: JSON.stringify({ where: { parentId: book.id } }) },
  });
  expect(response.ok()).toBeTruthy();
  const [view] = await response.json();
  const original = view.configuration.widgetConfig[0];
  view.configuration.widgetConfig = ['preparation', 'analysis'].map((tag) => ({
    ...original,
    id: tag,
    config: {
      ...original.config,
      general: { ...original.config.general, title: `${tag} entries` },
      filter: { ...original.config.filter, tagConditions: [{ mode: 'any', tags: [tag] }] },
    },
  }));
  await expect(
    await book.api.patch(`views/${view.id}`, { data: { configuration: view.configuration } }),
  ).toBeOK();

  const sockets: WebSocket[] = [];
  const active = new Map<string, string>();
  const acknowledged = new Set<string>();
  page.on('websocket', (socket) => {
    if (socket.url() !== socketURL.href) return;
    sockets.push(socket);
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message?.type === 'subscribe') {
        const filter = message.config.filter;
        active.set(
          message.subscriptionId,
          filter.tagConditions?.[0]?.tags[0] ??
            (filter.snippetType?.includes('task') ? 'tasks' : 'tags'),
        );
      }
      if (message?.type === 'unsubscribe') {
        active.delete(message.subscriptionId);
        acknowledged.delete(message.subscriptionId);
      }
    });
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'joined' && active.has(message.subscriptionId))
        acknowledged.add(message.subscriptionId);
    });
  });
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await expect(page.locator('app-logbook-item .ck-editor__editable')).toHaveCount(2);
  await expect
    .poll(() => [...acknowledged].map((id) => active.get(id)).sort())
    .toEqual(['analysis', 'preparation', 'tags', 'tasks']);
  expect(sockets.length).toBe(1);

  const insert = async (tag: string, title: string) => {
    const response = await book.api.post('basesnippets', {
      data: {
        parentId: book.id,
        snippetType: 'paragraph',
        linkType: 'paragraph',
        ownerGroup: 'admin',
        readACL: ['websocket-restricted-group'],
        tags: [tag],
        textcontent: `<p>${title}</p>`,
      },
    });
    await expect(response).toBeOK();
    const snippet = await response.json();
    expect(snippet.readACL).toEqual(['websocket-restricted-group']);
    const { roles } = JSON.parse(Buffer.from(book.token.split('.')[1], 'base64url').toString());
    expect(roles).toContain('admin');
    expect(roles).not.toContain('websocket-restricted-group');
  };
  await insert('preparation', 'Only preparation widget receives this');
  await insert('analysis', 'Only analysis widget receives this');
  const timelines = page.locator('app-logbook-item');
  await expect(
    timelines.nth(0).getByText('Only preparation widget receives this', { exact: true }),
  ).toBeVisible();
  await expect(
    timelines.nth(1).getByText('Only analysis widget receives this', { exact: true }),
  ).toBeVisible();
  await expect(
    timelines.nth(0).getByText('Only analysis widget receives this', { exact: true }),
  ).toHaveCount(0);
  await expect(
    timelines.nth(1).getByText('Only preparation widget receives this', { exact: true }),
  ).toHaveCount(0);

  const groups = page.locator('.dv-groupview:not(.dv-groupview-edge)');
  await expect(groups).toHaveCount(2);
  const analysis = page.getByRole('tab', { name: 'analysis entries' });
  await analysis.hover();
  await analysis
    .locator('.dash__grip')
    .dragTo(page.getByRole('tab', { name: 'preparation entries' }));
  await expect(groups).toHaveCount(1);
  await expect(groups.getByRole('tab')).toHaveCount(2);
  await analysis.click();
  await expect(analysis).toHaveAttribute('aria-selected', 'true');
  await expect
    .poll(() => [...acknowledged].map((id) => active.get(id)).sort())
    .toEqual(['analysis', 'preparation', 'tags', 'tasks']);
  expect(sockets[0].isClosed()).toBe(false);
  await expect(timelines).toHaveCount(2);
  await insert('analysis', 'Delivery survives widget rearrangement');
  await expect(
    timelines.nth(1).getByText('Delivery survives widget rearrangement', { exact: true }),
  ).toBeVisible();
  await expect(
    timelines.nth(0).getByText('Delivery survives widget rearrangement', { exact: true }),
  ).toHaveCount(0);
  page.once('dialog', (dialog) => dialog.accept());
  await page
    .getByRole('navigation', { name: 'Logbook sections' })
    .getByRole('link', { name: 'Logbooks', exact: true })
    .click();
  await expect(page).toHaveURL(/\/overview$/);
  await expect.poll(() => active.size).toBe(0);
  expect(sockets[0].isClosed()).toBe(false);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/logbooks/${book.id}/dashboard$`));
  await expect
    .poll(() => [...acknowledged].map((id) => active.get(id)).sort())
    .toEqual(['analysis', 'preparation', 'tags', 'tasks']);
  await insert('analysis', 'Delivery survives route replacement');
  await expect(
    timelines
      .filter({ hasText: 'Only analysis widget receives this' })
      .getByText('Delivery survives route replacement', { exact: true }),
  ).toBeVisible();
  expect(sockets.length).toBe(1);
  expect(sockets[0].isClosed()).toBe(false);
});

test('logout closes the session connection', async ({ browser, book }) => {
  const context = await sessionContext(browser, book.token);
  try {
    await context.addCookies([{ name: 'id_token', value: book.token, url: frontendURL }]);
    const page = await context.newPage();
    const sockets: WebSocket[] = [];
    page.on('websocket', (socket) => {
      if (socket.url() === socketURL.href) sockets.push(socket);
    });
    await openTimeline(page, book);
    expect(sockets.length).toBe(1);
    // Observe transport closure before navigation destroys the old document.
    await page.route(frontendURL + '/login', async (route) => {
      await expect.poll(() => sockets.every((socket) => socket.isClosed())).toBe(true);
      await route.continue();
    });
    await page.getByRole('button', { name: 'Account', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect.poll(() => sockets.every((socket) => socket.isClosed())).toBe(true);
    expect(await page.evaluate(() => localStorage.getItem('id_token'))).toBeNull();
    expect(
      (await context.cookies(frontendURL)).filter((cookie) => cookie.name === 'id_token'),
    ).toEqual([]);
  } finally {
    await context.close();
  }
});

test('a login in another tab rebuilds the mounted session and its live subscriptions', async ({
  browser,
  book,
}) => {
  const context = await sessionContext(browser, book.token);
  const errors: string[] = [];
  context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
  try {
    const page = await context.newPage();
    const sockets: WebSocket[] = [];
    const ready = new Set<WebSocket>();
    page.on('websocket', (socket) => {
      if (socket.url() !== socketURL.href) return;
      sockets.push(socket);
      let timeline: string | undefined;
      socket.on('framesent', ({ payload }) => {
        const message = JSON.parse(String(payload));
        if (
          message.type === 'subscribe' &&
          message.logbookId === book.id &&
          message.config.general?.type === 'logbook'
        ) {
          timeline = message.subscriptionId;
        }
        if (message.type === 'unsubscribe' && message.subscriptionId === timeline) {
          timeline = undefined;
          ready.delete(socket);
        }
      });
      socket.on('framereceived', ({ payload }) => {
        const message = JSON.parse(String(payload));
        if (timeline && message.type === 'joined' && message.subscriptionId === timeline)
          ready.add(socket);
      });
    });
    await openTimeline(page, book);
    const otherTab = await context.newPage();
    await otherTab.goto('/login');
    let replacement = '';
    await expect
      .poll(async () => {
        const response = await book.api.post('users/login', { data: { principal, password } });
        expect(response.ok()).toBeTruthy();
        replacement = (await response.json()).token;
        return replacement;
      })
      .not.toBe(book.token);
    expect(sockets).toHaveLength(1);
    // Keep the old document tracked until its close handshake completes.
    // Chromium can commit the reload before Playwright observes the close event.
    await page.route(
      page.url(),
      async (route) => {
        await expect.poll(() => sockets[0].isClosed()).toBe(true);
        await route.continue();
      },
      { times: 1 },
    );
    await otherTab.evaluate((token) => localStorage.setItem('id_token', token), replacement);
    await expect.poll(() => sockets.length).toBe(2);
    await expect.poll(() => sockets[0].isClosed()).toBe(true);
    await expect(page.locator('app-logbook-item .ck-editor__editable')).toBeVisible();
    const text = 'Live delivery after another tab signs in';
    await expect.poll(() => ready.has(sockets[1])).toBe(true);
    await expect(
      await book.api.post('basesnippets', {
        data: {
          parentId: book.id,
          snippetType: 'paragraph',
          linkType: 'paragraph',
          ownerGroup: 'admin',
          textcontent: `<p>${text}</p>`,
        },
      }),
    ).toBeOK();
    await expect(page.getByText(text, { exact: true })).toBeVisible();
    expect(sockets[1].isClosed()).toBe(false);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

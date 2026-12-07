import { test, expect, apiURL, frontendURL, principal, password, openTimeline } from './fixtures';
import type { Browser, WebSocket } from '@playwright/test';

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

test('logout closes the session connection', async ({ browser, book }) => {
  const context = await sessionContext(browser, book.token);
  try {
    await context.addCookies([{ name: 'id_token', value: book.token, url: frontendURL }]);
    const page = await context.newPage();
    const sockets: WebSocket[] = [];
    page.on('websocket', (socket) => sockets.push(socket));
    await openTimeline(page, book);
    expect(sockets.length).toBe(1);
    // Observe transport closure before navigation destroys the old document.
    await page.route(frontendURL + '/login', async (route) => {
      await expect.poll(() => sockets.every((socket) => socket.isClosed())).toBe(true);
      await route.continue();
    });
    await page.getByRole('button', { name: 'Account', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Logout', exact: true }).click();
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
      sockets.push(socket);
      socket.on('framereceived', ({ payload }) => {
        if (
          JSON.parse(String(payload)).type === 'joined' &&
          JSON.parse(String(payload)).logbookId === book.id
        )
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

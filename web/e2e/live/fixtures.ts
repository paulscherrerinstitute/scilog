import {
  test as base,
  expect,
  type APIRequestContext,
  type BrowserContext,
  type Frame,
  type Locator,
  type Page,
  type Request,
  type WebSocket,
} from '@playwright/test';
import { richTextEditor } from './rich-text-editor';
import { randomUUID } from 'node:crypto';
import liveConfig from '../live-config.json';
import functionalAccounts from '../../../api/functionalAccounts.example.json';

export { expect };

export const frontendURL = process.env.SCILOG_FRONTEND_URL ?? liveConfig.frontendBaseURL;
export const apiURL = process.env.SCILOG_API_URL ?? liveConfig.lbBaseURL;
const socketURL = new URL(apiURL);
socketURL.protocol = socketURL.protocol === 'https:' ? 'wss:' : 'ws:';
const reloadingPages = new WeakSet<Page>();
const resizeObserverMessage = 'ResizeObserver loop completed with undelivered notifications.';
const lastResizeObserverError = new WeakMap<Page, number>();

const { username, email: principal, password } = functionalAccounts[0];
export { principal, password };

export type LiveBook = {
  viewId: string;
  id: string;
  api: APIRequestContext;
  token: string;
  newContext: () => Promise<BrowserContext>;
};

export async function signInAsAdmin(context: BrowserContext, token: string) {
  await context.addInitScript(
    ({ origin, token, sessionId }) => {
      if (window.location.origin !== origin) return;
      localStorage.setItem('id_token', token);
      localStorage.setItem('id_session', sessionId);
    },
    { origin: frontendURL, token, sessionId: randomUUID() },
  );
}

export const test = base.extend<{ book: LiveBook }>({
  book: async ({ playwright, context, browser }, use, testInfo) => {
    const unauthenticated = await playwright.request.newContext({ baseURL: apiURL });
    const login = await unauthenticated.post('users/login', { data: { principal, password } });
    expect(login.ok(), await login.text()).toBeTruthy();
    const { token } = await login.json();
    await unauthenticated.dispose();
    const api = await playwright.request.newContext({
      baseURL: apiURL,
      extraHTTPHeaders: { Authorization: `Bearer ${token}` },
    });
    const errors: string[] = [];
    const contexts: BrowserContext[] = [];
    const resizeNotifications: { page: string; time: number }[] = [];
    const resizeBursts = new WeakMap<Page, { start: number; last: number; reported: boolean }>();
    const observeErrors = (browserContext: BrowserContext) => {
      const observePage = (page: Page) =>
        page.on('pageerror', (error) => {
          // Intentional navigation tears down the old document. Resume the
          // strict error check as soon as the replacement document commits.
          if (reloadingPages.has(page)) return;
          // This notification can mean layout was deferred to the next frame.
          // Keep other errors strict, and reject a sustained notification stream.
          if (error.message === resizeObserverMessage) {
            const now = Date.now();
            lastResizeObserverError.set(page, now);
            resizeNotifications.push({ page: page.url(), time: now });
            let burst = resizeBursts.get(page);
            if (!burst || now - burst.last > 300) {
              burst = { start: now, last: now, reported: false };
              resizeBursts.set(page, burst);
            }
            burst.last = now;
            if (now - burst.start >= 1000 && !burst.reported) {
              errors.push('ResizeObserver notifications continued for at least one second');
              burst.reported = true;
            }
            return;
          }
          errors.push(error.message);
        });
      browserContext.pages().forEach(observePage);
      browserContext.on('page', observePage);
    };
    const newContext = async () => {
      const browserContext = await browser.newContext({ baseURL: frontendURL });
      contexts.push(browserContext);
      observeErrors(browserContext);
      return browserContext;
    };
    let id: string | undefined;
    try {
      const locations = await api.get('locations', {
        params: { filter: JSON.stringify({ where: { name: 'test' } }) },
      });
      expect(locations.ok(), await locations.text()).toBeTruthy();
      const seededLocations = await locations.json();
      expect(seededLocations, 'The Compose seed provides exactly one test location').toHaveLength(
        1,
      );
      const location = seededLocations[0].id;
      const name = `Browser regression ${testInfo.testId} ${Date.now()}`;
      const created = await api.post('logbooks', {
        data: {
          name,
          location,
          ownerGroup: 'admin',
          accessGroups: [],
          description: 'Isolated real-backend browser test',
        },
      });
      expect(created.ok(), await created.text()).toBeTruthy();
      ({ id } = await created.json());
      const widgets = [
        {
          id: 'logbook',
          config: {
            general: { type: 'logbook', title: 'Logbook view' },
            filter: { targetId: id, additionalLogbooks: [], tagConditions: [] },
            view: { order: ['defaultOrder ASC'], hideMetadata: false, showSnippetHeader: false },
          },
        },
        {
          id: 'tasks',
          config: {
            general: { type: 'tasks', title: 'Tasks' },
            filter: { targetId: id },
            view: {},
          },
        },
      ];
      const view = await api.post('views', {
        data: {
          name: `${username}_personal`,
          ownerGroup: username,
          parentId: id,
          configuration: { isTemplate: false, widgetConfig: widgets },
        },
      });
      expect(view.ok(), await view.text()).toBeTruthy();
      await signInAsAdmin(context, token);
      observeErrors(context);
      await use({ id, viewId: (await view.json()).id, api, token, newContext });
      expect(errors, 'No uncaught browser errors').toEqual([]);
    } finally {
      if (resizeNotifications.length) {
        await testInfo.attach('resize-observer-notifications', {
          body: JSON.stringify(resizeNotifications),
          contentType: 'application/json',
        });
      }
      try {
        await Promise.all(contexts.map((browserContext) => browserContext.close()));
        if (id) await expect(await api.delete(`logbooks/${id}`)).toBeOK();
      } finally {
        await api.dispose();
      }
    }
  },
});

// Require a continuous quiet interval, rather than a fixed number of frames.
// The deadline also catches geometry oscillation without observer errors.
export async function waitForEditorLayout(page: Page, editor: Locator, toolbar: Locator) {
  let previous = '';
  let stableSince = Date.now();
  await expect
    .poll(
      async () => {
        const geometry = JSON.stringify(
          await Promise.all(
            [editor, toolbar].map((locator) =>
              locator.evaluate((element) => {
                const { x, y, width, height } = element.getBoundingClientRect();
                return { x, y, width, height };
              }),
            ),
          ),
        );
        const now = Date.now();
        if (geometry !== previous) {
          previous = geometry;
          stableSince = now;
        }
        return now - Math.max(stableSince, lastResizeObserverError.get(page) ?? 0) >= 300;
      },
      {
        message: 'Editor layout and ResizeObserver notifications settle',
        timeout: 5000,
        intervals: [50],
      },
    )
    .toBe(true);
}

// Verify an actual insertion frame and its rendered result, rather than assuming
// that an open socket, heartbeat or initial HTTP snapshot means the join is ready.
export async function waitForTimelineSubscription(
  page: Page,
  book: LiveBook,
  sockets: Set<WebSocket>,
  tags: string[] = [],
  timeline = page.locator('app-logbook-item'),
) {
  // A live probe is newer than the existing entries. Bring that end of the
  // virtual timeline into view before requiring the probe to be rendered.
  const newestEntries = timeline.locator('button.float').filter({
    has: page.locator('mat-icon', { hasText: /^keyboard_double_arrow_(down|up)$/ }),
  });
  await expect(async () => {
    await withTimelineBuffers(page, async () => {
      const clicked = await newestEntries.filter({ visible: true }).evaluateAll((buttons) => {
        if (buttons.length !== 1 || !(buttons[0] instanceof HTMLButtonElement)) return false;
        buttons[0].click();
        return true;
      });
      if (clicked) await expect(newestEntries).toBeHidden();
    });
    // A reconnect can reveal the button during buffer rendering. Recheck before sending a probe.
    expect(await newestEntries.isVisible()).toBe(false);
    const text = `Subscription readiness ${randomUUID()}`;
    const content = `<p>${text}</p>`;
    let delivered = false;
    let id: string | undefined;
    const receive = ({ payload }: { payload: string | Buffer }) => {
      const event = JSON.parse(String(payload)).event;
      if (event?.operationType === 'insert' && event?.fullDocument?.textcontent === content) {
        delivered = true;
      }
    };
    const observed = [...sockets].filter((socket) => !socket.isClosed());
    observed.forEach((socket) => socket.on('framereceived', receive));
    try {
      const created = await book.api.post('basesnippets', {
        data: {
          snippetType: 'paragraph',
          parentId: book.id,
          ownerGroup: 'admin',
          textcontent: content,
          linkType: 'paragraph',
          tags,
        },
      });
      expect(created.ok(), await created.text()).toBeTruthy();
      ({ id } = await created.json());
      await expect.poll(() => delivered, { timeout: 1000 }).toBe(true);
      await expect(timeline.getByText(text, { exact: true }).first()).toBeVisible({
        timeout: 1000,
      });
    } finally {
      observed.forEach((socket) => socket.off('framereceived', receive));
      if (id) await expect(await book.api.delete(`basesnippets/${id}`)).toBeOK();
    }
    await expect(timeline.getByText(text, { exact: true })).toHaveCount(0);
  }).toPass({ timeout: 15_000 });
}

/** Identify timeline page reads independently of metadata and tag queries. */
export function isBufferRequest(request: Request): boolean {
  const url = new URL(request.url());
  if (request.method() !== 'GET' || url.href.split('?')[0] !== `${apiURL}basesnippets`) {
    return false;
  }
  const filter = url.searchParams.get('filter');
  // Buffer requests use an order array; metadata lookups use an order string.
  return !!filter && Array.isArray(JSON.parse(filter).order);
}

/** Open a timeline and wait for the initial entries and editor to settle. */
export async function loadTimeline(
  page: Page,
  url: string,
  timeline = page.locator('app-logbook-item'),
): Promise<void> {
  await withTimelineBuffers(page, async () => {
    // A replacement page read can cancel the first buffer after its headers arrive.
    const initialBuffer = page.waitForEvent('requestfinished', isBufferRequest);
    const [, request] = await Promise.all([page.goto(url), initialBuffer]);
    const response = await request.response();
    if (!response) throw new Error('Missing timeline buffer response');
    expect(response.ok(), 'Initial timeline buffer loaded').toBeTruthy();
    const snippets = await response.json();
    if (snippets.length) {
      await expect(page.locator('app-logbook-item app-snippet').first()).toBeVisible();
    }
    await expect(timeline.locator('.ck-editor__editable[contenteditable=true]')).toBeVisible();
  });
}

async function withTimelineBuffers(page: Page, action: () => Promise<void>) {
  const pendingBuffers = new Set<Request>();
  let bufferVersion = 0;
  const started = (request: Request) => {
    if (isBufferRequest(request)) {
      pendingBuffers.add(request);
      bufferVersion++;
    }
  };
  const finished = (request: Request) => pendingBuffers.delete(request);
  page.on('request', started);
  page.on('requestfinished', finished);
  page.on('requestfailed', finished);
  try {
    await action();
    // Navigation may reload the buffer more than once. Wait for those reads
    // and for ui-scroll to bind and measure their rendered items before inserting.
    await expect
      .poll(
        async () => {
          if (pendingBuffers.size) return false;
          const version = bufferVersion;
          await page.evaluate(
            () =>
              new Promise<void>((resolve) => {
                requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
              }),
          );
          return pendingBuffers.size === 0 && bufferVersion === version;
        },
        { message: 'Timeline buffers finished rendering' },
      )
      .toBe(true);
  } finally {
    page.off('request', started);
    page.off('requestfinished', finished);
    page.off('requestfailed', finished);
  }
}

export async function openTimeline(
  page: Page,
  book: LiveBook,
  timeline = page.locator('app-logbook-item'),
  tags: string[] = [],
) {
  const sockets = new Set<WebSocket>();
  const observe = (socket: WebSocket) => {
    if (socket.url() === socketURL.href) sockets.add(socket);
  };
  page.on('websocket', observe);
  try {
    await loadTimeline(page, `/logbooks/${book.id}/dashboard`, timeline);
    await waitForTimelineSubscription(page, book, sockets, tags, timeline);
  } finally {
    page.off('websocket', observe);
  }
}

export async function submitEntry(page: Page, content: string) {
  await richTextEditor(page.locator('app-logbook-item')).replaceText(content);
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && response.url().endsWith('/basesnippets'),
  );
  await page
    .locator('app-logbook-item button')
    .filter({ has: page.locator('mat-icon', { hasText: /^send$/ }) })
    .click();
  const response = await saved;
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}

/**
 * Wait for the post-registration buffer before opening a row menu.
 * A changed buffer replaces the row that owns the menu.
 */
export async function reloadTimelineForEdit(page: Page): Promise<void> {
  let joined = false;
  // A pre-join buffer can finish late and the first post-join read can be cancelled.
  const refreshes = new Set<Request>();
  const track = (request: Request): void => {
    if (joined && isBufferRequest(request)) refreshes.add(request);
  };
  const observe = (socket: WebSocket): void => {
    // The dev server can connect its live-reload socket before the API socket.
    if (socket.url() !== socketURL.href) return;
    let timeline: string | undefined;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'subscribe' && message.config.general?.type === 'logbook')
        timeline = message.subscriptionId;
    });
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (timeline && message.type === 'joined' && message.subscriptionId === timeline)
        joined = true;
    });
  };
  page.on('websocket', observe);
  page.on('request', track);
  try {
    await withTimelineBuffers(page, async () => {
      const refresh = page.waitForEvent('requestfinished', (request) => refreshes.has(request));
      const [, request] = await Promise.all([reloadTimeline(page), refresh]);
      expect((await request.response())?.ok()).toBe(true);
    });
  } finally {
    page.off('websocket', observe);
    page.off('request', track);
  }
}

// Stop checking the departing document at teardown; resume at navigation commit.
// Waiting for load here preserves page.reload()'s usual readiness guarantee.
export async function reloadTimeline(page: Page) {
  const resume = (frame: Frame) => {
    if (frame === page.mainFrame()) reloadingPages.delete(page);
  };
  page.on('framenavigated', resume);
  reloadingPages.add(page);
  try {
    await page.reload({ waitUntil: 'commit' });
  } finally {
    page.off('framenavigated', resume);
    reloadingPages.delete(page);
  }
  await page.waitForLoadState('load');
}

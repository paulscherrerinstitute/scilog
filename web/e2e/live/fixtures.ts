import {
  test as base,
  expect,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import { randomUUID } from 'node:crypto';
import liveConfig from '../live-config.json';
import functionalAccounts from '../../../api/functionalAccounts.example.json';

export { expect };

export const frontendURL = liveConfig.frontendBaseURL;
export const apiURL = liveConfig.lbBaseURL;
const { username, email: principal, password } = functionalAccounts[0];
export { principal, password };

export type LiveBook = {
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
    const observeErrors = (browserContext: BrowserContext) => {
      const observePage = (page: Page) =>
        page.on('pageerror', (error) => errors.push(error.message));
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
          cols: 2,
          rows: 4,
          x: 1,
          y: 0,
          config: {
            general: { type: 'logbook', title: 'Logbook view' },
            filter: { targetId: id, additionalLogbooks: [], tags: [], excludeTags: [] },
            view: { order: ['defaultOrder ASC'], hideMetadata: false, showSnippetHeader: false },
          },
        },
        {
          cols: 1,
          rows: 4,
          x: 0,
          y: 0,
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
      await use({ id, api, token, newContext });
      expect(errors, 'No uncaught browser errors').toEqual([]);
    } finally {
      try {
        await Promise.all(contexts.map((browserContext) => browserContext.close()));
        if (id) await expect(await api.delete(`logbooks/${id}`)).toBeOK();
      } finally {
        await api.dispose();
      }
    }
  },
});

export async function openTimeline(page: Page, book: LiveBook) {
  await page.goto(`/logbooks/${book.id}/dashboard-item?id=0`);
  await expect(page.locator('.ck-editor__editable[contenteditable=true]')).toBeVisible();
}

export async function submitEntry(page: Page, content: string) {
  const editor = page.locator('app-logbook-item .ck-editor__editable[contenteditable=true]');
  await editor.fill(content);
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

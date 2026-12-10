import type { WebSocket } from '@playwright/test';
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  test,
  expect,
  apiURL,
  openTimeline,
  submitEntry,
  waitForTimelineSubscription,
} from './fixtures';

const repositoryRoot = resolve(__dirname, '../../..');

test('API restart preserves data and the open timeline reconnects without reload', async ({
  page,
  book,
}) => {
  test.setTimeout(120_000);
  await openTimeline(page, book);
  const entry = await submitEntry(page, 'Persisted before backend restart');
  await expect(page.getByText('Persisted before backend restart', { exact: true })).toBeVisible();

  const socketURL = new URL(apiURL);
  socketURL.protocol = 'ws:';
  const readySockets = new Set<WebSocket>();
  const observeReplacement = (socket: WebSocket) => {
    if (socket.url() !== socketURL.href) return;
    // A socket is ready only after the API registers its authenticated subscription.
    socket.on('framereceived', ({ payload }) => {
      if (
        JSON.parse(String(payload)).type === 'joined' &&
        JSON.parse(String(payload)).logbookId === book.id
      )
        readySockets.add(socket);
    });
    const forget = () => readySockets.delete(socket);
    socket.once('socketerror', forget);
    socket.once('close', forget);
  };
  page.on('websocket', observeReplacement);
  try {
    // Restart only the API in the isolated browser-test project.
    await promisify(execFile)(
      'docker',
      [
        'compose',
        '-p',
        process.env.COMPOSE_PROJECT_NAME ?? 'scilog-e2e',
        '-f',
        resolve(repositoryRoot, 'compose.yaml'),
        '-f',
        resolve(repositoryRoot, 'compose.e2e.yaml'),
        'restart',
        'api-production',
      ],
      { timeout: 60_000 },
    );
    await expect
      .poll(
        async () => (await book.api.get('health', { timeout: 2_000 }).catch(() => null))?.status(),
        {
          timeout: 40_000,
        },
      )
      .toBe(200);
    const persisted = await book.api.get(`basesnippets/${entry.id}`);
    expect(persisted.ok()).toBeTruthy();
    expect(await persisted.text()).toContain('Persisted before backend restart');
    await expect
      .poll(() => [...readySockets].some((socket) => !socket.isClosed()), {
        message: 'A replacement API WebSocket receives its registration acknowledgement',
        timeout: 45_000,
      })
      .toBe(true);
    await waitForTimelineSubscription(page, book, readySockets);
  } finally {
    page.off('websocket', observeReplacement);
  }
  const added = await book.api.post('basesnippets', {
    data: {
      snippetType: 'paragraph',
      parentId: book.id,
      ownerGroup: 'admin',
      textcontent: '<p>Live delivery after backend restart</p>',
      linkType: 'paragraph',
    },
  });
  expect(added.ok(), await added.text()).toBeTruthy();
  await expect(
    page.getByText('Live delivery after backend restart', { exact: true }),
  ).toBeVisible();
});

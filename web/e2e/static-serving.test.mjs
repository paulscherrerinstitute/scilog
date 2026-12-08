import assert from 'node:assert/strict';
import { before, test } from 'node:test';

const baseURL = new URL(process.env.SCILOG_WEB_URL ?? 'http://127.0.0.1:8080');
const immutable = 'public, max-age=31536000, immutable';
let index;

function get(path, headers) {
  return fetch(new URL(path, baseURL), { headers, signal: AbortSignal.timeout(10_000) });
}

before(async () => {
  const response = await get('/');
  assert.equal(response.status, 200);
  index = await response.text();
  assert.match(index, /<app-root\b/);
});

test('generated JS and CSS bundles are immutable, including conditional responses', async () => {
  const assets = [...index.matchAll(/(?:src|href)="([^"\s]+-[A-Z0-9]{8}\.(?:js|css))"/g)].map(
    (match) => match[1],
  );
  assert.ok(
    assets.some((path) => path.endsWith('.js')),
    'index references generated JS',
  );
  assert.ok(
    assets.some((path) => path.endsWith('.css')),
    'index references generated CSS',
  );
  for (const path of new Set(assets)) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('cache-control'), immutable, path);
    assert.match(
      response.headers.get('content-type'),
      path.endsWith('.css') ? /^text\/css/ : /javascript/,
      path,
    );
    const etag = response.headers.get('etag');
    assert.ok(etag, `ETag for ${path}`);
    await response.arrayBuffer();
    const conditional = await get(path, { 'If-None-Match': etag });
    assert.equal(conditional.status, 304, path);
    assert.equal(conditional.headers.get('cache-control'), immutable, path);
  }
});

test('missing bundles, media, and configuration return uncached 404s', async () => {
  for (const path of [
    '/missing-bundle-AAAAAAAA.js',
    '/missing-styles-AAAAAAAA.css',
    '/media/missing-AAAAAAAA.woff2',
    '/media/missing.png',
    '/assets/missing.json',
  ]) {
    const response = await get(path);
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get('cache-control'), 'no-cache', path);
    assert.notEqual(await response.text(), index, path);
  }
});

test('deep links serve the application with revalidation', async () => {
  const response = await get('/logbooks/serving-check/dashboard');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-cache');
  assert.equal(await response.text(), index);
});

test('runtime configuration stays uncached and valid JSON', async () => {
  const response = await get('/assets/config.json');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-cache');
  const config = await response.json();
  assert.ok(
    config !== null && typeof config === 'object' && !Array.isArray(config),
    'runtime configuration must be a JSON object',
  );
});

test('third-party licenses are published beside the browser bundle', async () => {
  const response = await get('/3rdpartylicenses.txt');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-cache');
  assert.match(response.headers.get('content-type'), /^text\/plain/);
  const licenses = await response.text();
  assert.ok(licenses.trim().length > 0);
  assert.notEqual(licenses, index);
});

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // vscroll's Node entry is UMD despite its package being marked as ESM.
    alias: { vscroll: 'vscroll/dist/bundles/vscroll.esm6.js' },
  },
  test: {
    provide: { websocketFuzzSeed: process.env.WS_FUZZ_SEED ?? null },
    maxWorkers: 4,
    environmentOptions: { jsdom: { url: 'http://localhost/' } },
    server: { deps: { inline: ['ngx-ui-scroll', 'vscroll'] } },
    clearMocks: true,
    restoreMocks: true,
  },
});

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // vscroll's Node entry is UMD despite its package being marked as ESM.
    alias: { vscroll: 'vscroll/dist/bundles/vscroll.esm6.js' },
  },
  test: {
    provide: { websocketFuzzSeed: process.env.WS_FUZZ_SEED ?? null },
    maxWorkers: 4,
    // Node 25+ defines a global localStorage that is undefined without
    // --localstorage-file and hides jsdom's; turn it off in the test workers.
    execArgv: ['--no-experimental-webstorage'],
    environmentOptions: { jsdom: { url: 'http://localhost/' } },
    server: { deps: { inline: ['ngx-ui-scroll', 'vscroll'] } },
    clearMocks: true,
    restoreMocks: true,
  },
});

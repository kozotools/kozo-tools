import { defineConfig, devices } from '@playwright/test';

// 既定はビルド結果を wrangler dev で配信して実行する（本番と同じ _headers と html_handling）。
// KOZO_BASE_URL があれば、そのサイト（プレビュー URL など）に対して実行し、サーバーは起動しない。
const BASE_URL = process.env.KOZO_BASE_URL ?? 'http://127.0.0.1:4173/';

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.mjs',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'off',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: process.env.KOZO_BASE_URL
    ? undefined
    : {
        command:
          'npx astro build && npx wrangler dev -c tests/wrangler.test.jsonc --port 4173 --ip 127.0.0.1',
        url: BASE_URL,
        env: { WRANGLER_SEND_METRICS: 'false', ASTRO_TELEMETRY_DISABLED: '1' },
        reuseExistingServer: !process.env.CI,
      },
});

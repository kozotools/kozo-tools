import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openApp, getViolations } from './helpers/page.mjs';
import { decodeQR, generateVia } from './helpers/qr.mjs';
import { ROOT, currentCacheName, expectedCacheName, runtimeFiles } from '../scripts/sw-version.mjs';

/** アプリを開き、Service Worker の制御下で読み込み直す。 */
async function openControlled(page) {
  const opened = await openApp(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  return opened;
}

/** 制御中の Service Worker の登録状態とキャッシュ名の一覧。 */
function swState(page) {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return {
      installing: !!registration?.installing,
      waiting: !!registration?.waiting,
      caches: (await caches.keys()).sort(),
    };
  });
}

test('registers the service worker without CSP violations', async ({ page }) => {
  await openControlled(page);
  expect(await getViolations(page)).toEqual([]);
});

test('works offline after the first visit', async ({ page, context }) => {
  await openControlled(page);
  await context.setOffline(true);
  await page.reload();
  await generateVia(page, 'オフライン', 'enter');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  expect((await decodeQR(page)).text).toBe('オフライン');
});

test('offline navigation with query string serves the app', async ({ page, context }) => {
  await openControlled(page);
  await context.setOffline(true);
  await page.goto('./?utm_source=x');
  await expect(page.getByRole('button', { name: '生成' })).toBeVisible();
});

test('the JSON tool works offline after visiting any page', async ({ page, context }) => {
  // トップだけを開いた後でも、プリキャッシュ済みの JSON ツールがオフラインで動くこと。
  await openControlled(page);
  await context.setOffline(true);
  for (const path of ['./json.html', './json.html?x=1', './json']) {
    await page.goto(path);
    await expect(page).toHaveTitle('JSON KOZO - Kozo Tools');
  }
  await page.locator('#json-input').fill('{"b":1,"a":2}');
  await page.getByRole('button', { name: '整形', exact: true }).click();
  await expect(page.locator('#json-result')).toHaveValue('{\n  "a": 2,\n  "b": 1\n}');
});

test('the JSON page registers the same service worker', async ({ page, baseURL }) => {
  await openApp(page, './json.html');
  const registration = await page.evaluate(async () => {
    const ready = await navigator.serviceWorker.ready;
    return { scope: ready.scope, script: ready.active.scriptURL };
  });
  expect(registration).toEqual({ scope: baseURL, script: `${baseURL}sw.js` });
});

test('does not hijack navigation to other paths in scope', async ({ page }) => {
  await openControlled(page);
  const response = await page.goto('./CLAUDE.md');
  expect(response.status()).toBe(200);
  await expect(page.getByRole('button', { name: '生成' })).toHaveCount(0);
});

test('keeps only the current cache', async ({ page }) => {
  await openControlled(page);
  expect(await page.evaluate(() => caches.keys())).toEqual([await expectedCacheName()]);
});

test('cache name matches the content hash of the runtime files', async () => {
  // ずれている場合は `npm run update-sw` で sw.js を更新する。
  expect(await currentCacheName()).toBe(await expectedCacheName());
});

test('serves the precached version until a new service worker is installed', async ({ page, context }) => {
  // sw.js を変えずにファイルだけ変わっても、読み込むたびに版が混ざらないこと（キャッシュ優先）。
  await openControlled(page);
  await context.route('**/js/main.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: "document.documentElement.dataset.servedFromNetwork = 'yes';",
    }),
  );
  for (let i = 0; i < 2; i += 1) {
    await page.reload();
    await page.waitForTimeout(500);
  }
  expect(await page.evaluate(() => document.documentElement.dataset.servedFromNetwork)).toBeUndefined();
  await generateVia(page, 'cached', 'enter');
  await expect(page.locator('#qr-canvas')).toBeVisible();
});

test('a new service worker takes over without waiting', async ({ page, context, baseURL }) => {
  await openControlled(page);
  // 配信される sw.js の CACHE_NAME を変えて、次の版のデプロイを再現する（tests/static-server.mjs のテスト用 Cookie）。
  const next = 'kozo-tools-app-ffffffffffff';
  await context.addCookies([{ name: 'kozo-test-sw-cache', value: next, url: baseURL }]);
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await expect.poll(() => swState(page)).toEqual({ installing: false, waiting: false, caches: [next] });
});

test('precache list matches the shipped runtime files', async () => {
  const source = await readFile(join(ROOT, 'sw.js'), 'utf8');
  const list = source.match(/PRECACHE_URLS\s*=\s*\[([^\]]*)\]/);
  expect(list, 'sw.js に PRECACHE_URLS がありません').not.toBeNull();
  const precached = [...list[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
  const runtime = (await runtimeFiles()).map((file) => `./${file}`);
  expect(precached).toEqual(['./', ...runtime].sort());
});

test('removes only its own older caches on activate', async ({ page, context }) => {
  // 旧バージョンと、同じオリジンの別サイト（kozotools.github.io の他リポジトリ）のキャッシュを
  // 作ってから、Service Worker のスクリプトを渡す。
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  await context.route('**/sw.js', async (route) => {
    await gate;
    await route.continue();
  });
  await openApp(page);
  await page.evaluate(() =>
    Promise.all(
      ['kozo-tools-app-000000000000', 'kozo-tools-json-v1', 'other-site-cache'].map((name) => caches.open(name)),
    ),
  );
  release();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(async () => (await page.evaluate(() => caches.keys())).sort())
    .toEqual([await expectedCacheName(), 'kozo-tools-json-v1', 'other-site-cache'].sort());
});

// Service Worker（オフライン対応）のテスト。ローカルの配信（tests/wrangler.test.jsonc）でだけ実行し、
// ビルド結果の dist/sw.js を読む。
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { openApp, getViolations } from './helpers/page.mjs';
import { decodeQR, generateVia } from './helpers/qr.mjs';
import { TOOLS } from './helpers/tools.mjs';

/** ビルドで dist/sw.js に書かれた、この版のキャッシュ名。 */
async function builtCacheName() {
  const source = await readFile(new URL('../dist/sw.js', import.meta.url), 'utf8');
  const match = source.match(/^const CACHE_NAME = '(kozo-tools-app-[0-9a-f]{12})';$/m);
  if (!match) throw new Error('dist/sw.js に CACHE_NAME の行がありません');
  return match[1];
}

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

/** 登録された Service Worker の scope と script の URL。 */
function registration(page) {
  return page.evaluate(async () => {
    const ready = await navigator.serviceWorker.ready;
    return { scope: ready.scope, script: ready.active.scriptURL };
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
  await expect(page).toHaveTitle('Kozo Tools');
  for (const path of ['./qr', './qr?x=1']) {
    await page.goto(path);
    await expect(page).toHaveTitle('QR - Kozo Tools');
  }
  await generateVia(page, 'オフライン');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  expect((await decodeQR(page)).text).toBe('オフライン');
});

test('offline navigation with query string serves the app', async ({ page, context }) => {
  await openControlled(page);
  await context.setOffline(true);
  await page.goto('./?utm_source=x');
  await expect(page).toHaveTitle('Kozo Tools');
  await expect(page.getByRole('link', { name: 'QR' })).toBeVisible();
});

for (const { slug, name } of TOOLS) {
  test(`${slug} works offline after visiting the top page`, async ({ page, context }) => {
    // 一度もオンラインで開いていないツールでも、トップページを開いただけでプリキャッシュされている。
    await openControlled(page);
    const failed = [];
    context.on('requestfailed', (request) => failed.push(`${request.url()} ${request.failure()?.errorText}`));
    await context.setOffline(true);
    await page.goto(`./${slug}`);
    await expect(page).toHaveTitle(`${name} - Kozo Tools`);
    await page.waitForLoadState('networkidle');
    expect(failed).toEqual([]);
  });

  test(`${slug} registers the same service worker`, async ({ page, baseURL }) => {
    await openApp(page, `./${slug}`);
    expect(await registration(page)).toEqual({ scope: baseURL, script: `${baseURL}sw.js` });
  });
}

test('offline navigation to .html, index and trailing-slash URLs reaches the clean page', async ({
  page,
  context,
  baseURL,
}) => {
  // オンラインでサーバーが行う転送（307）を、オフラインでは SW が同じように行う。クエリは引き継ぐ。
  await openControlled(page);
  await context.setOffline(true);
  for (const [path, target, title] of [
    ['./index.html', './', 'Kozo Tools'],
    ['./index', './', 'Kozo Tools'],
    ['./index.html?x=1', './?x=1', 'Kozo Tools'],
    ['./qr.html', './qr', 'QR - Kozo Tools'],
    ['./qr.html?x=1', './qr?x=1', 'QR - Kozo Tools'],
    ['./qr/', './qr', 'QR - Kozo Tools'],
  ]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(new URL(target, baseURL).href);
    await expect(page, path).toHaveTitle(title);
  }
});

test('the QR page registers the same service worker', async ({ page, baseURL }) => {
  await openApp(page, './qr');
  expect(await registration(page)).toEqual({ scope: baseURL, script: `${baseURL}sw.js` });
});

test('pages it does not know, and their hashed files, come from the network', async ({ page, context }) => {
  // 後の版で増えたページを、この版の Service Worker が制御している状況を再現する。
  // そのページも、それが参照するハッシュ付きのファイルも、この版のキャッシュにはないのでネットワークから取る。
  await openControlled(page);
  await context.route('**/future-tool', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!DOCTYPE html><link rel="stylesheet" href="/_astro/future.ABCDEFGH.css"><p>future</p>',
    }),
  );
  await context.route('**/_astro/future.ABCDEFGH.css', (route) =>
    route.fulfill({ contentType: 'text/css', body: 'p { color: rgb(1, 2, 3); }' }),
  );
  await page.goto('./future-tool');
  await expect(page.locator('p')).toHaveCSS('color', 'rgb(1, 2, 3)');
  // この版のページは引き続き SW がキャッシュから答え、この版の CSS で表示される。
  expect((await page.goto('./')).fromServiceWorker()).toBe(true);
  await expect(page.locator('h1')).not.toHaveCSS('color', 'rgb(1, 2, 3)');
  await expect(page.locator('.k-shell')).toHaveCSS('display', 'flex');
});

test('does not hijack navigation to unknown paths', async ({ page }) => {
  await openControlled(page);
  // 比べる相手: PAGES にあるパスは SW がキャッシュから答える。
  expect((await page.goto('./qr')).fromServiceWorker()).toBe(true);
  // /nope.html の正規の形（/nope）も PAGES にないので、SW は転送もせず、サーバーの 404 がそのまま届く。
  for (const path of ['./nope', './nope.html']) {
    const response = await page.goto(path);
    expect(response.fromServiceWorker(), path).toBe(false);
    expect(response.status(), path).toBe(404);
    await expect(page.getByText('ページが見つかりません。'), path).toBeVisible();
  }
  const cached = await page.evaluate(async () =>
    (await Promise.all((await caches.keys()).map(async (name) => (await caches.open(name)).keys())))
      .flat()
      .map((request) => new URL(request.url).pathname),
  );
  expect(cached).toContain('/qr');
  expect(cached).not.toContain('/nope');
  expect(cached).not.toContain('/nope.html');
});

test('keeps only the current cache', async ({ page }) => {
  await openControlled(page);
  expect(await page.evaluate(() => caches.keys())).toEqual([await builtCacheName()]);
});

test('serves the precached version until a new service worker is installed', async ({ page, context }) => {
  // sw.js を変えずにファイルだけ変わっても、読み込むたびに版が混ざらないこと（キャッシュ優先）。
  await openControlled(page);
  await page.goto('./qr');
  const script = new URL(await page.locator('script[src^="/_astro/"]').first().getAttribute('src'), page.url()).href;
  await context.route(script, (route) =>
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
  await generateVia(page, 'cached');
  await expect(page.locator('#qr-canvas')).toBeVisible();
});

test('a new service worker takes over without waiting', async ({ page, context, baseURL }) => {
  await openControlled(page);
  // 配信される sw.js の CACHE_NAME を変えて、次の版のデプロイを再現する（tests/sw-cache-override.mjs のテスト用 Cookie）。
  const next = 'kozo-tools-app-ffffffffffff';
  await context.addCookies([{ name: 'kozo-test-sw-cache', value: next, url: baseURL }]);
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await expect.poll(() => swState(page)).toEqual({ installing: false, waiting: false, caches: [next] });
});

test('removes only its own older caches on activate', async ({ page, context }) => {
  // 旧バージョンと、同じオリジンの別の用途のキャッシュを作ってから、Service Worker のスクリプトを渡す。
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
    .toEqual([await builtCacheName(), 'kozo-tools-json-v1', 'other-site-cache'].sort());
});

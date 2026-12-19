// プライバシーとヘッダーのテスト。KOZO_BASE_URL で外部のサイト（プレビュー URL など）に対しても実行できるよう、
// dist を読まず、オリジンは baseURL から作る。
import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';
import { TOOLS, PAGE_PATHS } from './helpers/tools.mjs';

// 期待する CSP（src/site-policy.js から読み込むと同じ定義どうしを比べることになるので、ここに文字列で書く）。
const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types kozo-sw";
// SVG だけは、変換結果の Data URL をプレビューの <img> に入れるため img-src に data: を許す
// （画像として読み込まれた SVG はスクリプトも外部の読み込みも動かさない。Decision by hiz8, 2026-12-09）。
const SVG_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types kozo-sw";
// SW はプリキャッシュのために同じオリジンから取得する。
const SW_CSP = "default-src 'none'; connect-src 'self'";
// 毎回サーバーに確かめさせる Cache-Control（Cloudflare の既定値）。
const REVALIDATE = 'public, max-age=0, must-revalidate';

/** @param {string} path */
const cspFor = (path) => (path === '/svg' ? SVG_CSP : CSP);

for (const path of PAGE_PATHS) {
  test(`${path} loads without any cross-origin request`, async ({ page, baseURL }) => {
    const { requests } = await openApp(page, path);
    await page.waitForLoadState('networkidle');
    const origin = new URL(baseURL).origin;
    const foreign = requests.map((r) => r.url()).filter((u) => new URL(u).origin !== origin);
    expect(foreign).toEqual([]);
  });

  test(`${path} has no CSP violations on load`, async ({ page }) => {
    await openApp(page, path);
    await page.waitForLoadState('networkidle');
    expect(await getViolations(page)).toEqual([]);
  });

  test(`${path} is served with the exact CSP header`, async ({ page }) => {
    const headers = (await page.goto(path)).headers();
    expect(headers['content-security-policy']).toBe(cspFor(path));
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['x-content-type-options']).toBe('nosniff');
  });

  test(`${path}: controls do not autofill, and a form submission would carry no input`, async ({ page }) => {
    await openApp(page, path);
    const controls = await page.evaluate(() =>
      [...document.querySelectorAll('input, select, textarea')].map((el) => ({
        id: el.id,
        autocomplete: el.getAttribute('autocomplete'),
        name: el.name,
      })),
    );
    expect(controls.filter((c) => c.autocomplete !== 'off')).toEqual([]);
    // 名前のない欄は FormData に入らない（JS が動かなくても、送信で入力が運ばれることはない）。
    expect(controls.filter((c) => c.name)).toEqual([]);
  });
}

test('cached page responses keep the CSP header', async ({ page }) => {
  // オフラインでは SW がキャッシュの応答を返すので、そこにも同じ CSP が残っていなければならない。
  await openApp(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const cached = await page.evaluate(
    (paths) =>
      Promise.all(paths.map(async (path) => (await caches.match(path))?.headers.get('content-security-policy') ?? null)),
    PAGE_PATHS,
  );
  expect(cached).toEqual(PAGE_PATHS.map(cspFor));
});

test('sw.js is served with its own CSP', async ({ page }) => {
  const response = await page.request.get('/sw.js');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-security-policy']).toBe(SW_CSP);
});

test('sw.js is revalidated on every check, never cached as immutable', async ({ page }) => {
  // ブラウザが新しい版の SW を見つけられるよう、sw.js は毎回サーバーに確かめる。
  const response = await page.request.get('/sw.js');
  expect(response.status()).toBe(200);
  expect(response.headers()['cache-control']).toBe(REVALIDATE);
});

test('.html, index and trailing-slash URLs redirect to the clean URL', async ({ page, baseURL }) => {
  for (const [path, target] of [
    ['/qr.html', '/qr'],
    ['/qr.html?x=1', '/qr?x=1'],
    ['/qr/', '/qr'],
    ['/index.html', '/'],
    ['/index', '/'],
  ]) {
    const response = await page.request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(307);
    expect(new URL(response.headers().location, response.url()).href, path).toBe(new URL(target, baseURL).href);
  }
});

test('an unknown URL gets the 404 page with the page CSP', async ({ page }) => {
  const response = await page.request.get('/nope');
  expect(response.status()).toBe(404);
  expect(response.headers()['content-security-policy']).toBe(CSP);
  expect(await response.text()).toContain('ページが見つかりません。');
});

test('a missing file under /_astro/ gets the 404 page, revalidated, never immutable', async ({ page }) => {
  // _headers の規則はパスで当たるので、/_astro/* に長いキャッシュを付けると、ない版のファイルの 404 まで
  // 1 年残りうる（そのため付けない。Decision by hiz8, 2026-12-16）。
  const response = await page.request.get('/_astro/nope.ABCDEFGH.js');
  expect(response.status()).toBe(404);
  expect(response.headers()['content-security-policy']).toBe(CSP);
  expect(response.headers()['referrer-policy']).toBe('no-referrer');
  expect(response.headers()['x-content-type-options']).toBe('nosniff');
  expect(response.headers()['cache-control']).toBe(REVALIDATE);
  expect(await response.text()).toContain('ページが見つかりません。');
});

test('hashed files under /_astro/ are revalidated, never immutable', async ({ page }) => {
  await page.goto('/');
  const files = await page.evaluate(() =>
    [...document.querySelectorAll('link[rel="stylesheet"], script[src]')].map(
      (element) => new URL(element.getAttribute('href') ?? element.getAttribute('src'), location.href).pathname,
    ),
  );
  const hashed = files.filter((path) => path.startsWith('/_astro/'));
  expect(hashed.length).toBeGreaterThan(1);
  for (const path of hashed) {
    const response = await page.request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()['cache-control'], path).toBe(REVALIDATE);
  }
});

test('legacy tools and loader are gone', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);
  await expect(page.locator('#dialog, #loader, #fade, #mask')).toHaveCount(0);
  await expect(page.getByText('Dokodemo QR KOZO')).toHaveCount(0);
  await expect(page.getByText('Cookie KOZO')).toHaveCount(0);
});

test('the top page lists every tool and says input stays on this device', async ({ page }) => {
  await openApp(page);
  await expect(page).toHaveTitle('Kozo Tools');
  await expect(page.getByRole('navigation').getByRole('link')).toHaveCount(TOOLS.length);
  await expect(page.locator('footer')).toContainText('入力はすべてこの端末のブラウザ内で処理され、送信も保存もされません。');
  // ダークモードは廃止した（システムの設定がダークでも明るい配色のまま）。色の値はトークンの調整で変わるので、
  // 値そのものではなく、ライトのときから変わらないことを確かめる。
  const scheme = () => page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return { colorScheme: style.colorScheme, background: style.backgroundColor };
  });
  const light = await scheme();
  expect(light.colorScheme).toBe('light');
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await scheme()).toEqual(light);
});

test('the top page shows a tool\'s description while it is pointed at or focused', async ({ page }) => {
  await openApp(page);
  const desc = page.locator('#tool-desc');
  const link = (tool) => page.getByRole('navigation').getByRole('link', { name: tool.name, exact: true });
  await expect(desc).toHaveText('');
  await link(TOOLS[0]).hover();
  await expect(desc).toHaveText(TOOLS[0].description);
  // ポインターを外して説明を消してから、フォーカスだけで説明が出ることを確かめる。
  await page.mouse.move(0, 0);
  await expect(desc).toHaveText('');
  await link(TOOLS.at(-1)).focus();
  await expect(desc).toHaveText(TOOLS.at(-1).description);
  // 説明は支援技術にはリンクの説明として伝える（画面の表示は飾り）。
  await expect(link(TOOLS[0])).toHaveAccessibleDescription(TOOLS[0].description);
});

test('each tool page has its name as the heading and a link to the top page', async ({ page }) => {
  for (const { slug, name } of TOOLS) {
    await openApp(page, `/${slug}`);
    await expect(page).toHaveTitle(`${name} - Kozo Tools`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    await expect(page.getByRole('link', { name: 'Kozo Tools' })).toHaveAttribute('href', '/');
    // プライバシーの一文はトップページのフッターにだけ置く。
    await expect(page.locator('footer')).toHaveText('©2014 Kozo Tools / hiz.');
  }
});

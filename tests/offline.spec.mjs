import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';
import { decodeQR, generateVia } from './helpers/qr.mjs';
import { currentCacheName, expectedCacheName } from '../scripts/sw-version.mjs';

// sw.js の CACHE_NAME が古いと、下のキャッシュのテストが理由のわからない不一致で落ちるため、先に原因を示す
// （同じ確認は tests/unit/sw-version.test.mjs にもある）。
test.beforeAll(async () => {
  expect(await currentCacheName(), 'sw.js の CACHE_NAME が古い。`npm run update-sw` を実行する').toBe(await expectedCacheName());
});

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
  await expect(page).toHaveTitle('Kozo Tools');
  for (const path of ['./qr.html', './qr.html?x=1', './qr']) {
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

test('the JSON tool works offline after visiting any page', async ({ page, context }) => {
  // トップだけを開いた後でも、プリキャッシュ済みの JSON ツールがオフラインで動くこと。
  await openControlled(page);
  await context.setOffline(true);
  for (const path of ['./json.html', './json.html?x=1', './json']) {
    await page.goto(path);
    await expect(page).toHaveTitle('JSON - Kozo Tools');
  }
  await page.locator('#json-input').fill('{"b":1,"a":2}');
  await expect(page.locator('#json-result')).toHaveValue('{\n  "a": 2,\n  "b": 1\n}');
});

test('the contrast tool works offline after visiting any page', async ({ page, context }) => {
  await openControlled(page);
  await context.setOffline(true);
  for (const path of ['./contrast.html', './contrast.html?x=1', './contrast']) {
    await page.goto(path);
    await expect(page).toHaveTitle('Contrast - Kozo Tools');
  }
  await page.locator('#fg-text').fill('#000');
  await expect(page.locator('#contrast-ratio')).toHaveText('21.00:1');
});

test('the contrast page registers the same service worker', async ({ page, baseURL }) => {
  await openApp(page, './contrast.html');
  const registration = await page.evaluate(async () => {
    const ready = await navigator.serviceWorker.ready;
    return { scope: ready.scope, script: ready.active.scriptURL };
  });
  expect(registration).toEqual({ scope: baseURL, script: `${baseURL}sw.js` });
});

test('the password tool works offline after visiting any page', async ({ page, context }) => {
  await openControlled(page);
  await context.setOffline(true);
  for (const path of ['./password.html', './password.html?x=1', './password']) {
    await page.goto(path);
    await expect(page).toHaveTitle('Password - Kozo Tools');
    await expect(page.locator('#pw-result')).toHaveValue(/^.{20}$/);
  }
  await page.getByRole('button', { name: '作り直す', exact: true }).click();
  await expect(page.locator('#pw-status')).toContainText('パスワードを作りました');
});

test('the password page registers the same service worker', async ({ page, baseURL }) => {
  await openApp(page, './password.html');
  const registration = await page.evaluate(async () => {
    const ready = await navigator.serviceWorker.ready;
    return { scope: ready.scope, script: ready.active.scriptURL };
  });
  expect(registration).toEqual({ scope: baseURL, script: `${baseURL}sw.js` });
});

test('the JSON page registers the same service worker', async ({ page, baseURL }) => {
  await openApp(page, './json.html');
  const registration = await page.evaluate(async () => {
    const ready = await navigator.serviceWorker.ready;
    return { scope: ready.scope, script: ready.active.scriptURL };
  });
  expect(registration).toEqual({ scope: baseURL, script: `${baseURL}sw.js` });
});

test('the diff tool works offline after visiting any page', async ({ page, context }) => {
  await openControlled(page);
  await context.setOffline(true);
  for (const path of ['./diff.html', './diff.html?x=1', './diff']) {
    await page.goto(path);
    await expect(page).toHaveTitle('Diff - Kozo Tools');
  }
  await page.locator('#diff-before').fill('a\nb');
  await page.locator('#diff-after').fill('a\nc');
  await expect(page.locator('#diff-count')).toHaveText('削除 1 行・追加 1 行');
});

test('the diff page registers the same service worker', async ({ page, baseURL }) => {
  await openApp(page, './diff.html');
  const registration = await page.evaluate(async () => {
    const ready = await navigator.serviceWorker.ready;
    return { scope: ready.scope, script: ready.active.scriptURL };
  });
  expect(registration).toEqual({ scope: baseURL, script: `${baseURL}sw.js` });
});

test('the URL tool works offline after visiting any page', async ({ page, context }) => {
  await openControlled(page);
  await context.setOffline(true);
  for (const path of ['./url.html', './url.html?x=1', './url']) {
    await page.goto(path);
    await expect(page).toHaveTitle('URL - Kozo Tools');
  }
  await page.locator('#url-text').fill('a b');
  await expect(page.locator('#url-encoded')).toHaveValue('a%20b');
});

test('the URL page registers the same service worker', async ({ page, baseURL }) => {
  await openApp(page, './url.html');
  const registration = await page.evaluate(async () => {
    const ready = await navigator.serviceWorker.ready;
    return { scope: ready.scope, script: ready.active.scriptURL };
  });
  expect(registration).toEqual({ scope: baseURL, script: `${baseURL}sw.js` });
});

test('the SVG tool works offline after visiting any page', async ({ page, context }) => {
  await openControlled(page);
  await context.setOffline(true);
  for (const path of ['./svg.html', './svg.html?x=1', './svg']) {
    await page.goto(path);
    await expect(page).toHaveTitle('SVG - Kozo Tools');
  }
  await page.locator('#svg-input').fill('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>');
  await expect(page.locator('#svg-result')).toHaveValue('data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%224%22 height=%224%22/%3E');
  await expect(page.locator('#svg-preview')).toBeVisible();
});

test('the SVG page registers the same service worker', async ({ page, baseURL }) => {
  await openApp(page, './svg.html');
  const registration = await page.evaluate(async () => {
    const ready = await navigator.serviceWorker.ready;
    return { scope: ready.scope, script: ready.active.scriptURL };
  });
  expect(registration).toEqual({ scope: baseURL, script: `${baseURL}sw.js` });
});

test('the ratio tool works offline after visiting any page', async ({ page, context }) => {
  await openControlled(page);
  await context.setOffline(true);
  for (const path of ['./ratio.html', './ratio.html?x=1', './ratio']) {
    await page.goto(path);
    await expect(page).toHaveTitle('Ratio - Kozo Tools');
  }
  await page.locator('#ratio-length').fill('10');
  await expect(page.locator('[data-result="golden long"]')).toHaveText('16.18');
});

test('the ratio page registers the same service worker', async ({ page, baseURL }) => {
  await openApp(page, './ratio.html');
  const registration = await page.evaluate(async () => {
    const ready = await navigator.serviceWorker.ready;
    return { scope: ready.scope, script: ready.active.scriptURL };
  });
  expect(registration).toEqual({ scope: baseURL, script: `${baseURL}sw.js` });
});

test('the timestamp tool works offline after visiting any page', async ({ page, context }) => {
  await openControlled(page);
  await context.setOffline(true);
  for (const path of ['./timestamp.html', './timestamp.html?x=1', './timestamp']) {
    await page.goto(path);
    await expect(page).toHaveTitle('Timestamp - Kozo Tools');
  }
  await page.getByRole('button', { name: 'UTC', exact: true }).click();
  await page.locator('#timestamp-value').fill('1700000000');
  await expect(page.locator('#timestamp-date')).toHaveValue('2023-11-14 22:13:20');
});

test('the timestamp page registers the same service worker', async ({ page, baseURL }) => {
  await openApp(page, './timestamp.html');
  const registration = await page.evaluate(async () => {
    const ready = await navigator.serviceWorker.ready;
    return { scope: ready.scope, script: ready.active.scriptURL };
  });
  expect(registration).toEqual({ scope: baseURL, script: `${baseURL}sw.js` });
});

test('offline navigation to the extensionless index serves the top page', async ({ page, context }) => {
  await openControlled(page);
  await context.setOffline(true);
  await page.goto('./index');
  await expect(page).toHaveTitle('Kozo Tools');
});

test('the QR page registers the same service worker', async ({ page, baseURL }) => {
  await openApp(page, './qr.html');
  const registration = await page.evaluate(async () => {
    const ready = await navigator.serviceWorker.ready;
    return { scope: ready.scope, script: ready.active.scriptURL };
  });
  expect(registration).toEqual({ scope: baseURL, script: `${baseURL}sw.js` });
});

test('pages it does not know get their files from the network', async ({ page, context }) => {
  // 後の版で増えたページを、この版の Service Worker が制御している状況を再現する。
  // 新しい HTML に、キャッシュにある古い CSS を混ぜてはならない。
  await openControlled(page);
  await context.route('**/kozo-tools/future-tool.html', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!DOCTYPE html><link rel="stylesheet" href="css/site.css"><p>future</p>',
    }),
  );
  await context.route('**/kozo-tools/css/site.css', (route) =>
    route.fulfill({ contentType: 'text/css', body: 'p { color: rgb(1, 2, 3); }' }),
  );
  await page.goto('./future-tool.html');
  await expect(page.locator('p')).toHaveCSS('color', 'rgb(1, 2, 3)');
  // この版のページは引き続きキャッシュから読み込む。
  await page.goto('./');
  await expect(page.locator('h1')).not.toHaveCSS('color', 'rgb(1, 2, 3)');
  await expect(page.locator('.k-shell')).toHaveCSS('display', 'flex');
});

test('does not hijack navigation to other paths in scope', async ({ page }) => {
  await openControlled(page);
  const response = await page.goto('./CLAUDE.md');
  expect(response.status()).toBe(200);
  await expect(page.getByRole('link', { name: 'Kozo Tools' })).toHaveCount(0);
});

test('keeps only the current cache', async ({ page }) => {
  await openControlled(page);
  expect(await page.evaluate(() => caches.keys())).toEqual([await expectedCacheName()]);
});

test('serves the precached version until a new service worker is installed', async ({ page, context }) => {
  // sw.js を変えずにファイルだけ変わっても、読み込むたびに版が混ざらないこと（キャッシュ優先）。
  await openControlled(page);
  await page.goto('./qr.html');
  await context.route('**/js/qr.js', (route) =>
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
  // 配信される sw.js の CACHE_NAME を変えて、次の版のデプロイを再現する（tests/static-server.mjs のテスト用 Cookie）。
  const next = 'kozo-tools-app-ffffffffffff';
  await context.addCookies([{ name: 'kozo-test-sw-cache', value: next, url: baseURL }]);
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await expect.poll(() => swState(page)).toEqual({ installing: false, waiting: false, caches: [next] });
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

import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';

/** img-src を指定した CSP。 */
const cspWith = (imgSrc) =>
  `default-src 'none'; script-src 'self'; style-src 'self'; img-src ${imgSrc}; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'; trusted-types kozo-sw`;
const CSP = cspWith("'self'");

// トップページと各ツールのページ、その CSP。SVG だけは、変換結果の Data URL をプレビューの <img> に入れるため
// img-src に data: を許す（画像として読み込まれた SVG はスクリプトも外部の読み込みも動かさない。Decision by hiz8, 2026-12-09）。
const PAGES = {
  './': CSP,
  './qr.html': CSP,
  './json.html': CSP,
  './contrast.html': CSP,
  './password.html': CSP,
  './diff.html': CSP,
  './url.html': CSP,
  './svg.html': cspWith("'self' data:"),
  './ratio.html': CSP,
  './timestamp.html': CSP,
};

for (const [path, csp] of Object.entries(PAGES)) {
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

  test(`${path} declares the CSP as the first child of head`, async ({ page }) => {
    await openApp(page, path);
    const meta = await page.evaluate(() => {
      const el = document.head.firstElementChild;
      return { equiv: el.getAttribute('http-equiv'), content: el.getAttribute('content') };
    });
    expect(meta.equiv).toBe('Content-Security-Policy');
    expect(meta.content).toBe(csp);
  });
}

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
  await expect(page.getByRole('navigation').getByRole('link')).toHaveCount(9);
  await expect(page.locator('footer')).toContainText('入力はすべてこの端末のブラウザ内で処理され、送信も保存もされません。');
  // ダークモードは廃止した（システムの設定がダークでも明るい配色のまま）。
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe('rgb(255, 255, 255)');
});

test('the top page shows a tool\'s description while it is pointed at or focused', async ({ page }) => {
  await openApp(page);
  const desc = page.locator('#tool-desc');
  await expect(desc).toHaveText('');
  await page.getByRole('link', { name: 'JSON' }).hover();
  await expect(desc).toHaveText('JSON を整形する');
  await page.getByRole('link', { name: 'Contrast' }).focus();
  await expect(desc).toHaveText('2 色のコントラスト比を確かめる');
  // 説明は支援技術にはリンクの説明として伝える（画面の表示は飾り）。
  await expect(page.getByRole('link', { name: 'Password' })).toHaveAccessibleDescription('パスワードを作る');
});

test('only the top page has the privacy line in its footer', async ({ page }) => {
  for (const path of ['./qr.html', './json.html', './timestamp.html']) {
    await openApp(page, path);
    await expect(page.locator('footer')).toHaveText('©2014 Kozo Tools / hiz.');
  }
});

test('a native form submission would carry no input', async ({ page }) => {
  await openApp(page, './qr.html');
  await page.locator('#qr-text').fill('kozo-secret-form');
  const entries = await page.evaluate(() => [...new FormData(document.querySelector('#qr-form')).entries()]);
  expect(entries).toEqual([]);
});

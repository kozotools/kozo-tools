import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';

/** img-src を指定した CSP。 */
const cspWith = (imgSrc) =>
  `default-src 'none'; script-src 'self'; style-src 'self'; img-src ${imgSrc}; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'; trusted-types kozo-sw`;
const CSP = cspWith("'self'");

// 各ツールのページと、その CSP。SVG KOZO だけは、変換結果の Data URL をプレビューの <img> に入れるため
// img-src に data: を許す（画像として読み込まれた SVG はスクリプトも外部の読み込みも動かさない。Decision by hiz8, 2026-12-09）。
const PAGES = {
  './': CSP,
  './json.html': CSP,
  './contrast.html': CSP,
  './password.html': CSP,
  './diff.html': CSP,
  './url.html': CSP,
  './svg.html': cspWith("'self' data:"),
  './ratio.html': CSP,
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

test('shows the form with fixed copy', async ({ page }) => {
  await openApp(page);
  await expect(page).toHaveTitle('QR KOZO - Kozo Tools');
  await expect(page.getByLabel('URL またはテキスト')).toBeVisible();
  await expect(page.getByRole('button', { name: '生成' })).toBeVisible();
  await expect(
    page.getByText('入力内容はこの端末の中だけで処理され、どこにも送信されません。'),
  ).toBeVisible();
});

test('a native form submission would carry no input', async ({ page }) => {
  await openApp(page);
  await page.locator('#qr-text').fill('kozo-secret-form');
  const entries = await page.evaluate(() => [...new FormData(document.querySelector('#qr-form')).entries()]);
  expect(entries).toEqual([]);
});

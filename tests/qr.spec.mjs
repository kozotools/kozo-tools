import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';
import { decodeQR, decodeDisplayedQR, generateVia } from './helpers/qr.mjs';

const SUCCESS = 'QR コードを生成しました。';
const TOO_LONG = 'エラー: テキストが長すぎるため、QR コードを生成できません。';

for (const text of ['https://kozotools.github.io/kozo-tools/', 'こんにちは、世界', '𠮷野家で🍣']) {
  test(`round-trips ${text}`, async ({ page }) => {
    await openApp(page);
    await generateVia(page, text, 'enter');
    await expect(page.locator('#qr-canvas')).toBeVisible();
    const { text: decoded, bytes } = await decodeQR(page);
    expect(decoded).toBe(text);
    expect(bytes.slice(0, 3)).not.toEqual([0xef, 0xbb, 0xbf]);
    await expect(page.locator('#qr-status')).toHaveText(SUCCESS);
  });
}

test('button click generates and does not navigate', async ({ page }) => {
  await openApp(page);
  const url = page.url();
  await generateVia(page, 'abc', 'click');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  expect((await decodeQR(page)).text).toBe('abc');
  expect(page.url()).toBe(url);
});

test('input never appears in any request', async ({ page }) => {
  const { requests } = await openApp(page);
  const marker = 'kozo-secret-7f3a';
  await generateVia(page, marker, 'enter');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  await page.waitForTimeout(300);
  for (const request of requests) {
    expect(request.url()).not.toContain(marker);
    expect(request.postData() ?? '').not.toContain(marker);
  }
  expect(page.url()).not.toContain(marker);
});

test('nothing is stored', async ({ page }) => {
  await openApp(page);
  await generateVia(page, 'store-check', 'enter');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  const stored = await page.evaluate(async () => [
    localStorage.length,
    sessionStorage.length,
    document.cookie,
    (await indexedDB.databases()).length,
  ]);
  expect(stored).toEqual([0, 0, '', 0]);
});

test('trims surrounding whitespace', async ({ page }) => {
  await openApp(page);
  await generateVia(page, '  https://example.com/  ', 'enter');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  expect((await decodeQR(page)).text).toBe('https://example.com/');
});

for (const value of ['', '   ']) {
  test(`whitespace-only input is treated as empty (${JSON.stringify(value)})`, async ({ page }) => {
    await openApp(page);
    await generateVia(page, 'before', 'enter');
    await expect(page.locator('#qr-canvas')).toBeVisible();
    await generateVia(page, value, 'click');
    await expect(page.locator('#qr-canvas')).toBeHidden();
    await expect(page.locator('#qr-status')).toHaveText('');
    await expect(page.locator('#qr-text')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#qr-text')).toHaveAttribute('aria-describedby', /qr-text-error/);
    await expect(page.locator('#qr-text-error')).toBeVisible();
    await expect(page.locator('#qr-text-error')).toContainText('URL またはテキストを入力してください。');
  });
}

test('fixing the input clears the error state', async ({ page }) => {
  await openApp(page);
  await generateVia(page, '', 'click');
  await expect(page.locator('#qr-text')).toHaveAttribute('aria-invalid', 'true');
  await generateVia(page, 'fixed', 'enter');
  await expect(page.locator('#qr-text')).toHaveAttribute('aria-invalid', 'false');
  await expect(page.locator('#qr-text')).not.toHaveAttribute('aria-describedby', /qr-text-error/);
  await expect(page.locator('#qr-text-error')).toBeHidden();
  expect((await decodeQR(page)).text).toBe('fixed');
});

test('overflow clears previous QR and recovers', async ({ page }) => {
  await openApp(page);
  await generateVia(page, 'first', 'enter');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  await generateVia(page, 'あ'.repeat(3000), 'enter');
  await expect(page.locator('#qr-canvas')).toBeHidden();
  await expect(page.locator('#qr-status')).toHaveText(TOO_LONG);
  await generateVia(page, 'second', 'enter');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  expect((await decodeQR(page)).text).toBe('second');
  await expect(page.locator('#qr-status')).toHaveText(SUCCESS);
});

test('regenerating replaces the previous QR', async ({ page }) => {
  await openApp(page);
  await generateVia(page, 'A', 'enter');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  await generateVia(page, 'B', 'enter');
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect.poll(async () => (await decodeQR(page)).text).toBe('B');
});

test('QR stays black on white in dark mode', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  await generateVia(page, 'dark', 'enter');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  expect((await decodeQR(page)).text).toBe('dark');
  const corner = await page.evaluate(() =>
    Array.from(document.querySelector('#qr-canvas').getContext('2d').getImageData(0, 0, 1, 1).data),
  );
  expect(corner).toEqual([255, 255, 255, 255]);
});

test('no CSP violations while generating', async ({ page }) => {
  await openApp(page);
  await generateVia(page, '𠮷野家で🍣', 'enter');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  expect(await getViolations(page)).toEqual([]);
});

const DENSE_INPUTS = {
  '500 kana': 'あ'.repeat(500),
  '800-char URL': `https://example.com/?q=${'a'.repeat(800)}`,
};
for (const deviceScaleFactor of [1, 2]) {
  for (const [label, text] of Object.entries(DENSE_INPUTS)) {
    test(`dense QR (${label}) is scannable as displayed at DPR ${deviceScaleFactor}`, async ({ browser }) => {
      const context = await browser.newContext({ deviceScaleFactor, viewport: { width: 1280, height: 900 } });
      const page = await context.newPage();
      try {
        await openApp(page);
        await generateVia(page, text, 'enter');
        await expect(page.locator('#qr-canvas')).toBeVisible();
        expect(await decodeDisplayedQR(page)).toBe(text);
      } finally {
        await context.close();
      }
    });
  }
}

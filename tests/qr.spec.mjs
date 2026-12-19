import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';
import { decodeQR, decodeDisplayedQR, generateVia } from './helpers/qr.mjs';

const QR = './qr';
const SUCCESS = 'QR コードを作りました。';
const TOO_LONG = '⚠ テキストが長すぎるため、QR コードを作れません。';

for (const text of ['https://kozotools.github.io/kozo-tools/', 'こんにちは、世界', '𠮷野家で🍣']) {
  test(`round-trips ${text}`, async ({ page }) => {
    await openApp(page, QR);
    await generateVia(page, text, 'enter');
    await expect(page.locator('#qr-canvas')).toBeVisible();
    const { text: decoded, bytes } = await decodeQR(page);
    expect(decoded).toBe(text);
    expect(bytes.slice(0, 3)).not.toEqual([0xef, 0xbb, 0xbf]);
    await expect(page.locator('#qr-status')).toHaveText('');
  });
}

test('draws while typing, with no button, and does not navigate', async ({ page }) => {
  await openApp(page, QR);
  const url = page.url();
  await expect(page.getByRole('button')).toHaveCount(0);
  await page.locator('#qr-text').pressSequentially('abc');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  expect((await decodeQR(page)).text).toBe('abc');
  await page.locator('#qr-text').press('Enter');
  expect(page.url()).toBe(url);
});

test('announces the result only when the input is committed', async ({ page }) => {
  await openApp(page, QR);
  await generateVia(page, 'abc');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  await page.waitForTimeout(700);
  await expect(page.locator('#qr-announce')).toHaveText('');
  await page.locator('#qr-text').press('Enter');
  await expect(page.locator('#qr-announce')).toHaveText(SUCCESS);
  await page.locator('#qr-text').pressSequentially('d');
  await expect(page.locator('#qr-announce')).toHaveText('');
});

test('input never appears in any request', async ({ page }) => {
  const { requests } = await openApp(page, QR);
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
  await openApp(page, QR);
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
  await openApp(page, QR);
  await generateVia(page, '  https://example.com/  ', 'enter');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  expect((await decodeQR(page)).text).toBe('https://example.com/');
});

for (const value of ['', '   ']) {
  test(`empty or whitespace-only input shows nothing and no error (${JSON.stringify(value)})`, async ({ page }) => {
    await openApp(page, QR);
    await generateVia(page, 'before');
    await expect(page.locator('#qr-canvas')).toBeVisible();
    await generateVia(page, value, 'enter');
    await expect(page.locator('#qr-canvas')).toBeHidden();
    await expect(page.locator('#qr-status')).toHaveText('');
    await expect(page.locator('#qr-text')).toHaveAttribute('aria-invalid', 'false');
  });
}

test('overflow clears previous QR, shows an input error and recovers', async ({ page }) => {
  await openApp(page, QR);
  await generateVia(page, 'first');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  await generateVia(page, 'あ'.repeat(3000));
  await expect(page.locator('#qr-canvas')).toBeHidden();
  await expect(page.locator('#qr-status')).toHaveText(TOO_LONG);
  await expect(page.locator('#qr-status')).toBeVisible();
  await expect(page.locator('#qr-text')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#qr-text')).toHaveAttribute('aria-describedby', 'qr-status');
  await generateVia(page, 'second');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  expect((await decodeQR(page)).text).toBe('second');
  await expect(page.locator('#qr-status')).toHaveText('');
  await expect(page.locator('#qr-text')).toHaveAttribute('aria-invalid', 'false');
});

test('regenerating replaces the previous QR', async ({ page }) => {
  await openApp(page, QR);
  await generateVia(page, 'A');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  await generateVia(page, 'B');
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect.poll(async () => (await decodeQR(page)).text).toBe('B');
});

test('stays light with a black-on-white QR when the system prefers dark', async ({ page }) => {
  await openApp(page, QR);
  // ページの配色は、システムの設定がダークでもライトのときから変わらない（色の値はトークンの調整で変わる）。
  const scheme = () => page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return { colorScheme: style.colorScheme, background: style.backgroundColor };
  });
  const light = await scheme();
  expect(light.colorScheme).toBe('light');
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await scheme()).toEqual(light);
  await generateVia(page, 'dark');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  expect((await decodeQR(page)).text).toBe('dark');
  const corner = await page.evaluate(() =>
    Array.from(document.querySelector('#qr-canvas').getContext('2d').getImageData(0, 0, 1, 1).data),
  );
  expect(corner).toEqual([255, 255, 255, 255]);
});

test('no CSP violations while generating', async ({ page }) => {
  await openApp(page, QR);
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
        await openApp(page, QR);
        await generateVia(page, text);
        await expect(page.locator('#qr-canvas')).toBeVisible();
        expect(await decodeDisplayedQR(page)).toBe(text);
      } finally {
        await context.close();
      }
    });
  }
}

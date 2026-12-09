import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';

const PAGE = './svg.html';
const SQUARE = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#049dbf"/></svg>';
const SQUARE_URL =
  'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2240%22 height=%2220%22%3E%3Crect width=%2240%22 height=%2220%22 fill=%22%23049dbf%22/%3E%3C/svg%3E';

/** 入力欄に SVG を入れて変換する。 */
async function convert(page, text, via = 'click') {
  await page.locator('#svg-input').fill(text);
  if (via === 'shortcut') {
    await page.locator('#svg-input').press('ControlOrMeta+Enter');
  } else {
    await page.getByRole('button', { name: '変換', exact: true }).click();
  }
}

/** プレビューの画像の大きさ（読み込めていなければ 0）。 */
function previewSize(page) {
  return page.locator('#svg-preview').evaluate((img) => ({ width: img.naturalWidth, height: img.naturalHeight }));
}

test('shows the tool with fixed copy and navigation', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page).toHaveTitle('SVG KOZO - Kozo Tools');
  await expect(page.getByLabel('SVG', { exact: true })).toBeVisible();
  await expect(page.getByText('入力内容はこの端末の中だけで処理され、どこにも送信されません。')).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'ツール' });
  await expect(nav.getByRole('link', { name: 'SVG KOZO' })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('link', { name: 'DIFF KOZO' }).click();
  await expect(page).toHaveTitle('DIFF KOZO - Kozo Tools');
  await page.getByRole('navigation', { name: 'ツール' }).getByRole('link', { name: 'SVG KOZO' }).click();
  await expect(page).toHaveTitle('SVG KOZO - Kozo Tools');
});

test('converts to a URL-encoded Data URL and shows the preview', async ({ page }) => {
  await openApp(page, PAGE);
  await convert(page, `\n  ${SQUARE}\n\n`);
  await expect(page.locator('#svg-result')).toHaveValue(SQUARE_URL);
  await expect(page.locator('#svg-status')).toHaveText(`変換しました（${SQUARE_URL.length} 文字）。`);
  await expect(page.locator('#svg-preview')).toBeVisible();
  await expect(page.locator('#svg-preview')).toHaveAttribute('src', SQUARE_URL);
  expect(await previewSize(page)).toEqual({ width: 40, height: 20 });
  expect(page.url()).toMatch(/svg\.html$/);
});

test('keeps Japanese text, # and % readable in the preview', async ({ page }) => {
  await openApp(page, PAGE);
  // # や改行をそのまま残すと、プレビューの画像が途中で切れて読み込めない。
  await convert(page, '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="10">\n<style>\n.a { fill: #c00 } /* 100% */\n</style>\n<text class="a" y="9">あ😀</text></svg>');
  await expect(page.locator('#svg-result')).toHaveValue(/%23c00.*100%25.*%E3%81%82%F0%9F%98%80/);
  await expect(page.locator('#svg-result')).toHaveValue(/%0A/);
  await expect(page.locator('#svg-preview')).toBeVisible();
  expect(await previewSize(page)).toEqual({ width: 30, height: 10 });
});

test('Base64 and CSS output', async ({ page }) => {
  await openApp(page, PAGE);
  await page.getByLabel('エンコード').selectOption('base64');
  await page.getByLabel('形式').selectOption('css');
  await convert(page, '<svg xmlns="http://www.w3.org/2000/svg"/>', 'shortcut');
  const base64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
  await expect(page.locator('#svg-result')).toHaveValue(`url("data:image/svg+xml;base64,${base64}")`);
  await expect(page.locator('#svg-preview')).toHaveAttribute('src', `data:image/svg+xml;base64,${base64}`);
});

test('changing options re-renders the shown result without re-reading the input or moving focus', async ({ page }) => {
  await openApp(page, PAGE);
  await convert(page, SQUARE);
  await expect(page.locator('#svg-result')).toHaveValue(SQUARE_URL);
  await page.locator('#svg-input').fill('<svg xmlns="http://www.w3.org/2000/svg"/>');
  await page.getByLabel('形式').focus();
  await page.getByLabel('形式').selectOption('css');
  await expect(page.locator('#svg-result')).toHaveValue(`url("${SQUARE_URL}")`);
  await expect(page.getByLabel('形式')).toBeFocused();
  await page.getByLabel('エンコード').focus();
  await page.getByLabel('エンコード').selectOption('base64');
  await expect(page.locator('#svg-result')).toHaveValue(`url("data:image/svg+xml;base64,${Buffer.from(SQUARE).toString('base64')}")`);
  await expect(page.getByLabel('エンコード')).toBeFocused();
  await expect(page.locator('#svg-status')).toHaveText(/^変換しました（\d+ 文字）。$/);
});

test('warns when the result cannot be shown as an image', async ({ page }) => {
  await openApp(page, PAGE);
  await convert(page, '<svg xmlns="http://www.w3.org/2000/svg"><rect</svg>');
  await expect(page.locator('#svg-status')).toContainText('画像として表示できませんでした');
  await expect(page.locator('#svg-status')).toHaveAttribute('data-state', 'warning');
  await expect(page.locator('#svg-result')).toHaveValue(/^data:image\/svg\+xml,/);
  await expect(page.locator('.svg-preview')).toBeHidden();
  // 次に正しい SVG を変換すると、警告は消えてプレビューが出る。
  await convert(page, SQUARE);
  await expect(page.locator('#svg-status')).not.toHaveAttribute('data-state');
  await expect(page.locator('#svg-preview')).toBeVisible();
});

test('empty input shows the required message', async ({ page }) => {
  await openApp(page, PAGE);
  await page.getByRole('button', { name: '変換', exact: true }).click();
  await expect(page.locator('#svg-input-error')).toBeVisible();
  await expect(page.locator('#svg-input')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#svg-input')).toHaveAttribute('aria-describedby', /svg-input-error/);
  await expect(page.locator('.json-result')).toBeHidden();
});

test('whitespace-only input is an input error that editing clears', async ({ page }) => {
  await openApp(page, PAGE);
  await convert(page, SQUARE);
  await convert(page, ' \n\t ');
  await expect(page.locator('#svg-status')).toHaveText('エラー: SVG を入力してください。');
  await expect(page.locator('#svg-input')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#svg-input')).toHaveAttribute('aria-describedby', /svg-status/);
  await expect(page.locator('#svg-input')).toBeFocused();
  await expect(page.locator('.json-result')).toBeHidden();
  await page.locator('#svg-input').pressSequentially('<');
  await expect(page.locator('#svg-status')).toHaveText('');
  await expect(page.locator('#svg-input')).toHaveAttribute('aria-invalid', 'false');
});

test('reads an SVG file on this device and converts it', async ({ page }) => {
  await openApp(page, PAGE);
  await page.getByLabel('ファイルから読み込む').setInputFiles({ name: 'square.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(`${SQUARE}\n`) });
  await expect(page.locator('#svg-input')).toHaveValue(`${SQUARE}\n`);
  await expect(page.locator('#svg-result')).toHaveValue(SQUARE_URL);
  // 選んだファイルは手放す。
  expect(await page.locator('#svg-file').evaluate((el) => el.files.length)).toBe(0);
});

test('Ctrl/Cmd+Enter does nothing while an IME is composing', async ({ page }) => {
  await openApp(page, PAGE);
  await page.locator('#svg-input').fill(SQUARE);
  await page.locator('#svg-input').evaluate((el) => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, isComposing: true, bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(200);
  await expect(page.locator('.json-result')).toBeHidden();
  await page.locator('#svg-input').press('ControlOrMeta+Enter');
  await expect(page.locator('#svg-result')).toHaveValue(SQUARE_URL);
});

test('the preview never runs scripts or loads anything', async ({ page, baseURL }) => {
  const { requests } = await openApp(page, PAGE);
  const external = new URL('kozo-probe.png', baseURL).href;
  await convert(
    page,
    `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" onload="top.__ran = 1"><script>top.__ran = 2</script><image href="${external}" width="10" height="10"/><rect width="10" height="10"/></svg>`,
  );
  await expect(page.locator('#svg-preview')).toBeVisible();
  await page.waitForTimeout(300);
  expect(requests.map((r) => r.url())).not.toContain(external);
  expect(await page.evaluate(() => window.__ran)).toBeUndefined();
  expect(await getViolations(page)).toEqual([]);
});

test('option labels are not bold and controls do not autofill', async ({ page }) => {
  await openApp(page, PAGE);
  for (const name of ['エンコード', '形式', 'ファイルから読み込む']) {
    const label = page.locator('.json-option', { hasText: name });
    expect(await label.evaluate((el) => getComputedStyle(el).fontWeight)).toBe('400');
  }
  const missing = await page.evaluate(() =>
    [...document.querySelectorAll('input, select, textarea')].filter((el) => el.getAttribute('autocomplete') !== 'off').map((el) => el.id),
  );
  expect(missing).toEqual([]);
});

test('copies the result to the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, PAGE);
  await convert(page, SQUARE);
  const copyButton = page.getByRole('button', { name: 'コピー', exact: true });
  await copyButton.click();
  await expect(page.locator('.copy-tip')).toHaveText('コピーしました');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(SQUARE_URL);
  // 結果が変わったら、コピー済みの表示は消える。
  await page.getByLabel('形式').selectOption('css');
  await expect(copyButton).not.toHaveAttribute('data-copied');
});

test('input never appears in any request, URL or storage', async ({ page }) => {
  const { requests } = await openApp(page, PAGE);
  const marker = 'kozo-secret-svg-5d2a';
  await convert(page, `<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><title>${marker}</title></svg>`);
  await expect(page.locator('#svg-preview')).toBeVisible();
  await page.waitForTimeout(300);
  for (const request of requests) {
    if (request.url().startsWith('data:')) continue;
    expect(request.url()).not.toContain(marker);
    expect(request.postData() ?? '').not.toContain(marker);
  }
  expect(page.url()).not.toContain(marker);
  const stored = await page.evaluate(async () => [
    localStorage.length,
    sessionStorage.length,
    document.cookie,
    (await indexedDB.databases()).length,
  ]);
  expect(stored).toEqual([0, 0, '', 0]);
  const entries = await page.evaluate(() => [...new FormData(document.querySelector('#svg-form')).entries()]);
  expect(entries).toEqual([]);
});

test('no CSP violations while converting, previewing and copying', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, PAGE);
  await convert(page, SQUARE);
  await page.getByRole('button', { name: 'コピー' }).click();
  await page.getByLabel('エンコード').selectOption('base64');
  await convert(page, '<svg><bad');
  await expect(page.locator('#svg-status')).toContainText('画像として表示できませんでした');
  expect(await getViolations(page)).toEqual([]);
});

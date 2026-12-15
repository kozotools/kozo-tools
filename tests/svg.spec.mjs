import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';
import { openControlled } from './helpers/service-worker.mjs';

const PAGE = './svg';
const SQUARE = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#049dbf"/></svg>';
const SQUARE_URL =
  'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2240%22 height=%2220%22%3E%3Crect width=%2240%22 height=%2220%22 fill=%22%23049dbf%22/%3E%3C/svg%3E';

/** 入力欄に SVG を入れる（入力に合わせて変換される）。 */
async function convert(page, text) {
  await page.locator('#svg-input').fill(text);
}

const choose = (page, group, name) => page.getByRole('group', { name: group }).getByRole('button', { name, exact: true });

/** プレビューの画像の大きさ（読み込めていなければ 0）。 */
function previewSize(page) {
  return page.locator('#svg-preview').evaluate((img) => ({ width: img.naturalWidth, height: img.naturalHeight }));
}

test('shows the tool with a link to the top page', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page).toHaveTitle('SVG - Kozo Tools');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('SVG');
  await expect(page.getByLabel('SVG', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '変換' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Kozo Tools' }).click();
  await expect(page).toHaveTitle('Kozo Tools');
});

test('the preview frame lines up with the SVG field, and the result with its bottom', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openApp(page, PAGE);
  const input = await page.locator('#svg-input').boundingBox();
  const frame = await page.locator('.svg-preview').boundingBox();
  const result = await page.locator('#svg-result').boundingBox();
  expect(Math.abs(frame.y - input.y)).toBeLessThan(1);
  expect(Math.abs(result.y + result.height - (input.y + input.height))).toBeLessThan(1);
});

test('converts to a URL-encoded Data URL and shows the preview', async ({ page }) => {
  await openApp(page, PAGE);
  await convert(page, `\n  ${SQUARE}\n\n`);
  await expect(page.locator('#svg-result')).toHaveValue(SQUARE_URL);
  await expect(page.locator('#svg-status')).toBeHidden();
  await expect(page.locator('#svg-preview')).toBeVisible();
  await expect(page.locator('#svg-preview')).toHaveAttribute('src', SQUARE_URL);
  expect(await previewSize(page)).toEqual({ width: 40, height: 20 });
  expect(page.url()).toMatch(/\/svg$/);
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
  await choose(page, 'エンコード', 'Base64').click();
  await choose(page, '形式', 'CSS').click();
  await convert(page, '<svg xmlns="http://www.w3.org/2000/svg"/>');
  const base64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
  await expect(page.locator('#svg-result')).toHaveValue(`url("data:image/svg+xml;base64,${base64}")`);
  await expect(page.locator('#svg-preview')).toHaveAttribute('src', `data:image/svg+xml;base64,${base64}`);
});

test('changing options re-renders without moving focus', async ({ page }) => {
  await openApp(page, PAGE);
  await convert(page, SQUARE);
  await expect(page.locator('#svg-result')).toHaveValue(SQUARE_URL);
  await choose(page, '形式', 'CSS').click();
  await expect(page.locator('#svg-result')).toHaveValue(`url("${SQUARE_URL}")`);
  await expect(choose(page, '形式', 'CSS')).toBeFocused();
  await choose(page, 'エンコード', 'Base64').click();
  await expect(page.locator('#svg-result')).toHaveValue(`url("data:image/svg+xml;base64,${Buffer.from(SQUARE).toString('base64')}")`);
  await expect(choose(page, 'エンコード', 'Base64')).toBeFocused();
});

test('announces the result only when the input is committed', async ({ page }) => {
  await openApp(page, PAGE);
  const announce = page.locator('#svg-announce');
  await convert(page, SQUARE);
  await page.waitForTimeout(700);
  await expect(announce).toHaveText('');
  await page.locator('#svg-input').blur();
  await expect(announce).toHaveText(`変換しました（${SQUARE_URL.length} 文字）。`);
});

test('warns when the result cannot be shown as an image', async ({ page }) => {
  await openApp(page, PAGE);
  await convert(page, '<svg xmlns="http://www.w3.org/2000/svg"><rect</svg>');
  await expect(page.locator('#svg-status')).toContainText('画像として表示できませんでした');
  await expect(page.locator('#svg-status')).toHaveAttribute('data-state', 'warning');
  await expect(page.locator('#svg-result')).toHaveValue(/^data:image\/svg\+xml,/);
  await expect(page.locator('#svg-preview')).toBeHidden();
  // 次に正しい SVG を変換すると、警告は消えてプレビューが出る。
  await convert(page, SQUARE);
  await expect(page.locator('#svg-status')).not.toHaveAttribute('data-state');
  await expect(page.locator('#svg-preview')).toBeVisible();
});

test('empty or whitespace-only input shows nothing and no error', async ({ page }) => {
  await openApp(page, PAGE);
  await convert(page, SQUARE);
  await expect(page.locator('#svg-result')).toHaveValue(SQUARE_URL);
  for (const text of ['', ' \n\t ']) {
    await convert(page, text);
    await expect(page.locator('#svg-result')).toHaveValue('');
    await expect(page.locator('#svg-preview')).toBeHidden();
    await expect(page.locator('#svg-status')).toBeHidden();
    await expect(page.locator('#svg-input')).not.toHaveAttribute('aria-invalid', 'true');
  }
});

test('reads an SVG file on this device and converts it', async ({ page }) => {
  await openApp(page, PAGE);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'ファイルを選ぶ' }).click();
  await (await chooser).setFiles({ name: 'square.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(`${SQUARE}\n`) });
  await expect(page.locator('#svg-input')).toHaveValue(`${SQUARE}\n`);
  await expect(page.locator('#svg-result')).toHaveValue(SQUARE_URL);
  // 選んだファイルは手放す。
  expect(await page.locator('#svg-file').evaluate((el) => el.files.length)).toBe(0);
});

test('a large input is converted once typing pauses', async ({ page }) => {
  await openApp(page, PAGE);
  const big = `<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><!-- ${'x'.repeat(50000)} --></svg>`;
  await page.locator('#svg-input').evaluate((el, text) => {
    el.value = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, big);
  expect(await page.locator('#svg-result').inputValue()).toBe('');
  await expect(page.locator('#svg-result')).toHaveValue(/^data:image\/svg\+xml,/);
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

test('controls do not autofill', async ({ page }) => {
  await openApp(page, PAGE);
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
  await choose(page, '形式', 'CSS').click();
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
  await choose(page, 'エンコード', 'Base64').click();
  await convert(page, '<svg><bad');
  await expect(page.locator('#svg-status')).toContainText('画像として表示できませんでした');
  expect(await getViolations(page)).toEqual([]);
});

test('works offline after visiting the top page', async ({ page, context, baseURL }) => {
  // トップだけを開いた後でも、プリキャッシュ済みの SVG ツールがオフラインで動くこと。
  // .html の URL は、オンラインでのサーバーと同じく SW が /svg へ転送する（クエリは引き継ぐ）。
  await openControlled(page);
  await context.setOffline(true);
  for (const [path, target] of [
    ['./svg.html', './svg'],
    ['./svg.html?x=1', './svg?x=1'],
    ['./svg', './svg'],
  ]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(new URL(target, baseURL).href);
    await expect(page, path).toHaveTitle('SVG - Kozo Tools');
  }
  await page.locator('#svg-input').fill('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>');
  await expect(page.locator('#svg-result')).toHaveValue('data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%224%22 height=%224%22/%3E');
  await expect(page.locator('#svg-preview')).toBeVisible();
});

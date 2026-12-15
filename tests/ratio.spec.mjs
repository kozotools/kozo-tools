import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';
import { openControlled } from './helpers/service-worker.mjs';

const PAGE = './ratio';

/** 結果の表を { 'golden long': '161.80', ... } で返す。 */
function results(page) {
  return page.evaluate(() =>
    Object.fromEntries([...document.querySelectorAll('[data-result]')].map((el) => [el.dataset.result, el.textContent])),
  );
}

const DEFAULT = {
  'golden long': '161.80',
  'silver long': '141.42',
  'golden short': '61.80',
  'silver short': '70.71',
};
const EMPTY = Object.fromEntries(Object.keys(DEFAULT).map((key) => [key, '—']));

/** 小数点以下の桁数を入れて確定する（change）。フォーカスは動かさない。 */
async function setDecimals(page, value) {
  const decimals = page.locator('#ratio-decimals');
  await decimals.fill(value);
  await decimals.dispatchEvent('change');
}

test('shows the tool and the default result', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page).toHaveTitle('Ratio - Kozo Tools');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ratio');
  await expect(page.getByLabel('長さ', { exact: true })).toHaveValue('100');
  await expect(page.getByLabel('小数点以下')).toHaveValue('2');
  await expect(page.getByLabel('小数点以下')).toHaveAccessibleDescription('桁');
  expect(await results(page)).toEqual(DEFAULT);
  // 表の見出しが結果のセルに結び付いている（行と列）。
  await expect(page.getByRole('columnheader', { name: '白銀比 1 : √2' })).toBeVisible();
  await expect(page.getByRole('rowheader', { name: '長辺', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Kozo Tools' }).click();
  await expect(page).toHaveTitle('Kozo Tools');
});

test('updates while typing, and accepts full-width digits', async ({ page }) => {
  await openApp(page, PAGE);
  const length = page.locator('#ratio-length');
  await length.fill('1');
  expect(await results(page)).toMatchObject({ 'golden long': '1.62', 'silver short': '0.71' });
  await length.fill('１２０．５');
  expect(await results(page)).toMatchObject({ 'golden long': '194.97', 'golden short': '74.47', 'silver long': '170.41' });
  await length.fill(' .5 ');
  expect(await results(page)).toMatchObject({ 'golden long': '0.81', 'golden short': '0.31' });
});

test('changing the number of decimals re-renders without moving focus', async ({ page }) => {
  await openApp(page, PAGE);
  const decimals = page.locator('#ratio-decimals');
  await decimals.focus();
  await setDecimals(page, '0');
  expect(await results(page)).toMatchObject({ 'golden long': '162', 'golden short': '62', 'silver short': '71' });
  await decimals.press('ArrowUp');
  expect(await results(page)).toMatchObject({ 'golden long': '161.8' });
  await setDecimals(page, '10');
  expect(await results(page)).toMatchObject({ 'golden long': '161.8033988750', 'silver short': '70.7106781187' });
  await expect(decimals).toBeFocused();
});

test('long inputs are computed exactly, not in floating point', async ({ page }) => {
  await openApp(page, PAGE);
  // (1532705.58558 * φ).toFixed(10) は 2479969.7322152508 になる（正しくは …507）。
  await page.locator('#ratio-length').fill('1532705.58558');
  await setDecimals(page, '10');
  expect(await results(page)).toMatchObject({ 'golden long': '2479969.7322152507' });
  await page.locator('#ratio-length').fill('123456789012345678901234567890');
  await setDecimals(page, '0');
  expect(await results(page)).toMatchObject({ 'golden long': '199757280763899870123370692655' });
});

test('shows an error for text that is not a number, and clears it when fixed', async ({ page }) => {
  await openApp(page, PAGE);
  const length = page.locator('#ratio-length');
  const error = page.locator('#ratio-length-error');
  await length.fill('1e3');
  // 入力中はエラーを出さない（:user-invalid）が、結果は消す。
  await expect(error).toBeHidden();
  await expect(length).toHaveAttribute('aria-invalid', 'false');
  expect(await results(page)).toEqual(EMPTY);
  await length.press('Enter');
  await expect(error).toBeVisible();
  await expect(error).toHaveText('⚠ 長さは 120 や 12.5 のように、数字と小数点で入力してください。');
  await expect(length).toHaveAttribute('aria-invalid', 'true');
  await expect(length).toHaveAttribute('aria-describedby', 'ratio-length-error');
  await expect(page.locator('#ratio-status')).toHaveText('長さ: 長さは 120 や 12.5 のように、数字と小数点で入力してください。');

  await length.fill('1000');
  await expect(error).toBeHidden();
  await expect(length).toHaveAttribute('aria-invalid', 'false');
  await expect(length).not.toHaveAttribute('aria-describedby');
  expect(await results(page)).toMatchObject({ 'golden long': '1618.03' });
});

test('an empty or whitespace-only value shows no result and no error', async ({ page }) => {
  await openApp(page, PAGE);
  const length = page.locator('#ratio-length');
  for (const value of ['', '   ']) {
    await length.fill(value);
    await length.blur();
    await expect(page.locator('#ratio-length-error'), JSON.stringify(value)).toBeHidden();
    await expect(length).toHaveAttribute('aria-invalid', 'false');
    expect(await results(page)).toEqual(EMPTY);
    await expect(page.locator('#ratio-figure')).toBeHidden();
  }
});

test('the number of decimals must be an integer from 0 to 10', async ({ page }) => {
  await openApp(page, PAGE);
  const decimals = page.locator('#ratio-decimals');
  for (const value of ['11', '-1', '1.5', '']) {
    await decimals.fill(value);
    await decimals.blur();
    await expect(page.locator('#ratio-decimals-error'), value).toBeVisible();
    await expect(decimals).toHaveAttribute('aria-invalid', 'true');
    expect(await results(page)).toEqual(EMPTY);
  }
  await expect(page.locator('#ratio-status')).toHaveText('小数点以下: 0〜10 の整数を入力してください。');
  await decimals.fill('3');
  await expect(decimals).toHaveAttribute('aria-invalid', 'false');
  expect(await results(page)).toMatchObject({ 'golden long': '161.803' });
});

test('a too long value shows its message', async ({ page }) => {
  await openApp(page, PAGE);
  const length = page.locator('#ratio-length');
  for (const [value, message] of [['1'.repeat(31), '数字は 30 個までにしてください。']]) {
    await length.fill(value);
    await length.blur();
    await expect(page.locator('#ratio-length-error'), JSON.stringify(value)).toHaveText(`⚠ ${message}`);
    await expect(page.locator('#ratio-length-error')).toBeVisible();
    await expect(length).toHaveAttribute('aria-invalid', 'true');
    expect(await results(page)).toEqual(EMPTY);
  }
  await length.fill('1'.repeat(30));
  expect(await results(page)).toMatchObject({ 'golden long': '179781554305543872022731870484.89' });
});

test('announces the result only when a value is committed', async ({ page }) => {
  await openApp(page, PAGE);
  const status = page.locator('#ratio-status');
  const statusText = () => status.evaluate((el) => el.textContent);
  await expect(status).toHaveRole('status');
  await page.waitForTimeout(700);
  expect(await statusText()).toBe('');
  await page.locator('#ratio-length').fill('10');
  await page.waitForTimeout(700);
  expect(await statusText()).toBe('');
  await page.locator('#ratio-length').press('Enter');
  const ten = '黄金比: 長辺 16.18、短辺 6.18。白銀比: 長辺 14.14、短辺 7.07。';
  await expect.poll(statusText).toBe(ten);
  // 同じ結果でも、もう一度読み上げられるよう文を変える（いったん空にしてから入れ直す）。
  await page.locator('#ratio-length').press('Enter');
  await expect.poll(statusText).toBe(`${ten} `);
  await setDecimals(page, '1');
  await expect.poll(statusText).toBe('黄金比: 長辺 16.2、短辺 6.2。白銀比: 長辺 14.1、短辺 7.1。');
});

test('typing after a commit cancels the pending announcement', async ({ page }) => {
  await openApp(page, PAGE);
  const length = page.locator('#ratio-length');
  await length.fill('10');
  await length.press('Enter');
  await length.press('End');
  await length.pressSequentially('1');
  expect(await results(page)).toMatchObject({ 'golden long': '163.42' });
  await page.waitForTimeout(700);
  expect(await page.locator('#ratio-status').evaluate((el) => el.textContent)).toBe('');
});

/** 図の見出しとラベル。 */
function figure(page) {
  return page.evaluate(() => {
    const el = document.getElementById('ratio-figure');
    const text = (selector) => el.querySelector(selector).textContent;
    return {
      hidden: el.hidden,
      caption: text('.ratio-figure__caption'),
      side: text('.ratio-rect__side'),
      bottom: text('.ratio-rect__bottom'),
      active: [...document.querySelectorAll('[data-result][data-active]')].map((b) => b.dataset.result),
    };
  });
}

test('each result is a button that shows its figure on hover', async ({ page }) => {
  await openApp(page, PAGE);
  // 最初は黄金比の長辺を示す。
  expect(await figure(page)).toMatchObject({ hidden: false, caption: '黄金比・長辺', side: '100', bottom: '161.80', active: ['golden long'] });
  await expect(page.getByRole('button', { name: '141.42' })).toBeEnabled();
  // 操作できることは点線の下線で示す。
  await expect(page.locator('[data-result="silver long"]')).toHaveCSS('text-decoration-style', 'dotted');
  await expect(page.locator('[data-result="golden long"]')).toHaveCSS('text-decoration-style', 'solid');

  await page.locator('[data-result="silver long"]').hover();
  expect(await figure(page)).toMatchObject({ caption: '白銀比・長辺', side: '100', bottom: '141.42', active: ['silver long'] });
  // 長方形は比のとおりの形（長辺が横）。
  const box = await page.locator('.ratio-rect__shape').boundingBox();
  expect(box.width / box.height).toBeCloseTo(Math.SQRT2, 1);

  await page.locator('[data-result="golden short"]').hover();
  expect(await figure(page)).toMatchObject({ caption: '黄金比・短辺', side: '61.80', bottom: '100', active: ['golden short'] });
  const golden = await page.locator('.ratio-rect__shape').boundingBox();
  expect(golden.width / golden.height).toBeCloseTo((1 + Math.sqrt(5)) / 2, 1);
});

test('keyboard focus also shows the figure, and it follows new input', async ({ page }) => {
  await openApp(page, PAGE);
  await page.locator('#ratio-decimals').focus();
  // 長さ → 桁数 → 表の数値（行ごと）。
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-result="silver short"]')).toBeFocused();
  expect(await figure(page)).toMatchObject({ caption: '白銀比・短辺', side: '70.71', bottom: '100', active: ['silver short'] });
  await page.locator('#ratio-length').fill('１２０．５');
  expect(await figure(page)).toMatchObject({ caption: '白銀比・短辺', side: '85.21', bottom: '120.5' });
});

test('an invalid length hides the figure and disables the results', async ({ page }) => {
  await openApp(page, PAGE);
  await page.locator('#ratio-length').fill('abc');
  await expect(page.locator('#ratio-figure')).toBeHidden();
  await expect(page.locator('[data-result="golden long"]')).toBeDisabled();
  await page.locator('#ratio-length').fill('10');
  await expect(page.locator('#ratio-figure')).toBeVisible();
  expect(await figure(page)).toMatchObject({ caption: '黄金比・長辺', side: '10', bottom: '16.18' });
});

test('clicking a result copies it, and a new value clears the confirmation', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, PAGE);
  const button = page.locator('[data-result="silver short"]');
  const tip = button.locator('+ .copy-tip');
  // 名前は数値のまま。押すとコピーすることは説明として伝える。
  await expect(button).toHaveAccessibleName('70.71');
  await expect(button).toHaveAccessibleDescription('押すとコピーします。');
  await button.click();
  await expect(tip).toHaveText('コピーしました');
  await expect(tip).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('70.71');
  // 押すと図も示す。
  expect(await figure(page)).toMatchObject({ caption: '白銀比・短辺', active: ['silver short'] });
  // キーボードでも押せる。
  await page.locator('[data-result="golden long"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-result="golden long"] + .copy-tip')).toHaveText('コピーしました');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('161.80');
  // 「コピーしました」はクリップボードにある値の 1 つだけに示す。
  await expect(tip).toHaveText('');
  // 値が変わったら、コピー済みに見せない（クリップボードは古い値のまま）。
  await page.locator('#ratio-length').fill('10');
  await expect(page.locator('[data-result="golden long"]')).not.toHaveAttribute('data-copied');
  await expect(page.locator('[data-result="golden long"] + .copy-tip')).toHaveText('');
});

test('a failed copy says so', async ({ page }) => {
  await openApp(page, PAGE);
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('denied'));
  });
  await page.locator('[data-result="golden short"]').click();
  await expect(page.locator('[data-result="golden short"] + .copy-tip')).toHaveText('コピーできませんでした');
});

test('controls do not autofill and the form carries no input', async ({ page }) => {
  await openApp(page, PAGE);
  const missing = await page.evaluate(() =>
    [...document.querySelectorAll('input, select, textarea')].filter((el) => el.getAttribute('autocomplete') !== 'off').map((el) => el.id),
  );
  expect(missing).toEqual([]);
  const entries = await page.evaluate(() => [...new FormData(document.querySelector('#ratio-form')).entries()]);
  expect(entries).toEqual([]);
});

test('input never appears in any request, URL or storage, and Enter submits nothing', async ({ page }) => {
  const { requests } = await openApp(page, PAGE);
  const marker = '9876543.21';
  const length = page.locator('#ratio-length');
  await length.fill(marker);
  await length.press('Enter');
  await setDecimals(page, '5');
  expect(await results(page)).toMatchObject({ 'golden long': '15980582.60514' });
  await page.waitForTimeout(300);
  for (const request of requests) {
    expect(decodeURIComponent(request.url())).not.toContain(marker);
    expect(request.postData() ?? '').not.toContain(marker);
  }
  expect(page.url()).toMatch(/\/ratio$/);
  const stored = await page.evaluate(async () => [
    localStorage.length,
    sessionStorage.length,
    document.cookie,
    (await indexedDB.databases()).length,
  ]);
  expect(stored).toEqual([0, 0, '', 0]);
  // Enter による暗黙の送信は取り消すので、form-action 'none' の違反も起きない。
  expect(await getViolations(page)).toEqual([]);
});

test('works offline after visiting the top page', async ({ page, context, baseURL }) => {
  // トップだけを開いた後でも、プリキャッシュ済みの Ratio ツールがオフラインで動くこと。
  // .html の URL は、オンラインでのサーバーと同じく SW が /ratio へ転送する（クエリは引き継ぐ）。
  await openControlled(page);
  await context.setOffline(true);
  for (const [path, target] of [
    ['./ratio.html', './ratio'],
    ['./ratio.html?x=1', './ratio?x=1'],
    ['./ratio', './ratio'],
  ]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(new URL(target, baseURL).href);
    await expect(page, path).toHaveTitle('Ratio - Kozo Tools');
  }
  await page.locator('#ratio-length').fill('10');
  await expect(page.locator('[data-result="golden long"]')).toHaveText('16.18');
});

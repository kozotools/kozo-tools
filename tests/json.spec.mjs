import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';
import { openControlled } from './helpers/service-worker.mjs';

const PAGE = './json';

/** 入力欄に JSON を入れる（入力に合わせて整形される）。 */
async function format(page, text) {
  await page.locator('#json-input').fill(text);
}

const indent = (page, name) => page.getByRole('group', { name: 'インデント' }).getByRole('button', { name, exact: true });

test('shows the tool with a link to the top page', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page).toHaveTitle('JSON - Kozo Tools');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('JSON');
  await expect(page.getByLabel('JSON', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '整形' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Kozo Tools' }).click();
  await expect(page).toHaveTitle('Kozo Tools');
});

test('formats and sorts keys by default while typing', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page.locator('#json-result')).toHaveValue('');
  await format(page, '{"b":1,"a":{"d":[3,1],"c":"あ"}}');
  await expect(page.locator('#json-result')).toHaveValue('{\n  "a": {\n    "c": "あ",\n    "d": [\n      3,\n      1\n    ]\n  },\n  "b": 1\n}');
  await expect(page.locator('#json-status')).toHaveText('');
  expect(page.url()).toMatch(/\/json$/);
});

test('changing options re-formats the shown result', async ({ page }) => {
  await openApp(page, PAGE);
  await format(page, '{"b":1,"a":2}');
  await expect(page.locator('#json-result')).toHaveValue('{\n  "a": 2,\n  "b": 1\n}');
  await page.getByLabel('キーを並べ替え').uncheck();
  await expect(page.locator('#json-result')).toHaveValue('{\n  "b": 1,\n  "a": 2\n}');
  await indent(page, '1 行').click();
  await expect(indent(page, '1 行')).toHaveAttribute('aria-pressed', 'true');
  await expect(indent(page, '2')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#json-result')).toHaveValue('{"b":1,"a":2}');
  await indent(page, 'タブ').click();
  await expect(page.locator('#json-result')).toHaveValue('{\n\t"b": 1,\n\t"a": 2\n}');
  await indent(page, '4').click();
  await expect(page.locator('#json-result')).toHaveValue('{\n    "b": 1,\n    "a": 2\n}');
  await expect(indent(page, '4')).toBeFocused();
});

test('keeps large numbers and warns about duplicate keys', async ({ page }) => {
  await openApp(page, PAGE);
  await indent(page, '1 行').click();
  await format(page, '{"id":12345678901234567890,"price":1.50,"id":2}');
  await expect(page.locator('#json-result')).toHaveValue('{"id":12345678901234567890,"id":2,"price":1.50}');
  await expect(page.locator('#json-status')).toContainText('重複したキーがあります（"id"）');
  await expect(page.locator('#json-status')).toHaveAttribute('data-state', 'warning');
  await expect(page.locator('#json-input')).toHaveAttribute('aria-invalid', 'false');
});

test('shows the syntax error position and selects it on request', async ({ page }) => {
  await openApp(page, PAGE);
  await format(page, '{"ok":true}');
  await expect(page.locator('#json-result')).not.toHaveValue('');
  await format(page, '{\n  "a": 1,\n  "b": [1, 2,]\n}');
  await expect(page.locator('#json-result')).toHaveValue('');
  await expect(page.locator('#json-status')).toHaveText('⚠ 3 行 13 列目: 最後の要素の後ろにカンマは書けません。');
  await expect(page.locator('#json-status')).toHaveAttribute('data-state', 'error');
  const input = page.locator('#json-input');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(input).toHaveAttribute('aria-describedby', 'json-status');

  await page.getByRole('button', { name: 'エラーの位置へ' }).click();
  await expect(input).toBeFocused();
  expect(await input.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(',');

  await input.press('Backspace');
  await expect(input).toHaveAttribute('aria-invalid', 'false');
  await expect(input).not.toHaveAttribute('aria-describedby');
  await expect(page.locator('#json-status')).toHaveText('');
  await expect(page.getByRole('button', { name: 'エラーの位置へ' })).toBeHidden();
  await expect(page.locator('#json-result')).toHaveValue('{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ]\n}');
});

test('empty or whitespace-only input shows nothing and no error', async ({ page }) => {
  await openApp(page, PAGE);
  await format(page, '[1]');
  await expect(page.locator('#json-result')).toHaveValue('[\n  1\n]');
  for (const text of ['', '  \n ']) {
    await format(page, text);
    await expect(page.locator('#json-result')).toHaveValue('');
    await expect(page.locator('#json-input')).toHaveAttribute('aria-invalid', 'false');
    await expect(page.locator('#json-status')).toBeHidden();
  }
});

test('very deep nesting is reported as an input error', async ({ page }) => {
  await openApp(page, PAGE);
  await page.locator('#json-input').evaluate((el) => {
    el.value = '['.repeat(200000) + ']'.repeat(200000);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page.locator('#json-status')).toHaveText('⚠ 1 行 1001 列目: 入れ子が深すぎます（1000 段まで）。');
  await expect(page.locator('#json-input')).toHaveAttribute('aria-invalid', 'true');
  await format(page, '[1]');
  await expect(page.locator('#json-result')).toHaveValue('[\n  1\n]');
  await expect(page.locator('#json-input')).toHaveAttribute('aria-invalid', 'false');
});

test('a large input is formatted once typing pauses', async ({ page }) => {
  await openApp(page, PAGE);
  const big = JSON.stringify(Array.from({ length: 5000 }, (_, i) => ({ i })));
  await page.locator('#json-input').evaluate((el, text) => {
    el.value = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, big);
  // 大きな入力は入力が止まってから計算する（その場では結果が変わらない）。
  expect(await page.locator('#json-result').inputValue()).toBe('');
  await expect(page.locator('#json-result')).toHaveValue(/^\[\n  \{\n    "i": 0\n  \},/);
});

test('scrolls a long input to the error', async ({ page }) => {
  await openApp(page, PAGE);
  const lines = Array.from({ length: 600 }, (_, i) => `  "k${i}": ${i},`);
  await format(page, `{\n${lines.join('\n')}\n}`);
  await expect(page.locator('#json-status')).toHaveText(/^⚠ 601 行 14 列目/);
  await page.getByRole('button', { name: 'エラーの位置へ' }).click();
  const visible = await page.locator('#json-input').evaluate((el) => {
    const lineHeight = Number.parseFloat(getComputedStyle(el).lineHeight);
    const top = 600 * lineHeight;
    return el.scrollTop > 0 && top >= el.scrollTop && top + lineHeight <= el.scrollTop + el.clientHeight;
  });
  expect(visible).toBe(true);
});

test('announces the result only when the input is committed', async ({ page }) => {
  await openApp(page, PAGE);
  const announce = page.locator('#json-announce');
  await format(page, '{"b":1}');
  await page.waitForTimeout(700);
  await expect(announce).toHaveText('');
  await page.locator('#json-input').blur();
  await expect(announce).toHaveText('整形し、キーを並べ替えました。');
  await page.locator('#json-input').fill('{"b":');
  await expect(announce).toHaveText('');
  await page.locator('#json-input').blur();
  await expect(announce).toHaveText('⚠ 1 行 1 列目: { が閉じられていません。');
});

test('changing options re-renders the shown result without re-parsing or moving focus', async ({ page }) => {
  await openApp(page, PAGE);
  await format(page, '{"b":1,"a":2}');
  await expect(page.locator('#json-result')).toHaveValue('{\n  "a": 2,\n  "b": 1\n}');
  await page.getByLabel('キーを並べ替え').focus();
  await page.getByLabel('キーを並べ替え').press('Space');
  await expect(page.locator('#json-result')).toHaveValue('{\n  "b": 1,\n  "a": 2\n}');
  await expect(page.getByLabel('キーを並べ替え')).toBeFocused();
});

test('the indent buttons keep their widths whichever is selected', async ({ page }) => {
  await openApp(page, PAGE);
  const group = page.getByRole('group', { name: 'インデント' });
  // 選ばれたボタンは太字になるが、どのボタンにも通常と太字の両方の幅を先に取っておく。
  const widths = () => group.locator('button').evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().width));
  const first = await widths();
  for (const name of ['4', 'タブ', '1 行', '2']) {
    await indent(page, name).click();
    await expect(indent(page, name)).toHaveAttribute('aria-pressed', 'true');
    expect(await widths()).toEqual(first);
  }
  // 幅を取るための文字は読み上げない。
  await expect(indent(page, 'タブ')).toHaveAccessibleName('タブ');
});

test('controls do not autofill', async ({ page }) => {
  await openApp(page, PAGE);
  const missing = await page.evaluate(() =>
    [...document.querySelectorAll('input, select, textarea')].filter((el) => el.getAttribute('autocomplete') !== 'off').map((el) => el.id),
  );
  expect(missing).toEqual([]);
});

test('input and result sit side by side on a wide screen and stack on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openApp(page, PAGE);
  const input = await page.locator('#json-input').boundingBox();
  const result = await page.locator('#json-result').boundingBox();
  expect(Math.abs(input.y - result.y)).toBeLessThan(1);
  expect(Math.abs(input.height - result.height)).toBeLessThan(1);
  expect(result.x).toBeGreaterThan(input.x + input.width);

  await page.setViewportSize({ width: 375, height: 800 });
  const small = await page.locator('#json-input').boundingBox();
  const below = await page.locator('#json-result').boundingBox();
  expect(below.y).toBeGreaterThan(small.y + small.height);
});

test('on a phone, the input grows with its content up to a limit', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openApp(page, PAGE);
  const input = page.locator('#json-input');
  const height = () => input.evaluate((el) => el.getBoundingClientRect().height);
  const start = await height();
  await format(page, Array.from({ length: 12 }, (_, i) => `${i}`).join('\n'));
  const grown = await height();
  expect(grown).toBeGreaterThan(start);
  await format(page, Array.from({ length: 200 }, (_, i) => `${i}`).join('\n'));
  const capped = await height();
  expect(capped).toBeGreaterThan(grown);
  expect(capped).toBeLessThanOrEqual(800 * 0.6 + 1);
});

test('copies the result to the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, PAGE);
  await format(page, '{"b":1,"a":2}');
  await page.getByRole('button', { name: 'コピー' }).click();
  await expect(page.locator('.copy-tip')).toHaveText('コピーしました');
  await expect(page.getByRole('button', { name: 'コピー', exact: true })).toHaveAttribute('data-copied', '');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('{\n  "a": 2,\n  "b": 1\n}');
});

test('input never appears in any request, URL or storage', async ({ page }) => {
  const { requests } = await openApp(page, PAGE);
  const marker = 'kozo-secret-json-9c1e';
  await format(page, `{"secret":"${marker}"}`);
  await expect(page.locator('#json-result')).toHaveValue(new RegExp(marker));
  await page.locator('#json-input').blur();
  await page.waitForTimeout(300);
  for (const request of requests) {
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
  const entries = await page.evaluate(() => [...new FormData(document.querySelector('#json-form')).entries()]);
  expect(entries).toEqual([]);
});

test('no CSP violations while formatting and copying', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, PAGE);
  await format(page, '{"a":[1,2,3]}');
  await page.getByRole('button', { name: 'コピー' }).click();
  await format(page, '{bad');
  expect(await getViolations(page)).toEqual([]);
});

test('re-rendering the result clears the copied state', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, PAGE);
  await format(page, '{"b":1,"a":2}');
  const copyButton = page.getByRole('button', { name: 'コピー', exact: true });
  await copyButton.click();
  await expect(copyButton).toHaveAttribute('data-copied', '');
  await indent(page, '1 行').click();
  await expect(copyButton).not.toHaveAttribute('data-copied');
  await expect(page.locator('.copy-tip')).toHaveText('');
});

test('copy falls back to click where Invoker Commands are unsupported', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    delete window.CommandEvent;
  });
  await openApp(page, PAGE);
  await format(page, '[1]');
  await page.getByRole('button', { name: 'コピー' }).click();
  await expect(page.locator('.copy-tip')).toHaveText('コピーしました');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('[\n  1\n]');
});

test('works offline after visiting the top page', async ({ page, context, baseURL }) => {
  // トップだけを開いた後でも、プリキャッシュ済みの JSON ツールがオフラインで動くこと。
  // .html の URL は、オンラインでのサーバーと同じく SW が /json へ転送する（クエリは引き継ぐ）。
  await openControlled(page);
  await context.setOffline(true);
  for (const [path, target] of [
    ['./json.html', './json'],
    ['./json.html?x=1', './json?x=1'],
    ['./json', './json'],
  ]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(new URL(target, baseURL).href);
    await expect(page, path).toHaveTitle('JSON - Kozo Tools');
  }
  await page.locator('#json-input').fill('{"b":1,"a":2}');
  await expect(page.locator('#json-result')).toHaveValue('{\n  "a": 2,\n  "b": 1\n}');
});

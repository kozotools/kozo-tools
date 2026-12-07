import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';

const PAGE = './json.html';

/** 入力欄に JSON を入れて整形する。 */
async function format(page, text, via = 'click') {
  await page.locator('#json-input').fill(text);
  if (via === 'shortcut') {
    await page.locator('#json-input').press('ControlOrMeta+Enter');
  } else {
    await page.getByRole('button', { name: '整形', exact: true }).click();
  }
}

test('shows the tool with fixed copy and navigation', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page).toHaveTitle('JSON KOZO - Kozo Tools');
  await expect(page.getByLabel('JSON', { exact: true })).toBeVisible();
  await expect(page.getByText('入力内容はこの端末の中だけで処理され、どこにも送信されません。')).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'ツール' });
  await expect(nav.getByRole('link', { name: 'JSON KOZO' })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('link', { name: 'QR KOZO' }).click();
  await expect(page).toHaveTitle('QR KOZO - Kozo Tools');
  await page.getByRole('navigation', { name: 'ツール' }).getByRole('link', { name: 'JSON KOZO' }).click();
  await expect(page).toHaveTitle('JSON KOZO - Kozo Tools');
});

test('formats and sorts keys by default', async ({ page }) => {
  await openApp(page, PAGE);
  await format(page, '{"b":1,"a":{"d":[3,1],"c":"あ"}}');
  await expect(page.locator('#json-result')).toBeVisible();
  await expect(page.locator('#json-result')).toHaveValue('{\n  "a": {\n    "c": "あ",\n    "d": [\n      3,\n      1\n    ]\n  },\n  "b": 1\n}');
  await expect(page.locator('#json-status')).toHaveText('整形し、キーを並べ替えました。');
  expect(page.url()).toMatch(/json\.html$/);
});

test('changing options re-formats the shown result', async ({ page }) => {
  await openApp(page, PAGE);
  await format(page, '{"b":1,"a":2}', 'shortcut');
  await expect(page.locator('#json-result')).toHaveValue('{\n  "a": 2,\n  "b": 1\n}');
  await page.getByLabel('キーを並べ替える').uncheck();
  await expect(page.locator('#json-result')).toHaveValue('{\n  "b": 1,\n  "a": 2\n}');
  await expect(page.locator('#json-status')).toHaveText('整形しました。');
  await page.getByLabel('インデント').selectOption('none');
  await expect(page.locator('#json-result')).toHaveValue('{"b":1,"a":2}');
  await page.getByLabel('インデント').selectOption('tab');
  await expect(page.locator('#json-result')).toHaveValue('{\n\t"b": 1,\n\t"a": 2\n}');
  await page.getByLabel('インデント').selectOption('4');
  await expect(page.locator('#json-result')).toHaveValue('{\n    "b": 1,\n    "a": 2\n}');
});

test('keeps large numbers and warns about duplicate keys', async ({ page }) => {
  await openApp(page, PAGE);
  await page.getByLabel('インデント').selectOption('none');
  await format(page, '{"id":12345678901234567890,"price":1.50,"id":2}');
  await expect(page.locator('#json-result')).toHaveValue('{"id":12345678901234567890,"id":2,"price":1.50}');
  await expect(page.locator('#json-status')).toContainText('重複したキーがあります（"id"）');
  await expect(page.locator('#json-status')).toHaveAttribute('data-state', 'warning');
});

test('shows the syntax error position and selects it', async ({ page }) => {
  await openApp(page, PAGE);
  await format(page, '{"ok":true}');
  await expect(page.locator('#json-result')).toBeVisible();
  await format(page, '{\n  "a": 1,\n  "b": [1, 2,]\n}');
  await expect(page.locator('#json-result')).toBeHidden();
  await expect(page.locator('#json-status')).toHaveText('エラー: 3 行 13 列目: 最後の要素の後ろにカンマは書けません。');
  await expect(page.locator('#json-status')).toHaveAttribute('data-state', 'error');
  const input = page.locator('#json-input');
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(input).toHaveAttribute('aria-describedby', /json-status/);
  expect(await input.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(',');

  await input.press('End');
  await input.pressSequentially(' ');
  await expect(input).toHaveAttribute('aria-invalid', 'false');
  await expect(input).not.toHaveAttribute('aria-describedby', /json-status/);
});

test('empty input shows the required message', async ({ page }) => {
  await openApp(page, PAGE);
  await format(page, '');
  await expect(page.locator('#json-result')).toBeHidden();
  await expect(page.locator('#json-input')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#json-input')).toHaveAttribute('aria-describedby', /json-input-error/);
  await expect(page.locator('#json-input-error')).toBeVisible();
  await format(page, '[]');
  await expect(page.locator('#json-input')).toHaveAttribute('aria-invalid', 'false');
  await expect(page.locator('#json-input-error')).toBeHidden();
  await expect(page.locator('#json-result')).toHaveValue('[]');
});

test('very deep nesting fails gracefully', async ({ page }) => {
  await openApp(page, PAGE);
  await page.locator('#json-input').evaluate((el) => {
    el.value = '['.repeat(200000) + ']'.repeat(200000);
  });
  await page.getByRole('button', { name: '整形', exact: true }).click();
  await expect(page.locator('#json-status')).toHaveText('エラー: 入れ子が深すぎるため、整形できません。');
  await format(page, '[1]');
  await expect(page.locator('#json-result')).toBeVisible();
});

test('copies the result to the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, PAGE);
  await format(page, '{"b":1,"a":2}');
  await page.getByRole('button', { name: 'コピー' }).click();
  await expect(page.locator('.copy-tip')).toHaveText('コピーしました');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('{\n  "a": 2,\n  "b": 1\n}');
});

test('input never appears in any request, URL or storage', async ({ page }) => {
  const { requests } = await openApp(page, PAGE);
  const marker = 'kozo-secret-json-9c1e';
  await format(page, `{"secret":"${marker}"}`);
  await expect(page.locator('#json-result')).toBeVisible();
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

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

test('very deep nesting is reported as an input error', async ({ page }) => {
  await openApp(page, PAGE);
  await page.locator('#json-input').evaluate((el) => {
    el.value = '['.repeat(200000) + ']'.repeat(200000);
  });
  await page.getByRole('button', { name: '整形', exact: true }).click();
  await expect(page.locator('#json-status')).toHaveText('エラー: 1 行 1001 列目: 入れ子が深すぎます（1000 段まで）。');
  await expect(page.locator('#json-input')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#json-input')).toHaveAttribute('aria-describedby', /json-status/);
  await format(page, '[1]');
  await expect(page.locator('#json-result')).toBeVisible();
  await expect(page.locator('#json-input')).toHaveAttribute('aria-invalid', 'false');
});

test('editing the input clears a shown syntax error', async ({ page }) => {
  await openApp(page, PAGE);
  await format(page, '{"a":1,}');
  await expect(page.locator('#json-status')).toHaveText(/^エラー: 1 行 7 列目/);
  await page.locator('#json-input').press('End');
  await page.locator('#json-input').pressSequentially(' ');
  await expect(page.locator('#json-status')).toHaveText('');
  await expect(page.locator('#json-status')).not.toHaveAttribute('data-state');
});

test('scrolls a long input to the error', async ({ page }) => {
  await openApp(page, PAGE);
  const lines = Array.from({ length: 600 }, (_, i) => `  "k${i}": ${i},`);
  await format(page, `{\n${lines.join('\n')}\n}`);
  await expect(page.locator('#json-status')).toHaveText(/^エラー: 601 行 14 列目/);
  const visible = await page.locator('#json-input').evaluate((el) => {
    const lineHeight = Number.parseFloat(getComputedStyle(el).lineHeight);
    const top = 600 * lineHeight;
    return el.scrollTop > 0 && top >= el.scrollTop && top + lineHeight <= el.scrollTop + el.clientHeight;
  });
  expect(visible).toBe(true);
});

test('Ctrl/Cmd+Enter does nothing while an IME is composing', async ({ page }) => {
  await openApp(page, PAGE);
  await page.locator('#json-input').fill('[1]');
  const prevented = await page.locator('#json-input').evaluate((el) => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, metaKey: true, isComposing: true, bubbles: true, cancelable: true });
    el.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false);
  await page.waitForTimeout(200);
  await expect(page.locator('#json-result')).toBeHidden();
});

test('changing options re-renders the shown result without re-parsing the input', async ({ page }) => {
  await openApp(page, PAGE);
  await format(page, '{"b":1,"a":2}');
  await expect(page.locator('#json-result')).toHaveValue('{\n  "a": 2,\n  "b": 1\n}');
  await page.locator('#json-input').fill('{"b":1,"a":2');
  await page.getByLabel('インデント').focus();
  await page.getByLabel('インデント').selectOption('none');
  await expect(page.locator('#json-result')).toHaveValue('{"a":2,"b":1}');
  await expect(page.getByLabel('インデント')).toBeFocused();
  await expect(page.locator('#json-status')).toHaveText('整形し、キーを並べ替えました。');
});

test('option labels are not bold and controls do not autofill', async ({ page }) => {
  await openApp(page, PAGE);
  for (const name of ['インデント', 'キーを並べ替える']) {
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
  await format(page, '{"b":1,"a":2}');
  await page.getByRole('button', { name: 'コピー' }).click();
  await expect(page.locator('.copy-tip')).toHaveText('コピーしました');
  // ✓ は装飾で、ボタンの名前は変わらない。
  await expect(page.getByRole('button', { name: 'コピー', exact: true })).toHaveAttribute('data-copied', '');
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

test('re-rendering the result clears the copied state', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, PAGE);
  await format(page, '{"b":1,"a":2}');
  const copyButton = page.getByRole('button', { name: 'コピー', exact: true });
  await copyButton.click();
  await expect(copyButton).toHaveAttribute('data-copied', '');
  await page.getByLabel('インデント').selectOption('none');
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

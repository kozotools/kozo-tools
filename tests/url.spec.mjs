import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';

const PAGE = './url.html';

/** 入力欄にテキストを入れて変換する。 */
async function convert(page, text, via = 'click') {
  await page.locator('#url-input').fill(text);
  if (via === 'shortcut') {
    await page.locator('#url-input').press('ControlOrMeta+Enter');
  } else {
    await page.getByRole('button', { name: '変換', exact: true }).click();
  }
}

test('shows the tool with fixed copy and navigation', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page).toHaveTitle('URL KOZO - Kozo Tools');
  await expect(page.getByLabel('テキスト', { exact: true })).toBeVisible();
  await expect(page.getByText('入力内容はこの端末の中だけで処理され、どこにも送信されません。')).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'ツール' });
  await expect(nav.getByRole('link', { name: 'URL KOZO' })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('link', { name: 'DIFF KOZO' }).click();
  await expect(page).toHaveTitle('DIFF KOZO - Kozo Tools');
  await page.getByRole('navigation', { name: 'ツール' }).getByRole('link', { name: 'URL KOZO' }).click();
  await expect(page).toHaveTitle('URL KOZO - Kozo Tools');
});

test('encodes a URL component by default', async ({ page }) => {
  await openApp(page, PAGE);
  await convert(page, "日本 a&b=c!'()*~");
  await expect(page.locator('#url-result')).toHaveValue('%E6%97%A5%E6%9C%AC%20a%26b%3Dc%21%27%28%29%2A~');
  await expect(page.locator('#url-status')).toHaveText('エンコードしました。');
  expect(page.url()).toMatch(/url\.html$/);
});

test('decodes, and changing options re-converts the converted input', async ({ page }) => {
  await openApp(page, PAGE);
  await page.getByLabel('変換').selectOption('decode');
  await convert(page, '%E6%97%A5+%2B', 'shortcut');
  await expect(page.locator('#url-result')).toHaveValue('日++');
  await expect(page.locator('#url-status')).toHaveText('デコードしました。');

  // 入力を編集しても、オプションの変更では最後に変換した入力を変換し直す。フォーカスは動かない。
  await page.locator('#url-input').fill('edited');
  await page.getByLabel('形式').focus();
  await page.getByLabel('形式').selectOption('form');
  await expect(page.locator('#url-result')).toHaveValue('日 +');
  await expect(page.getByLabel('形式')).toBeFocused();
  await page.getByLabel('変換').selectOption('encode');
  await expect(page.locator('#url-result')).toHaveValue('%25E6%2597%25A5%2B%252B');
  await expect(page.locator('#url-status')).toHaveText('エンコードしました。');
});

test('encodes a whole URL, keeping reserved characters and existing escapes', async ({ page }) => {
  await openApp(page, PAGE);
  await page.getByLabel('形式').selectOption('uri');
  await convert(page, 'https://例え.jp/パス?q=a b&r=%41#[x]');
  await expect(page.locator('#url-result')).toHaveValue(
    'https://%E4%BE%8B%E3%81%88.jp/%E3%83%91%E3%82%B9?q=a%20b&r=%41#[x]',
  );
});

test('encodes form data with + for spaces', async ({ page }) => {
  await openApp(page, PAGE);
  await page.getByLabel('形式').selectOption('form');
  await convert(page, 'a b~*');
  await expect(page.locator('#url-result')).toHaveValue('a+b%7E*');
});

test('shows a decoding error position and selects it', async ({ page }) => {
  await openApp(page, PAGE);
  await page.getByLabel('変換').selectOption('decode');
  await convert(page, 'ok');
  await expect(page.locator('#url-result')).toBeVisible();
  await convert(page, 'a\n日%E3%81x');
  await expect(page.locator('#url-result')).toBeHidden();
  await expect(page.locator('#url-status')).toHaveText('エラー: 2 行 2 列目: 「%E3%81」は UTF-8 として読めません。');
  await expect(page.locator('#url-status')).toHaveAttribute('data-state', 'error');
  const input = page.locator('#url-input');
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(input).toHaveAttribute('aria-describedby', /url-status/);
  expect(await input.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe('%E3%81');

  await input.press('End');
  await input.pressSequentially(' ');
  await expect(input).toHaveAttribute('aria-invalid', 'false');
  await expect(input).not.toHaveAttribute('aria-describedby', /url-status/);
  await expect(page.locator('#url-status')).toHaveText('');
});

test('a stray % is an error, counted in code points', async ({ page }) => {
  await openApp(page, PAGE);
  await page.getByLabel('変換').selectOption('decode');
  await convert(page, '😀%zz');
  await expect(page.locator('#url-status')).toHaveText('エラー: 1 行 2 列目: 「%」の後に 16 進数 2 桁がありません。');
  expect(await page.locator('#url-input').evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe('%');
});

test('a lone surrogate cannot be encoded', async ({ page }) => {
  await openApp(page, PAGE);
  await page.locator('#url-input').evaluate((el) => {
    el.value = 'ab\uD800';
  });
  await page.getByRole('button', { name: '変換', exact: true }).click();
  await expect(page.locator('#url-status')).toHaveText('エラー: 1 行 3 列目: 対になっていないサロゲート U+D800 は UTF-8 にできません。');
  await expect(page.locator('#url-input')).toHaveAttribute('aria-invalid', 'true');
});

test('an option change that makes the converted input invalid shows the error without moving focus', async ({ page }) => {
  await openApp(page, PAGE);
  await convert(page, '100%');
  await expect(page.locator('#url-result')).toHaveValue('100%25');
  await page.getByLabel('変換').focus();
  await page.getByLabel('変換').selectOption('decode');
  await expect(page.locator('#url-status')).toHaveText('エラー: 1 行 4 列目: 「%」の後に 16 進数 2 桁がありません。');
  await expect(page.locator('#url-result')).toBeHidden();
  await expect(page.getByLabel('変換')).toBeFocused();
  await expect(page.locator('#url-input')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('変換').selectOption('encode');
  await expect(page.locator('#url-result')).toHaveValue('100%25');
  await expect(page.locator('#url-input')).toHaveAttribute('aria-invalid', 'false');
});

test('empty input shows the required message', async ({ page }) => {
  await openApp(page, PAGE);
  await convert(page, '');
  await expect(page.locator('#url-result')).toBeHidden();
  await expect(page.locator('#url-input')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#url-input')).toHaveAttribute('aria-describedby', /url-input-error/);
  await expect(page.locator('#url-input-error')).toBeVisible();
  await convert(page, 'a');
  await expect(page.locator('#url-input')).toHaveAttribute('aria-invalid', 'false');
  await expect(page.locator('#url-input-error')).toBeHidden();
  await expect(page.locator('#url-result')).toHaveValue('a');
});

test('Ctrl/Cmd+Enter does nothing while an IME is composing', async ({ page }) => {
  await openApp(page, PAGE);
  await page.locator('#url-input').fill('あ');
  const prevented = await page.locator('#url-input').evaluate((el) => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, metaKey: true, isComposing: true, bubbles: true, cancelable: true });
    el.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false);
  await page.waitForTimeout(200);
  await expect(page.locator('#url-result')).toBeHidden();
});

test('converts a large input', async ({ page }) => {
  await openApp(page, PAGE);
  await page.locator('#url-input').evaluate((el) => {
    el.value = 'あ a'.repeat(200000);
  });
  await page.getByRole('button', { name: '変換', exact: true }).click();
  await expect(page.locator('#url-status')).toHaveText('エンコードしました。');
  expect(await page.locator('#url-result').evaluate((el) => el.value.length)).toBe(13 * 200000);
});

test('option labels are not bold and controls do not autofill', async ({ page }) => {
  await openApp(page, PAGE);
  for (const name of ['変換', '形式']) {
    const label = page.locator('.url-option', { hasText: name });
    expect(await label.evaluate((el) => getComputedStyle(el).fontWeight)).toBe('400');
  }
  const missing = await page.evaluate(() =>
    [...document.querySelectorAll('input, select, textarea')].filter((el) => el.getAttribute('autocomplete') !== 'off').map((el) => el.id),
  );
  expect(missing).toEqual([]);
});

test('copies the result, and re-converting clears the copied state', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, PAGE);
  await convert(page, 'a b');
  const copyButton = page.getByRole('button', { name: 'コピー', exact: true });
  await copyButton.click();
  await expect(page.locator('.copy-tip')).toHaveText('コピーしました');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('a%20b');
  await page.getByLabel('形式').selectOption('form');
  await expect(page.locator('#url-result')).toHaveValue('a+b');
  await expect(copyButton).not.toHaveAttribute('data-copied');
  await expect(page.locator('.copy-tip')).toHaveText('');
});

test('input never appears in any request, URL or storage', async ({ page }) => {
  const { requests } = await openApp(page, PAGE);
  const marker = 'kozo-secret-url-5b2d';
  await convert(page, `https://example.com/?token=${marker}`);
  await expect(page.locator('#url-result')).toBeVisible();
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
  const entries = await page.evaluate(() => [...new FormData(document.querySelector('#url-form')).entries()]);
  expect(entries).toEqual([]);
});

test('no CSP violations while converting and copying', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, PAGE);
  await convert(page, 'a b');
  await page.getByRole('button', { name: 'コピー' }).click();
  await page.getByLabel('変換').selectOption('decode');
  await convert(page, '%');
  expect(await getViolations(page)).toEqual([]);
});

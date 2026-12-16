import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';
import { openControlled } from './helpers/service-worker.mjs';

const PAGE = './url';

const textField = (page) => page.locator('#url-text');
const encodedField = (page) => page.locator('#url-encoded');
const formatButton = (page, name) => page.getByRole('group', { name: '形式' }).getByRole('button', { name, exact: true });

test('shows the tool with a link to the top page', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page).toHaveTitle('URL - Kozo Tools');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('URL');
  await expect(page.getByLabel('テキスト', { exact: true })).toBeVisible();
  await expect(page.getByLabel('エンコード済み', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '変換' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Kozo Tools' }).click();
  await expect(page).toHaveTitle('Kozo Tools');
});

test('encodes a URL component by default while typing', async ({ page }) => {
  await openApp(page, PAGE);
  await textField(page).fill("日本 a&b=c!'()*~");
  await expect(encodedField(page)).toHaveValue('%E6%97%A5%E6%9C%AC%20a%26b%3Dc%21%27%28%29%2A~');
  expect(page.url()).toMatch(/\/url$/);
});

test('decodes while typing in the encoded field', async ({ page }) => {
  await openApp(page, PAGE);
  await encodedField(page).fill('%E6%97%A5+%2B');
  await expect(textField(page)).toHaveValue('日++');
  await formatButton(page, 'フォーム').click();
  await expect(textField(page)).toHaveValue('日 +');
  await expect(formatButton(page, 'フォーム')).toBeFocused();
  await expect(formatButton(page, 'フォーム')).toHaveAttribute('aria-pressed', 'true');
});

test('changing the format re-converts from the field typed in last', async ({ page }) => {
  await openApp(page, PAGE);
  await textField(page).fill('a b*');
  await expect(encodedField(page)).toHaveValue('a%20b%2A');
  await formatButton(page, 'フォーム').click();
  await expect(encodedField(page)).toHaveValue('a+b*');
  await expect(textField(page)).toHaveValue('a b*');
  await encodedField(page).fill('a+b');
  await expect(textField(page)).toHaveValue('a b');
  await formatButton(page, 'URL の一部').click();
  await expect(textField(page)).toHaveValue('a+b');
  await expect(encodedField(page)).toHaveValue('a+b');
});

test('encodes a whole URL, keeping reserved characters and existing escapes', async ({ page }) => {
  await openApp(page, PAGE);
  await formatButton(page, 'URL 全体').click();
  await textField(page).fill('https://例え.jp/パス?q=a b&r=%41#[x]');
  await expect(encodedField(page)).toHaveValue('https://%E4%BE%8B%E3%81%88.jp/%E3%83%91%E3%82%B9?q=a%20b&r=%41#[x]');
});

test('encodes form data with + for spaces', async ({ page }) => {
  await openApp(page, PAGE);
  await formatButton(page, 'フォーム').click();
  await textField(page).fill('a b~*');
  await expect(encodedField(page)).toHaveValue('a+b%7E*');
});

test('shows a decoding error position and selects it on request', async ({ page }) => {
  await openApp(page, PAGE);
  await encodedField(page).fill('ok');
  await expect(textField(page)).toHaveValue('ok');
  await encodedField(page).fill('a\n日%E3%81x');
  await expect(textField(page)).toHaveValue('');
  const status = page.locator('#url-encoded-status');
  await expect(status).toHaveText('⚠ 2 行 2 列目: 「%E3%81」は UTF-8 として読めません。');
  const field = encodedField(page);
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAttribute('aria-describedby', 'url-encoded-status');
  await expect(textField(page)).toHaveAttribute('aria-invalid', 'false');

  await page.getByRole('button', { name: 'エラーの位置へ' }).click();
  await expect(field).toBeFocused();
  expect(await field.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe('%E3%81');

  await field.fill('a\n日%E3%81%82x');
  await expect(field).toHaveAttribute('aria-invalid', 'false');
  await expect(field).not.toHaveAttribute('aria-describedby');
  await expect(status).toHaveText('');
  await expect(textField(page)).toHaveValue('a\n日あx');
});

test('a stray % is an error, counted in code points', async ({ page }) => {
  await openApp(page, PAGE);
  await encodedField(page).fill('😀%zz');
  await expect(page.locator('#url-encoded-status')).toHaveText('⚠ 1 行 2 列目: 「%」の後に 16 進数 2 桁がありません。');
  await page.getByRole('button', { name: 'エラーの位置へ' }).click();
  expect(await encodedField(page).evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe('%');
});

test('a lone surrogate cannot be encoded', async ({ page }) => {
  await openApp(page, PAGE);
  await textField(page).evaluate((el) => {
    el.value = 'ab\uD800';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page.locator('#url-text-status')).toHaveText('⚠ 1 行 3 列目: 対になっていないサロゲート U+D800 は UTF-8 にできません。');
  await expect(textField(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(encodedField(page)).toHaveValue('');
});

test('a format change that makes the typed field invalid shows the error without moving focus', async ({ page }) => {
  await openApp(page, PAGE);
  await encodedField(page).fill('a+%2');
  await expect(page.locator('#url-encoded-status')).toHaveText(/^⚠ 1 行 3 列目/);
  await encodedField(page).fill('a+b%2B');
  await expect(textField(page)).toHaveValue('a+b+');
  await formatButton(page, 'フォーム').click();
  await expect(textField(page)).toHaveValue('a b+');
  await expect(formatButton(page, 'フォーム')).toBeFocused();
});

test('empty input empties the other field and shows no error', async ({ page }) => {
  await openApp(page, PAGE);
  await textField(page).fill('a');
  await expect(encodedField(page)).toHaveValue('a');
  await textField(page).fill('');
  await expect(encodedField(page)).toHaveValue('');
  await expect(textField(page)).toHaveAttribute('aria-invalid', 'false');
  await expect(page.locator('#url-text-status')).toBeHidden();
});

test('a large input is converted once typing pauses', async ({ page }) => {
  await openApp(page, PAGE);
  await textField(page).evaluate((el) => {
    el.value = 'あ a'.repeat(200000);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(await encodedField(page).inputValue()).toBe('');
  await expect.poll(() => encodedField(page).evaluate((el) => el.value.length)).toBe(13 * 200000);
});

test('announces the result only when a field is committed', async ({ page }) => {
  await openApp(page, PAGE);
  const announce = page.locator('#url-announce');
  await textField(page).fill('a b');
  await page.waitForTimeout(700);
  await expect(announce).toHaveText('');
  await textField(page).blur();
  await expect(announce).toHaveText('エンコードしました。');
  await encodedField(page).fill('%');
  await encodedField(page).blur();
  await expect(announce).toHaveText('⚠ 1 行 1 列目: 「%」の後に 16 進数 2 桁がありません。');
});

test('controls do not autofill', async ({ page }) => {
  await openApp(page, PAGE);
  const missing = await page.evaluate(() =>
    [...document.querySelectorAll('input, select, textarea')].filter((el) => el.getAttribute('autocomplete') !== 'off').map((el) => el.id),
  );
  expect(missing).toEqual([]);
});

test('copies either field, and re-converting clears the copied state', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, PAGE);
  await textField(page).fill('a b');
  const copyEncoded = page.getByRole('button', { name: 'エンコード済みの値をコピー' });
  await copyEncoded.click();
  await expect(page.locator('.copy-tip').nth(1)).toHaveText('コピーしました');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('a%20b');
  await formatButton(page, 'フォーム').click();
  await expect(encodedField(page)).toHaveValue('a+b');
  await expect(copyEncoded).not.toHaveAttribute('data-copied');
  await page.getByRole('button', { name: 'テキストをコピー' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('a b');
});

test('input never appears in any request, URL or storage', async ({ page }) => {
  const { requests } = await openApp(page, PAGE);
  const marker = 'kozo-secret-url-5b2d';
  await textField(page).fill(`https://example.com/?token=${marker}`);
  await expect(encodedField(page)).toHaveValue(new RegExp(marker));
  await textField(page).blur();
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
  await textField(page).fill('a b');
  await page.getByRole('button', { name: 'テキストをコピー' }).click();
  await encodedField(page).fill('%');
  expect(await getViolations(page)).toEqual([]);
});

test('works offline after visiting the top page', async ({ page, context, baseURL }) => {
  // トップだけを開いた後でも、プリキャッシュ済みの URL ツールがオフラインで動くこと。
  // .html の URL は、オンラインでのサーバーと同じく SW が /url へ転送する（クエリは引き継ぐ）。
  await openControlled(page);
  await context.setOffline(true);
  for (const [path, target] of [
    ['./url.html', './url'],
    ['./url.html?x=1', './url?x=1'],
    ['./url', './url'],
  ]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(new URL(target, baseURL).href);
    await expect(page, path).toHaveTitle('URL - Kozo Tools');
  }
  await page.locator('#url-text').fill('a b');
  await expect(page.locator('#url-encoded')).toHaveValue('a%20b');
});

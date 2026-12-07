import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';
import { AMBIGUOUS, CHARSETS, MAX_LENGTH, MIN_LENGTH } from '../js/password-gen.js';

const PAGE = './password.html';

const result = (page) => page.locator('#pw-result');
const generateButton = (page) => page.getByRole('button', { name: '生成', exact: true });

test('shows the tool with navigation and a password on load', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page).toHaveTitle('PASSWORD KOZO - Kozo Tools');
  const nav = page.getByRole('navigation', { name: 'ツール' });
  await expect(nav.getByRole('link', { name: 'PASSWORD KOZO' })).toHaveAttribute('aria-current', 'page');
  await expect(result(page)).toHaveValue(/^[\x21-\x7e]{20}$/);
  await expect(page.locator('#pw-strength-text')).toHaveText(/^とても強い（約 130 ビット）$/);
  // 開いたときは読み上げない。
  await page.waitForTimeout(500);
  await expect(page.locator('#pw-status')).toHaveText('');
  await nav.getByRole('link', { name: 'JSON KOZO' }).click();
  await expect(page).toHaveTitle('JSON KOZO - Kozo Tools');
  await page.getByRole('navigation', { name: 'ツール' }).getByRole('link', { name: 'PASSWORD KOZO' }).click();
  await expect(page).toHaveTitle('PASSWORD KOZO - Kozo Tools');
});

test('every page links to the password tool', async ({ page }) => {
  for (const path of ['./', './json.html']) {
    await page.goto(path);
    await expect(page.getByRole('navigation', { name: 'ツール' }).getByRole('link', { name: 'PASSWORD KOZO' })).toHaveAttribute('href', 'password.html');
  }
});

test('the form limits match the generator', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page.locator('#pw-length')).toHaveAttribute('min', String(MIN_LENGTH));
  await expect(page.locator('#pw-length')).toHaveAttribute('max', String(MAX_LENGTH));
  await expect(page.locator('#pw-symbol-list')).toHaveValue(CHARSETS.symbols);
});

test('generate makes a new password and announces it', async ({ page }) => {
  await openApp(page, PAGE);
  const first = await result(page).inputValue();
  await generateButton(page).click();
  await expect(result(page)).not.toHaveValue(first);
  await expect(page.locator('#pw-status')).toHaveText('20 文字のパスワードを生成しました。強さ: とても強い（約 130 ビット）');
  expect(page.url()).toMatch(/password\.html$/);
});

test('changing options regenerates with the new settings', async ({ page }) => {
  await openApp(page, PAGE);
  await page.locator('#pw-length').fill('8');
  await page.locator('#pw-length').press('Enter');
  await expect(result(page)).toHaveValue(/^[\x21-\x7e]{8}$/);
  await page.getByLabel('英大文字').uncheck();
  await page.getByLabel('記号', { exact: true }).uncheck();
  await expect(page.locator('#pw-symbol-list')).toBeDisabled();
  await expect(result(page)).toHaveValue(/^[a-z0-9]{8}$/);
  await expect(page.locator('#pw-strength-text')).toHaveText(/^弱い（約 \d+ ビット）$/);
  await page.getByLabel('英小文字').uncheck();
  await page.locator('#pw-length').fill('64');
  await page.locator('#pw-length').blur();
  await expect(result(page)).toHaveValue(/^[0-9]{64}$/);
});

test('each selected kind appears and ambiguous characters can be excluded', async ({ page }) => {
  await openApp(page, PAGE);
  await page.locator('#pw-length').fill('4');
  await page.getByLabel(/紛らわしい文字/).check();
  for (let i = 0; i < 20; i += 1) {
    await generateButton(page).click();
    const value = await result(page).inputValue();
    expect(value).toMatch(/[A-Z]/);
    expect(value).toMatch(/[a-z]/);
    expect(value).toMatch(/[0-9]/);
    expect(value).toMatch(/[^A-Za-z0-9]/);
    for (const char of AMBIGUOUS) expect(value).not.toContain(char);
  }
});

test('the symbol list limits the symbols used', async ({ page }) => {
  await openApp(page, PAGE);
  await page.getByLabel('英大文字').uncheck();
  await page.getByLabel('英小文字').uncheck();
  await page.getByLabel('数字').uncheck();
  await page.locator('#pw-symbol-list').fill('-_');
  await page.locator('#pw-symbol-list').press('Enter');
  await expect(result(page)).toHaveValue(/^[-_]{20}$/);
});

test('invalid symbols are reported on the field', async ({ page }) => {
  await openApp(page, PAGE);
  const field = page.locator('#pw-symbol-list');
  await field.fill('!a あ');
  await field.blur();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#pw-symbol-list-error')).toBeVisible();
  await expect(page.locator('#pw-symbol-list-error')).toContainText('ASCII の記号以外は使えません: a 空白 あ');
  await expect(field).toHaveAttribute('aria-describedby', 'pw-symbol-list-error');
  await expect(page.locator('.pw-result')).toBeHidden();
  await field.fill('!');
  await expect(field).toHaveAttribute('aria-invalid', 'false');
  await generateButton(page).click();
  await expect(result(page)).toBeVisible();
});

test('an emptied symbol list is required and restored when symbols are turned back on', async ({ page }) => {
  await openApp(page, PAGE);
  const field = page.locator('#pw-symbol-list');
  await field.fill('');
  await generateButton(page).click();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#pw-symbol-list-error')).toContainText('使う記号を入力してください。');
  await expect(page.locator('.pw-result')).toBeHidden();
  await page.getByLabel('記号', { exact: true }).uncheck();
  await expect(result(page)).toBeVisible();
  await page.getByLabel('記号', { exact: true }).check();
  await expect(field).toHaveValue(CHARSETS.symbols);
  await expect(result(page)).toBeVisible();
});

test('an out-of-range length shows an error and clears the password', async ({ page }) => {
  await openApp(page, PAGE);
  const field = page.locator('#pw-length');
  for (const value of ['3', '129', '', '5.5']) {
    await field.fill(value);
    await generateButton(page).click();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#pw-length-error')).toBeVisible();
    await expect(page.locator('.pw-result')).toBeHidden();
    await expect(result(page)).toHaveValue('');
  }
  await field.fill('12');
  await expect(field).toHaveAttribute('aria-invalid', 'false');
  await generateButton(page).click();
  await expect(result(page)).toHaveValue(/^.{12}$/);
});

test('at least one kind of character is required', async ({ page }) => {
  await openApp(page, PAGE);
  for (const label of ['英大文字', '英小文字', '数字']) await page.getByLabel(label).uncheck();
  await expect(page.locator('#pw-sets-error')).toBeHidden();
  await page.getByLabel('記号', { exact: true }).uncheck();
  await expect(page.locator('#pw-sets-error')).toBeVisible();
  await expect(page.getByRole('group', { name: '使う文字' })).toHaveAccessibleDescription(/使う文字を 1 種類以上選んでください。/);
  await expect(page.getByLabel('英大文字')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('.pw-result')).toBeHidden();
  await generateButton(page).click();
  await expect(page.getByLabel('英大文字')).toBeFocused();
  await page.getByLabel('数字').check();
  await expect(page.locator('#pw-sets-error')).toBeHidden();
  await expect(page.getByLabel('英大文字')).toHaveAttribute('aria-invalid', 'false');
  await expect(result(page)).toHaveValue(/^[0-9]{20}$/);
});

test('every control has autocomplete off', async ({ page }) => {
  await openApp(page, PAGE);
  const missing = await page.evaluate(() =>
    [...document.querySelectorAll('input, select, textarea')].filter((el) => el.getAttribute('autocomplete') !== 'off').map((el) => el.id),
  );
  expect(missing).toEqual([]);
});

test('copies the password to the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, PAGE);
  const password = await result(page).inputValue();
  await page.getByRole('button', { name: 'コピー' }).click();
  await expect(page.locator('.copy-tip')).toHaveText('コピーしました');
  await expect(page.getByRole('button', { name: 'コピー', exact: true })).toHaveAttribute('data-copied', '');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(password);
});

test('copy falls back to click where Invoker Commands are unsupported', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    delete window.CommandEvent;
  });
  await openApp(page, PAGE);
  const password = await result(page).inputValue();
  await page.getByRole('button', { name: 'コピー' }).click();
  await expect(page.locator('.copy-tip')).toHaveText('コピーしました');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(password);
});

test('passwords never appear in any request, URL or storage', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const { requests } = await openApp(page, PAGE);
  const passwords = [await result(page).inputValue()];
  for (let i = 0; i < 3; i += 1) {
    await generateButton(page).click();
    passwords.push(await result(page).inputValue());
  }
  await page.getByRole('button', { name: 'コピー' }).click();
  await page.waitForTimeout(300);
  for (const password of passwords) {
    for (const request of requests) {
      expect(request.url()).not.toContain(password);
      expect(request.postData() ?? '').not.toContain(password);
    }
    expect(page.url()).not.toContain(password);
  }
  const stored = await page.evaluate(async () => [
    localStorage.length,
    sessionStorage.length,
    document.cookie,
    (await indexedDB.databases()).length,
  ]);
  expect(stored).toEqual([0, 0, '', 0]);
  const entries = await page.evaluate(() => [...new FormData(document.querySelector('#pw-form')).entries()]);
  expect(entries).toEqual([]);
});

test('uses crypto.getRandomValues, never Math.random', async ({ page }) => {
  await page.addInitScript(() => {
    window.__calls = { crypto: 0, math: 0 };
    const getRandomValues = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (array) => {
      window.__calls.crypto += 1;
      return getRandomValues(array);
    };
    Math.random = () => {
      window.__calls.math += 1;
      return 0;
    };
  });
  await openApp(page, PAGE);
  await generateButton(page).click();
  const calls = await page.evaluate(() => window.__calls);
  expect(calls.math).toBe(0);
  expect(calls.crypto).toBeGreaterThanOrEqual(40);
});

test('no CSP violations while generating and copying', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, PAGE);
  await generateButton(page).click();
  await page.getByRole('button', { name: 'コピー' }).click();
  await page.getByLabel('記号', { exact: true }).uncheck();
  expect(await getViolations(page)).toEqual([]);
});

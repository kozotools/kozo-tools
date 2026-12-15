import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';
import { openControlled } from './helpers/service-worker.mjs';
import { AMBIGUOUS, CHARSETS, MAX_LENGTH, MIN_LENGTH, STRENGTHS } from '../src/lib/password-gen.js';

const PAGE = './password';

const result = (page) => page.locator('#pw-result');
const generateButton = (page) => page.getByRole('button', { name: '作り直す', exact: true });

/** 詳細設定を開く。 */
async function openDetails(page) {
  await page.getByText('詳細設定').click();
}

test('shows the tool and a password on load', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page).toHaveTitle('Password - Kozo Tools');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Password');
  await expect(result(page)).toHaveValue(/^[\x21-\x7e]{20}$/);
  // 強さは言葉だけで示す（ビット数は出さない）。
  await expect(page.locator('#pw-strength-text')).toHaveText('とても強い');
  await expect(page.locator('#pw-meter')).toHaveJSProperty('value', 128); // 130 ビット（max で頭打ち）
  // 開いたときは読み上げない。
  await page.waitForTimeout(700);
  await expect(page.locator('#pw-status')).toHaveText('');
  // 詳細設定はふだん畳んでおく。
  await expect(page.locator('#pw-symbol-list')).toBeHidden();
  await page.getByRole('link', { name: 'Kozo Tools' }).click();
  await expect(page).toHaveTitle('Kozo Tools');
});

test('the top page links to the password tool', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('link', { name: 'Password' })).toHaveAttribute('href', '/password');
});

test('the form limits match the generator', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page.locator('#pw-length')).toHaveAttribute('min', String(MIN_LENGTH));
  await expect(page.locator('#pw-length')).toHaveAttribute('max', String(MAX_LENGTH));
  await expect(page.locator('#pw-symbol-list')).toHaveValue(CHARSETS.symbols);
  // 強さのメーターの区切りは、ラベルの区切り（STRENGTHS）と同じ。
  const [best, strong, fair] = STRENGTHS;
  const meter = await page.locator('#pw-meter').evaluate((el) => [el.min, el.max, el.low, el.high, el.optimum]);
  expect(meter).toEqual([0, best.min, fair.min, strong.min, best.min]);
});

test('generate makes a new password and announces it', async ({ page }) => {
  await openApp(page, PAGE);
  const first = await result(page).inputValue();
  await generateButton(page).click();
  await expect(result(page)).not.toHaveValue(first);
  const message = '20 文字のパスワードを作りました。強さ: とても強い';
  await expect(page.locator('#pw-status')).toHaveText(message);
  expect(page.url()).toMatch(/\/password$/);
  // 同じ文面が続くと読み上げないスクリーンリーダーがあるため、2 回目は末尾を変える。
  await generateButton(page).click();
  await expect.poll(() => page.locator('#pw-status').evaluate((el) => el.textContent)).toBe(`${message}\u00A0`);
  await generateButton(page).click();
  await expect.poll(() => page.locator('#pw-status').evaluate((el) => el.textContent)).toBe(message);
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
  await expect(page.locator('#pw-strength-text')).toHaveText('弱い');
  await page.getByLabel('英小文字').uncheck();
  await page.locator('#pw-length').fill('64');
  await page.locator('#pw-length').blur();
  await expect(result(page)).toHaveValue(/^[0-9]{64}$/);
});

test('each selected kind appears and ambiguous characters can be excluded', async ({ page }) => {
  await openApp(page, PAGE);
  await page.locator('#pw-length').fill('4');
  await openDetails(page);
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
  await openDetails(page);
  await page.locator('#pw-symbol-list').fill('-_');
  await page.locator('#pw-symbol-list').press('Enter');
  await expect(result(page)).toHaveValue(/^[-_]{20}$/);
});

test('invalid symbols are reported on the field', async ({ page }) => {
  await openApp(page, PAGE);
  await openDetails(page);
  const field = page.locator('#pw-symbol-list');
  await field.fill('!a あ');
  await field.blur();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#pw-symbol-list-error')).toBeVisible();
  await expect(page.locator('#pw-symbol-list-error')).toContainText('ASCII の記号以外は使えません: a U+0020 あ');
  await expect(field).toHaveAttribute('aria-describedby', 'pw-symbol-list-error');
  await expect(result(page)).toHaveValue('');
  await expect(page.locator('.k-strength')).toBeHidden();
  await field.fill('!');
  await expect(field).toHaveAttribute('aria-invalid', 'false');
  await generateButton(page).click();
  await expect(result(page)).not.toHaveValue('');
});

test('invisible or look-alike characters in the symbol list are shown as code points', async ({ page }) => {
  await openApp(page, PAGE);
  await openDetails(page);
  const field = page.locator('#pw-symbol-list');
  await field.fill('!-\u200B\u3000 \u3000\u0301');
  await field.blur();
  await expect(page.locator('#pw-symbol-list-error')).toContainText('ASCII の記号以外は使えません: U+200B U+3000 U+0020 U+0301');
});

test('an emptied symbol list is required and restored when symbols are turned back on', async ({ page }) => {
  await openApp(page, PAGE);
  await openDetails(page);
  const field = page.locator('#pw-symbol-list');
  await field.fill('');
  await generateButton(page).click();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#pw-symbol-list-error')).toContainText('使う記号を入力してください。');
  await expect(result(page)).toHaveValue('');
  await page.getByLabel('記号', { exact: true }).uncheck();
  await expect(result(page)).not.toHaveValue('');
  await page.getByLabel('記号', { exact: true }).check();
  await expect(field).toHaveValue(CHARSETS.symbols);
  await expect(result(page)).not.toHaveValue('');
});

test('an out-of-range length shows an error and clears the password', async ({ page }) => {
  await openApp(page, PAGE);
  const field = page.locator('#pw-length');
  for (const value of ['3', '129', '', '5.5']) {
    await field.fill(value);
    await generateButton(page).click();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#pw-length-error')).toBeVisible();
    await expect(result(page)).toHaveValue('');
  }
  await field.fill('12');
  await expect(field).toHaveAttribute('aria-invalid', 'false');
  await generateButton(page).click();
  await expect(result(page)).toHaveValue(/^.{12}$/);
});

test('at least one kind of character is required', async ({ page }) => {
  await openApp(page, PAGE);
  const group = page.getByRole('group', { name: '使う文字' });
  // エラーがないときは、グループに説明（エラー文）が付かない。
  await expect(group).toHaveAccessibleDescription('');
  for (const label of ['英大文字', '英小文字', '数字']) await page.getByLabel(label).uncheck();
  await expect(page.locator('#pw-sets-error')).toBeHidden();
  await page.getByLabel('記号', { exact: true }).uncheck();
  await expect(page.locator('#pw-sets-error')).toBeVisible();
  await expect(page.getByRole('group', { name: '使う文字' })).toHaveAccessibleDescription(/使う文字を 1 種類以上選んでください。/);
  await expect(page.getByLabel('英大文字')).toHaveAttribute('aria-invalid', 'true');
  await expect(result(page)).toHaveValue('');
  // フォーカスはチェックボックスに残るため、エラーを読み上げで伝える。
  await expect(page.locator('#pw-status')).toHaveText('使う文字を 1 種類以上選んでください。');
  await generateButton(page).click();
  await expect(page.getByLabel('英大文字')).toBeFocused();
  await page.getByLabel('数字').check();
  await expect(page.locator('#pw-sets-error')).toBeHidden();
  await expect(page.getByLabel('英大文字')).toHaveAttribute('aria-invalid', 'false');
  await expect(group).toHaveAccessibleDescription('');
  await expect(result(page)).toHaveValue(/^[0-9]{20}$/);
});

test('chips show their state with a check mark and the whole chip toggles', async ({ page }) => {
  await openApp(page, PAGE);
  const chip = page.locator('.k-chip', { has: page.getByLabel('数字') });
  const mark = () => chip.evaluate((el) => getComputedStyle(el, '::before').color);
  await expect(chip).toHaveText('0–9');
  const on = await mark();
  await chip.click();
  await expect(page.getByLabel('数字')).not.toBeChecked();
  expect(await mark()).toBe('rgba(0, 0, 0, 0)');
  expect(on).not.toBe('rgba(0, 0, 0, 0)');
  await expect(result(page)).toHaveValue(/^[^0-9]{20}$/);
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

test('a new password clears the copied state', async ({ page, context }) => {
  // クリップボードには古いパスワードが残るため、新しいパスワードをコピー済みに見せない。
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, PAGE);
  const copyButton = page.getByRole('button', { name: 'コピー', exact: true });
  await copyButton.click();
  await expect(copyButton).toHaveAttribute('data-copied', '');
  await generateButton(page).click();
  await expect(copyButton).not.toHaveAttribute('data-copied');
  await expect(page.locator('.copy-tip')).toHaveText('');
  await copyButton.click();
  await expect(copyButton).toHaveAttribute('data-copied', '');
  await page.getByLabel('数字').uncheck();
  await expect(copyButton).not.toHaveAttribute('data-copied');
  await expect(page.locator('.copy-tip')).toHaveText('');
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

test('the password fits without field-sizing support', async ({ browser }) => {
  // field-sizing: content に対応していないブラウザを再現する（CSS を上書きするため CSP を外す）。
  const context = await browser.newContext({ bypassCSP: true, viewport: { width: 375, height: 800 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const supports = CSS.supports.bind(CSS);
    CSS.supports = (...args) => (String(args[0]).includes('field-sizing') ? false : supports(...args));
  });
  await page.goto(PAGE);
  await page.addStyleTag({ content: '#pw-result { field-sizing: fixed !important; }' });
  await page.locator('#pw-length').fill('128');
  await page.locator('#pw-length').press('Enter');
  await expect(result(page)).toHaveValue(/^.{128}$/);
  const size = await result(page).evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
  expect(size.client).toBeGreaterThanOrEqual(size.scroll);
  await context.close();
});

test('works offline after visiting the top page', async ({ page, context, baseURL }) => {
  // トップだけを開いた後でも、プリキャッシュ済みの Password ツールがオフラインで動くこと。
  // .html の URL は、オンラインでのサーバーと同じく SW が /password へ転送する（クエリは引き継ぐ）。
  await openControlled(page);
  await context.setOffline(true);
  for (const [path, target] of [
    ['./password.html', './password'],
    ['./password.html?x=1', './password?x=1'],
    ['./password', './password'],
  ]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(new URL(target, baseURL).href);
    await expect(page, path).toHaveTitle('Password - Kozo Tools');
    await expect(page.locator('#pw-result'), path).toHaveValue(/^.{20}$/);
  }
  await page.getByRole('button', { name: '作り直す', exact: true }).click();
  await expect(page.locator('#pw-status')).toContainText('パスワードを作りました');
});

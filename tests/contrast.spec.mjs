import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';
import { openControlled } from './helpers/service-worker.mjs';

const PAGE = './contrast';

/** 判定の表を { 基準の id: '適合' | '不適合' | '—' } で返す。 */
function verdicts(page) {
  return page.evaluate(() =>
    Object.fromEntries([...document.querySelectorAll('.verdict')].map((el) => [el.dataset.criterion, el.textContent])),
  );
}

/** 入力欄に色を入れて確定する（change）。 */
async function setColor(page, field, value) {
  const input = page.locator(`#${field}-text`);
  await input.fill(value);
  await input.press('Enter');
}

test('shows the tool with a link to the top page', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page).toHaveTitle('Contrast - Kozo Tools');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Contrast');
  await expect(page.getByLabel('文字色', { exact: true })).toHaveValue('#767676');
  await expect(page.getByLabel('背景色', { exact: true })).toHaveValue('#ffffff');
  await page.getByRole('link', { name: 'Kozo Tools' }).click();
  await expect(page).toHaveTitle('Kozo Tools');
});

test('shows the ratio and judgments for the default colors', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page.locator('#contrast-ratio')).toHaveText('4.54:1');
  // 比の下には通常の文字の AA と AAA を、記号（読み上げない）と読み上げる文字で示す。
  await expect(page.locator('#contrast-summary li')).toHaveText(['通常の文字 AA: 適合', '通常の文字 AAA: 不適合']);
  await expect(page.locator('#contrast-summary li').first()).toHaveAttribute('data-pass', 'true');
  // 判定の内訳はふだん畳んでおく。
  await expect(page.locator('.contrast-table')).toBeHidden();
  await page.getByText('判定の内訳（WCAG 2.x）').click();
  await expect(page.locator('.contrast-table')).toBeVisible();
  expect(await verdicts(page)).toEqual({
    'text-aa': '適合',
    'text-aaa': '不適合',
    'large-aa': '適合',
    'large-aaa': '適合',
    'ui-aa': '適合',
  });
  // 見本は入力した 2 色で描く。
  await expect(page.locator('#contrast-preview')).toHaveCSS('color', 'rgb(118, 118, 118)');
  await expect(page.locator('#contrast-preview')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  // 適否は色だけでなく文字でも示し、記号は読み上げない。
  await expect(page.getByRole('cell', { name: '不適合（7:1 以上）' })).toBeVisible();
});

test('updates while typing and accepts any CSS color syntax', async ({ page }) => {
  await openApp(page, PAGE);
  const ratio = page.locator('#contrast-ratio');
  for (const [fg, bg, expected] of [
    ['#000', 'white', '21.00:1'],
    ['rgb(0 0 0)', 'hsl(0 0% 100%)', '21.00:1'],
    ['BLACK', 'oklch(1 0 0)', '21.00:1'],
    ['#777777', '#fff', '4.47:1'],
    ['  #595959  ', '#ffffffff', '7.00:1'],
    ['red', 'white', '3.99:1'],
    ['hwb(0 100% 0%)', 'white', '1.00:1'],
  ]) {
    await page.locator('#fg-text').fill(fg);
    await page.locator('#bg-text').fill(bg);
    await expect(ratio, `${fg} / ${bg}`).toHaveText(expected);
  }
  expect(await verdicts(page)).toEqual({
    'text-aa': '不適合',
    'text-aaa': '不適合',
    'large-aa': '不適合',
    'large-aaa': '不適合',
    'ui-aa': '不適合',
  });
  await expect(page.locator('#contrast-summary li')).toHaveText(['通常の文字 AA: 不適合', '通常の文字 AAA: 不適合']);
});

test('a translucent text color is composited over the background', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page.locator('#note-translucent')).toBeHidden();
  // 出す注記がないときは、注記の欄ごと出さない。
  await expect(page.locator('#contrast-notes')).toBeHidden();
  await setColor(page, 'fg', 'rgb(0 0 0 / 50%)');
  await expect(page.locator('#note-translucent')).toHaveText('文字色が半透明なので、背景色に重ねた色（#7f7f7f）で計算しています。');
  await expect(page.locator('#note-translucent')).toBeVisible();
  await expect(page.locator('#contrast-notes')).toBeVisible();
  await expect(page.locator('#contrast-preview')).toHaveCSS('color', 'rgb(127, 127, 127)');
  // カラーピッカーには透明度を除いた色を出す。
  await expect(page.locator('#fg-picker')).toHaveValue('#000000');
});

test('out-of-gamut colors are clamped to sRGB', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page.locator('#note-gamut')).toBeHidden();
  await setColor(page, 'fg', 'color(display-p3 1 0 0)');
  await expect(page.locator('#contrast-ratio')).toHaveText('3.99:1');
  await expect(page.locator('#note-gamut')).toBeVisible();
  await expect(page.locator('#fg-picker')).toHaveValue('#ff0000');
});

test('the background color must be opaque', async ({ page }) => {
  await openApp(page, PAGE);
  const bg = page.locator('#bg-text');
  await setColor(page, 'bg', 'rgb(255 255 255 / 0.5)');
  await expect(page.locator('#bg-error')).toBeVisible();
  await expect(page.locator('#bg-error')).toHaveText('⚠ 背景色には不透明な色を入力してください。');
  await expect(bg).toHaveAttribute('aria-invalid', 'true');
  await expect(bg).toHaveAttribute('aria-describedby', 'bg-error');
  await expect(page.locator('#contrast-ratio')).toHaveText('—');
  expect(Object.values(await verdicts(page))).toEqual(['—', '—', '—', '—', '—']);
  await expect(page.locator('#contrast-preview')).toBeHidden();
  await expect(page.locator('#contrast-status')).toHaveText('背景色: 背景色には不透明な色を入力してください。');
});

test('shows an error for text that is not a color, and clears it when fixed', async ({ page }) => {
  await openApp(page, PAGE);
  const fg = page.locator('#fg-text');
  await fg.fill('#12');
  // 入力中はエラーを出さない（:user-invalid）。
  await expect(page.locator('#fg-error')).toBeHidden();
  await expect(fg).toHaveAttribute('aria-invalid', 'false');
  await expect(page.locator('#contrast-ratio')).toHaveText('—');
  await fg.press('Enter');
  await expect(page.locator('#fg-error')).toBeVisible();
  await expect(page.locator('#fg-error')).toContainText('文字色として読み取れません。');
  await expect(fg).toHaveAttribute('aria-invalid', 'true');
  await expect(fg).toHaveAttribute('aria-describedby', 'fg-error');
  await expect(page.locator('#contrast-status')).toHaveText(/^文字色: 文字色として読み取れません。/);

  await fg.pressSequentially('3');
  await expect(page.locator('#fg-error')).toBeHidden();
  await expect(fg).toHaveAttribute('aria-invalid', 'false');
  await expect(fg).not.toHaveAttribute('aria-describedby');
  await expect(page.locator('#contrast-ratio')).toHaveText('16.14:1');
});

test('rejects values that depend on the page or the device rather than the input', async ({ page }) => {
  await openApp(page, PAGE);
  for (const value of [
    'var(--color-text)',
    'v\\61 r(--color-brand-light)',
    'v\\61 r(--nope)',
    'currentcolor',
    'inherit',
    'initial',
    'color-mix(in srgb, currentColor, red)',
    'light-dark(#000, #fff)',
    'CanvasText',
    'Highlight',
    'AccentColor',
    '-webkit-link',
  ]) {
    await setColor(page, 'fg', value);
    await expect(page.locator('#fg-error'), value).toContainText('文字色には、環境によって変わらない色を入力してください。');
    await expect(page.locator('#contrast-ratio'), value).toHaveText('—');
  }
  await setColor(page, 'fg', 'red, blue');
  await expect(page.locator('#fg-error')).toContainText('文字色として読み取れません。');
});

test('colors with missing components (none) are accepted', async ({ page }) => {
  await openApp(page, PAGE);
  await setColor(page, 'fg', 'color(srgb none 0 0)');
  await expect(page.locator('#contrast-ratio')).toHaveText('21.00:1');
  // アルファが none の文字色は透明として扱い、背景と同じ色になる。
  await setColor(page, 'fg', 'color(srgb 0 0 0 / none)');
  await expect(page.locator('#contrast-ratio')).toHaveText('1.00:1');
  await expect(page.locator('#fg-error')).toBeHidden();
});

test('works in forced colors mode', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await openApp(page, PAGE);
  await expect(page.locator('#contrast-ratio')).toHaveText('4.54:1');
  await expect(page.locator('#contrast-preview')).toHaveCSS('color', 'rgb(118, 118, 118)');
  await setColor(page, 'fg', 'black');
  await expect(page.locator('#contrast-ratio')).toHaveText('21.00:1');
});

test('an empty or whitespace-only field shows no result and no error', async ({ page }) => {
  await openApp(page, PAGE);
  for (const value of ['', '   ']) {
    await setColor(page, 'bg', value);
    await page.locator('#fg-text').focus();
    await expect(page.locator('#bg-error'), JSON.stringify(value)).toBeHidden();
    await expect(page.locator('#bg-text')).toHaveAttribute('aria-invalid', 'false');
    await expect(page.locator('#contrast-ratio')).toHaveText('—');
    await expect(page.locator('#contrast-preview')).toBeHidden();
  }
  await setColor(page, 'bg', 'white');
  await expect(page.locator('#contrast-ratio')).toHaveText('4.54:1');
});

test('the swap button sits between the fields, and to their right on a phone', async ({ page }) => {
  await openApp(page, PAGE);
  const box = (selector) => page.locator(selector).boundingBox();
  let [fg, swap, bg] = await Promise.all([box('#fg-text'), box('#color-swap'), box('#bg-picker')]);
  expect(swap.x).toBeGreaterThan(fg.x + fg.width);
  expect(bg.x).toBeGreaterThan(swap.x + swap.width);
  expect(Math.abs(swap.y - fg.y)).toBeLessThan(1);
  // 見本と比は横に並べる。
  const preview = await box('#contrast-preview');
  const ratio = await box('#contrast-ratio');
  expect(ratio.x).toBeGreaterThan(preview.x + preview.width);

  await page.setViewportSize({ width: 375, height: 800 });
  [fg, swap, bg] = await Promise.all([box('#fg-text'), box('#color-swap'), box('#bg-text')]);
  expect(bg.y).toBeGreaterThan(fg.y + fg.height);
  expect(swap.x).toBeGreaterThan(fg.x + fg.width);
  expect(swap.y).toBeGreaterThan(fg.y);
  expect(swap.y + swap.height).toBeLessThan(bg.y + bg.height);
});

test('the color picker and the text field stay in sync', async ({ page }) => {
  await openApp(page, PAGE);
  await page.locator('#fg-picker').fill('#1a1a1a');
  await expect(page.locator('#fg-text')).toHaveValue('#1a1a1a');
  await expect(page.locator('#contrast-ratio')).toHaveText('17.40:1');
  await expect(page.locator('#contrast-status')).toHaveText('コントラスト比 17.40:1。すべての基準に適合します。');
  await setColor(page, 'bg', 'navy');
  await expect(page.locator('#bg-picker')).toHaveValue('#000080');
});

test('swaps the two colors', async ({ page }) => {
  await openApp(page, PAGE);
  await setColor(page, 'fg', 'navy');
  await page.getByRole('button', { name: '入れ替える' }).click();
  await expect(page.locator('#fg-text')).toHaveValue('#ffffff');
  await expect(page.locator('#bg-text')).toHaveValue('navy');
  await expect(page.locator('#fg-picker')).toHaveValue('#ffffff');
  await expect(page.locator('#bg-picker')).toHaveValue('#000080');
  await expect(page.locator('#contrast-preview')).toHaveCSS('background-color', 'rgb(0, 0, 128)');
  await expect(page.locator('#contrast-ratio')).toHaveText('16.00:1');
});

test('an error moved in by swapping is shown', async ({ page }) => {
  await openApp(page, PAGE);
  await setColor(page, 'fg', 'rgb(0 0 0 / 50%)');
  await page.getByRole('button', { name: '入れ替える' }).click();
  const bg = page.locator('#bg-text');
  await expect(bg).toHaveValue('rgb(0 0 0 / 50%)');
  await expect(page.locator('#bg-error')).toBeVisible();
  await expect(page.locator('#bg-error')).toHaveText('⚠ 背景色には不透明な色を入力してください。');
  await expect(bg).toHaveAttribute('aria-invalid', 'true');
  await expect(bg).toHaveAttribute('aria-describedby', 'bg-error');
  await expect(page.locator('#fg-error')).toBeHidden();
  // 入れ替えて戻すと、エラーも消える。
  await page.getByRole('button', { name: '入れ替える' }).click();
  await expect(page.locator('#bg-error')).toBeHidden();
  await expect(bg).toHaveAttribute('aria-invalid', 'false');
  await expect(page.locator('#fg-error')).toBeHidden();
  await expect(page.locator('#contrast-ratio')).toHaveText('4.00:1');
});

test('announces the result only when a value is committed', async ({ page }) => {
  await openApp(page, PAGE);
  const status = page.locator('#contrast-status');
  const statusText = () => status.evaluate((el) => el.textContent);
  await expect(status).toHaveRole('status');
  await page.waitForTimeout(700);
  expect(await statusText()).toBe('');
  await page.locator('#fg-text').fill('#000');
  await page.waitForTimeout(700);
  expect(await statusText()).toBe('');
  await page.locator('#fg-text').press('Enter');
  const black = 'コントラスト比 21.00:1。すべての基準に適合します。';
  await expect.poll(statusText).toBe(black);
  // 同じ結果でも、もう一度読み上げられるよう文を変える（いったん空にしてから入れ直す）。
  await page.getByRole('button', { name: '入れ替える' }).click();
  expect(await statusText()).toBe('');
  await expect.poll(statusText).toBe(`${black}\u00A0`);
});

test('typing after a commit cancels the pending announcement', async ({ page }) => {
  await openApp(page, PAGE);
  const fg = page.locator('#fg-text');
  await fg.fill('#000');
  await fg.press('Enter');
  await fg.press('End');
  await fg.pressSequentially('1');
  await expect(page.locator('#contrast-ratio')).not.toHaveText('21.00:1');
  await page.waitForTimeout(700);
  expect(await page.locator('#contrast-status').evaluate((el) => el.textContent)).toBe('');
});

test('announces the error of the field that was committed', async ({ page }) => {
  await openApp(page, PAGE);
  await setColor(page, 'fg', '#12');
  await expect(page.locator('#contrast-status')).toHaveText(/^文字色: /);
  await setColor(page, 'bg', 'xyz');
  await expect(page.locator('#contrast-status')).toHaveText(/^背景色: 背景色として読み取れません。/);
});

test('controls do not autofill and the form carries no input', async ({ page }) => {
  await openApp(page, PAGE);
  const missing = await page.evaluate(() =>
    [...document.querySelectorAll('input, select, textarea')].filter((el) => el.getAttribute('autocomplete') !== 'off').map((el) => el.id),
  );
  expect(missing).toEqual([]);
  const entries = await page.evaluate(() => [...new FormData(document.querySelector('#contrast-form')).entries()]);
  expect(entries).toEqual([]);
});

test('input never appears in any request, URL or storage', async ({ page }) => {
  const { requests } = await openApp(page, PAGE);
  const marker = '#c0ffee';
  await setColor(page, 'fg', marker);
  await setColor(page, 'bg', 'rgb(1 2 3)');
  await page.locator('#bg-picker').fill('#0badd0');
  await expect(page.locator('#contrast-ratio')).not.toHaveText('—');
  await page.waitForTimeout(300);
  for (const request of requests) {
    for (const value of ['c0ffee', 'rgb(1', '0badd0']) {
      expect(decodeURIComponent(request.url())).not.toContain(value);
      expect(request.postData() ?? '').not.toContain(value);
    }
  }
  expect(page.url()).toMatch(/\/contrast$/);
  const stored = await page.evaluate(async () => [
    localStorage.length,
    sessionStorage.length,
    document.cookie,
    (await indexedDB.databases()).length,
  ]);
  expect(stored).toEqual([0, 0, '', 0]);
});

test('no CSP violations while checking colors', async ({ page }) => {
  await openApp(page, PAGE);
  await setColor(page, 'fg', 'oklch(0.5 0.2 30)');
  await page.locator('#bg-picker').fill('#ffeecc');
  await page.getByRole('button', { name: '入れ替える' }).click();
  await setColor(page, 'bg', 'bad');
  expect(await getViolations(page)).toEqual([]);
});

test('works offline after visiting the top page', async ({ page, context, baseURL }) => {
  // トップだけを開いた後でも、プリキャッシュ済みの Contrast ツールがオフラインで動くこと。
  // .html の URL は、オンラインでのサーバーと同じく SW が /contrast へ転送する（クエリは引き継ぐ）。
  await openControlled(page);
  await context.setOffline(true);
  for (const [path, target] of [
    ['./contrast.html', './contrast'],
    ['./contrast.html?x=1', './contrast?x=1'],
    ['./contrast', './contrast'],
  ]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(new URL(target, baseURL).href);
    await expect(page, path).toHaveTitle('Contrast - Kozo Tools');
  }
  await page.locator('#fg-text').fill('#000');
  await expect(page.locator('#contrast-ratio')).toHaveText('21.00:1');
});

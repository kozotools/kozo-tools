import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';

const PAGE = './diff.html';

/** 2 つの欄に入力して比較する。 */
async function compare(page, before, after, via = 'click') {
  await page.locator('#diff-before').fill(before);
  await page.locator('#diff-after').fill(after);
  if (via === 'shortcut') {
    await page.locator('#diff-after').press('ControlOrMeta+Enter');
  } else {
    await page.getByRole('button', { name: '比較', exact: true }).click();
  }
}

/** 表の各行のセルの文字列（読み上げ用の隠しテキストを含む）。 */
function rows(page) {
  return page.locator('.diff-table tbody tr').evaluateAll((trs) =>
    trs.map((tr) => [...tr.cells].map((td) => td.textContent)),
  );
}

const LINES = Array.from({ length: 20 }, (_, i) => `line ${i}`);

test('shows the tool with navigation', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page).toHaveTitle('DIFF KOZO - Kozo Tools');
  await expect(page.getByLabel('変更前')).toBeVisible();
  await expect(page.getByLabel('変更後')).toBeVisible();
  await expect(page.getByText('入力内容はこの端末の中だけで処理され、どこにも送信されません。')).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'ツール' });
  await expect(nav.getByRole('link', { name: 'DIFF KOZO' })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('link', { name: 'JSON KOZO' }).click();
  await expect(page).toHaveTitle('JSON KOZO - Kozo Tools');
  await page.getByRole('navigation', { name: 'ツール' }).getByRole('link', { name: 'DIFF KOZO' }).click();
  await expect(page).toHaveTitle('DIFF KOZO - Kozo Tools');
});

test('every page links to every tool in the same order', async ({ page }) => {
  const tools = [
    ['QR KOZO', './'],
    ['JSON KOZO', 'json.html'],
    ['CONTRAST KOZO', 'contrast.html'],
    ['PASSWORD KOZO', 'password.html'],
    ['DIFF KOZO', 'diff.html'],
    ['URL KOZO', 'url.html'],
    ['SVG KOZO', 'svg.html'],
    ['RATIO KOZO', 'ratio.html'],
  ];
  for (const [current, path] of tools) {
    await openApp(page, path);
    const links = page.getByRole('navigation', { name: 'ツール' }).getByRole('link');
    expect(await links.evaluateAll((as) => as.map((a) => [a.textContent, a.getAttribute('href')]))).toEqual(tools);
    await expect(links.and(page.locator('[aria-current="page"]'))).toHaveText(current);
  }
});

test('shows changes side by side with changed words marked', async ({ page }) => {
  await openApp(page, PAGE);
  await compare(page, 'a\nThe quick brown fox\nc\nremoved', 'a\nThe quick red fox\nc\nadded\nmore');
  await expect(page.locator('#diff-status')).toHaveText('追加 3 行、削除 2 行。');
  expect(await rows(page)).toEqual([
    ['1', '', 'a', '1', '', 'a'],
    ['2', '-削除', 'The quick brown fox', '2', '+追加', 'The quick red fox'],
    ['3', '', 'c', '3', '', 'c'],
    ['4', '-削除', 'removed', '4', '+追加', 'added'],
    ['', '', '', '5', '+追加', 'more'],
  ]);
  await expect(page.locator('.diff-table del')).toHaveText(['brown']);
  await expect(page.locator('.diff-table ins')).toHaveText(['red']);
  await expect(page.getByRole('columnheader')).toHaveText(['変更前の行', '種類', '変更前', '変更後の行', '種類', '変更後']);
  expect(page.url()).toMatch(/diff\.html$/);
});

test('marks changed words in Japanese text', async ({ page }) => {
  await openApp(page, PAGE);
  await compare(page, '今日は晴れです。', '今日は雨です。', 'shortcut');
  await expect(page.locator('.diff-table del')).toHaveText(['晴れ']);
  await expect(page.locator('.diff-table ins')).toHaveText(['雨']);
});

test('changing options re-renders the compared text, not the edited input', async ({ page }) => {
  await openApp(page, PAGE);
  await compare(page, 'a\nb', 'a\nc');
  await page.locator('#diff-after').fill('something else');
  await page.getByLabel('表示').focus();
  await page.getByLabel('表示').selectOption('unified');
  await expect(page.getByLabel('表示')).toBeFocused();
  expect(await rows(page)).toEqual([
    ['1', '1', '', 'a'],
    ['2', '', '-削除', 'b'],
    ['', '2', '+追加', 'c'],
  ]);
  await expect(page.getByRole('columnheader')).toHaveText(['変更前の行', '変更後の行', '種類', '内容']);
  await expect(page.locator('#diff-status')).toHaveText('追加 1 行、削除 1 行。');
});

test('can ignore whitespace differences', async ({ page }) => {
  await openApp(page, PAGE);
  await compare(page, 'if (x) {\n  y();\n}', 'if (x) {\n\ty( );\n}');
  await expect(page.locator('#diff-status')).toHaveText('追加 1 行、削除 1 行。');
  await page.getByLabel('空白の違いを無視').check();
  await expect(page.locator('#diff-status')).toHaveText('違いはありません。');
  await expect(page.locator('#diff-result')).toBeHidden();
  await page.getByLabel('空白の違いを無視').uncheck();
  await expect(page.locator('.diff-table')).toBeVisible();
});

test('folds unchanged lines far from changes', async ({ page }) => {
  await openApp(page, PAGE);
  const after = LINES.map((line, i) => (i === 10 ? 'changed' : line));
  await compare(page, LINES.join('\n'), after.join('\n'));
  await expect(page.locator('.diff-fold')).toHaveText(['7 行省略', '6 行省略']);
  await expect(page.locator('.diff-table tbody tr')).toHaveCount(2 + 7);
  await page.getByLabel('変更のない行を省略').uncheck();
  await expect(page.locator('.diff-fold')).toHaveCount(0);
  await expect(page.locator('.diff-table tbody tr')).toHaveCount(20);
});

test('reports identical texts and final newline differences', async ({ page }) => {
  await openApp(page, PAGE);
  await compare(page, 'same\ntext', 'same\ntext');
  await expect(page.locator('#diff-status')).toHaveText('違いはありません。');
  await expect(page.locator('#diff-result')).toBeHidden();
  await compare(page, 'same\ntext', 'same\ntext\n');
  await expect(page.locator('#diff-status')).toHaveText('末尾の改行の有無だけが違います。');
  await compare(page, 'same\ntext', 'same\nnext\n');
  await expect(page.locator('#diff-status')).toHaveText('追加 1 行、削除 1 行。末尾の改行の有無も違います。');
});

test('compares against empty text', async ({ page }) => {
  await openApp(page, PAGE);
  await compare(page, '', 'new\nfile');
  await expect(page.locator('#diff-status')).toHaveText('追加 2 行、削除 0 行。');
  await compare(page, '', '');
  await expect(page.locator('#diff-status')).toHaveText('違いはありません。');
});

test('Ctrl/Cmd+Enter does nothing while an IME is composing', async ({ page }) => {
  await openApp(page, PAGE);
  await page.locator('#diff-before').fill('a');
  const prevented = await page.locator('#diff-before').evaluate((el) => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, metaKey: true, isComposing: true, bubbles: true, cancelable: true });
    el.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false);
  await page.waitForTimeout(200);
  await expect(page.locator('#diff-status')).toHaveText('');
});

test('compares large texts', async ({ page }) => {
  await openApp(page, PAGE);
  await page.evaluate(() => {
    const lines = Array.from({ length: 50000 }, (_, i) => `line ${i}`);
    document.querySelector('#diff-before').value = lines.join('\n');
    document.querySelector('#diff-after').value = lines.map((l, i) => (i % 5000 === 0 ? `${l}!` : l)).join('\n');
  });
  await page.getByRole('button', { name: '比較', exact: true }).click();
  await expect(page.locator('#diff-status')).toHaveText('追加 10 行、削除 10 行。');
  await expect(page.locator('.diff-table')).toHaveAttribute('data-digits', '5');
  await expect(page.locator('.diff-table ins')).toHaveCount(10);
});

test('a huge added text against empty text is shown, up to the row limit', async ({ page }) => {
  const errors = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await openApp(page, PAGE);
  await page.evaluate(() => {
    document.querySelector('#diff-after').value = Array.from({ length: 200000 }, (_, i) => `log ${i}`).join('\n');
  });
  await page.getByRole('button', { name: '比較', exact: true }).click();
  await expect(page.locator('#diff-status')).toHaveText('追加 200000 行、削除 0 行。先頭の 5,000 行だけを表示しています。');
  await expect(page.locator('#diff-status')).toHaveAttribute('data-state', 'warning');
  await expect(page.locator('.diff-table tbody tr')).toHaveCount(5001);
  await expect(page.locator('.diff-table tbody tr').last()).toHaveText('以降の 195,000 行は表示していません');
  expect(errors).toEqual([]);
});

test('very different texts skip word marks and keep the row limit', async ({ page }) => {
  await openApp(page, PAGE);
  await page.evaluate(() => {
    document.querySelector('#diff-before').value = Array.from({ length: 30000 }, (_, i) => `alpha ${i} same words here`).join('\n');
    document.querySelector('#diff-after').value = Array.from({ length: 30000 }, (_, i) => `beta ${i} same words here`).join('\n');
  });
  await page.getByRole('button', { name: '比較', exact: true }).click();
  await expect(page.locator('#diff-status')).toContainText('最小の差分になっていない箇所があります。');
  await expect(page.locator('.diff-table tbody tr')).toHaveCount(5001);
  // 上限を超えた差分では、無関係な行どうしの単語の差分は求めない。
  await expect(page.locator('.diff-table :is(del, ins)')).toHaveCount(0);
  await page.getByLabel('表示').selectOption('unified');
  await expect(page.locator('.diff-table tbody tr')).toHaveCount(5001);
});

test('controls do not autofill and option labels are not bold', async ({ page }) => {
  await openApp(page, PAGE);
  const missing = await page.evaluate(() =>
    [...document.querySelectorAll('input, select, textarea')].filter((el) => el.getAttribute('autocomplete') !== 'off').map((el) => el.id),
  );
  expect(missing).toEqual([]);
  for (const label of await page.locator('.diff-option').all()) {
    expect(await label.evaluate((el) => getComputedStyle(el).fontWeight)).toBe('400');
  }
});

test('input never appears in any request, URL or storage', async ({ page }) => {
  const { requests } = await openApp(page, PAGE);
  const marker = 'kozo-secret-diff-5a7b';
  await compare(page, `before ${marker}`, `after ${marker}`);
  await expect(page.locator('.diff-table')).toBeVisible();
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
  const entries = await page.evaluate(() => [...new FormData(document.querySelector('#diff-form')).entries()]);
  expect(entries).toEqual([]);
});

test('no CSP violations while comparing', async ({ page }) => {
  await openApp(page, PAGE);
  await compare(page, 'a\nb', 'a\nc');
  await page.getByLabel('表示').selectOption('unified');
  expect(await getViolations(page)).toEqual([]);
});

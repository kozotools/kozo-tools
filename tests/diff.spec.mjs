import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';
import { openControlled } from './helpers/service-worker.mjs';
import { TOOLS } from '../src/tools.js';

const PAGE = './diff';

/** 2 つの欄に入力する（入力に合わせて比較される）。 */
async function compare(page, before, after) {
  await page.locator('#diff-before').fill(before);
  await page.locator('#diff-after').fill(after);
}

/** スクリプトで 2 つの欄に値を入れ、input を送る（大きな入力用）。 */
async function setLarge(page, script) {
  await page.evaluate(script);
  await page.locator('#diff-after').dispatchEvent('input');
}

const viewButton = (page, name) => page.getByRole('group', { name: '表示' }).getByRole('button', { name, exact: true });

/** 表の各行のセルの文字列（読み上げ用の隠しテキストを含む）。 */
function rows(page) {
  return page.locator('.diff-table tbody tr').evaluateAll((trs) =>
    trs.map((tr) => [...tr.cells].map((td) => td.textContent)),
  );
}

const LINES = Array.from({ length: 20 }, (_, i) => `line ${i}`);

test('shows the tool with a link to the top page', async ({ page }) => {
  await openApp(page, PAGE);
  await expect(page).toHaveTitle('Diff - Kozo Tools');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Diff');
  await expect(page.getByLabel('変更前')).toBeVisible();
  await expect(page.getByLabel('変更後')).toBeVisible();
  // 入力がなければ結果の区画は出さない。
  await expect(page.locator('#diff-output')).toBeHidden();
  await expect(page.getByRole('button', { name: '比較' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Kozo Tools' }).click();
  await expect(page).toHaveTitle('Kozo Tools');
});

test('the top page links to every tool in order', async ({ page }) => {
  await openApp(page, './');
  const links = page.getByRole('navigation').getByRole('link');
  // 移行中は TOOLS にあるツールだけが並ぶ。全ツールの移行が済めば、この一覧と完全に一致する。
  const ALL = [
    ['QR', '/qr'],
    ['JSON', '/json'],
    ['Contrast', '/contrast'],
    ['Password', '/password'],
    ['Diff', '/diff'],
    ['URL', '/url'],
    ['SVG', '/svg'],
    ['Ratio', '/ratio'],
    ['Timestamp', '/timestamp'],
  ];
  expect(await links.evaluateAll((as) => as.map((a) => [a.textContent, a.getAttribute('href')]))).toEqual(
    ALL.slice(0, TOOLS.length),
  );
  expect(TOOLS.map((t) => [t.name, `/${t.slug}`])).toEqual(ALL.slice(0, TOOLS.length));
});

test('shows changes side by side with changed words marked', async ({ page }) => {
  await openApp(page, PAGE);
  await compare(page, 'a\nThe quick brown fox\nc\nremoved', 'a\nThe quick red fox\nc\nadded\nmore');
  await expect(page.locator('#diff-count')).toHaveText('削除 2 行・追加 3 行');
  await expect(page.locator('#diff-status')).toBeHidden();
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
  expect(page.url()).toMatch(/\/diff$/);
});

test('marks changed words in Japanese text', async ({ page }) => {
  await openApp(page, PAGE);
  await compare(page, '今日は晴れです。', '今日は雨です。');
  await expect(page.locator('.diff-table del')).toHaveText(['晴れ']);
  await expect(page.locator('.diff-table ins')).toHaveText(['雨']);
});

test('switching to one column re-renders without moving focus', async ({ page }) => {
  await openApp(page, PAGE);
  await compare(page, 'a\nb', 'a\nc');
  await viewButton(page, '1 列').click();
  await expect(viewButton(page, '1 列')).toBeFocused();
  await expect(viewButton(page, '1 列')).toHaveAttribute('aria-pressed', 'true');
  expect(await rows(page)).toEqual([
    ['1', '1', '', 'a'],
    ['2', '', '-削除', 'b'],
    ['', '2', '+追加', 'c'],
  ]);
  await expect(page.getByRole('columnheader')).toHaveText(['変更前の行', '変更後の行', '種類', '内容']);
});

test('on a narrow screen, changes are always shown in one column', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openApp(page, PAGE);
  await compare(page, 'a\nb', 'a\nc');
  await expect(page.getByRole('group', { name: '表示' })).toBeHidden();
  await expect(page.locator('.diff-table')).toHaveClass(/diff-table--unified/);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('.diff-table')).toHaveClass(/diff-table--split/);
});

test('announces the result only when an input is committed', async ({ page }) => {
  await openApp(page, PAGE);
  const announce = page.locator('#diff-announce');
  await compare(page, 'a\nb', 'a\nc');
  await page.waitForTimeout(700);
  await expect(announce).toHaveText('');
  await page.locator('#diff-after').blur();
  await expect(announce).toHaveText('削除 1 行・追加 1 行。');
  await page.locator('#diff-after').fill('a\nb');
  await expect(announce).toHaveText('');
  await page.locator('#diff-after').blur();
  await expect(announce).toHaveText('違いはありません。');
});

test('can ignore whitespace differences', async ({ page }) => {
  await openApp(page, PAGE);
  await compare(page, 'if (x) {\n  y();\n}', 'if (x) {\n\ty( );\n}');
  await expect(page.locator('#diff-count')).toHaveText('削除 1 行・追加 1 行');
  await page.getByLabel('空白を無視').check();
  await expect(page.locator('#diff-status')).toHaveText('違いはありません。');
  await expect(page.locator('#diff-result')).toBeHidden();
  await page.getByLabel('空白を無視').uncheck();
  await expect(page.locator('.diff-table')).toBeVisible();
});

test('folds unchanged lines far from changes', async ({ page }) => {
  await openApp(page, PAGE);
  const after = LINES.map((line, i) => (i === 10 ? 'changed' : line));
  await compare(page, LINES.join('\n'), after.join('\n'));
  await expect(page.locator('.diff-fold')).toHaveText(['7 行省略', '6 行省略']);
  await expect(page.locator('.diff-table tbody tr')).toHaveCount(2 + 7);
  await page.getByLabel('同じ行を省略').uncheck();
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
  await expect(page.locator('#diff-count')).toHaveText('削除 1 行・追加 1 行');
  await expect(page.locator('#diff-status')).toHaveText('末尾の改行の有無も違います。');
});

test('compares against empty text', async ({ page }) => {
  await openApp(page, PAGE);
  await compare(page, '', 'new\nfile');
  await expect(page.locator('#diff-count')).toHaveText('削除 0 行・追加 2 行');
  // 2 つとも空なら何も出さない。
  await compare(page, '', '');
  await expect(page.locator('#diff-output')).toBeHidden();
});

test('compares large texts', async ({ page }) => {
  await openApp(page, PAGE);
  await setLarge(page, () => {
    const lines = Array.from({ length: 50000 }, (_, i) => `line ${i}`);
    document.querySelector('#diff-before').value = lines.join('\n');
    document.querySelector('#diff-after').value = lines.map((l, i) => (i % 5000 === 0 ? `${l}!` : l)).join('\n');
  });
  await expect(page.locator('#diff-count')).toHaveText('削除 10 行・追加 10 行');
  await expect(page.locator('.diff-table')).toHaveAttribute('data-digits', '5');
  await expect(page.locator('.diff-table ins')).toHaveCount(10);
});

test('a huge added text against empty text is shown, up to the row limit', async ({ page }) => {
  const errors = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await openApp(page, PAGE);
  await setLarge(page, () => {
    document.querySelector('#diff-after').value = Array.from({ length: 200000 }, (_, i) => `log ${i}`).join('\n');
  });
  await expect(page.locator('#diff-count')).toHaveText('削除 0 行・追加 200000 行');
  await expect(page.locator('#diff-status')).toHaveText('先頭の 5,000 行だけを表示しています。');
  await expect(page.locator('#diff-status')).toHaveAttribute('data-state', 'warning');
  await expect(page.locator('.diff-table tbody tr')).toHaveCount(5001);
  await expect(page.locator('.diff-table tbody tr').last()).toHaveText('以降の 195,000 行は表示していません');
  expect(errors).toEqual([]);
});

test('very different texts skip word marks and keep the row limit', async ({ page }) => {
  await openApp(page, PAGE);
  await setLarge(page, () => {
    document.querySelector('#diff-before').value = Array.from({ length: 30000 }, (_, i) => `alpha ${i} same words here`).join('\n');
    document.querySelector('#diff-after').value = Array.from({ length: 30000 }, (_, i) => `beta ${i} same words here`).join('\n');
  });
  await expect(page.locator('#diff-status')).toContainText('最小の差分になっていない箇所があります。');
  await expect(page.locator('.diff-table tbody tr')).toHaveCount(5001);
  // 上限を超えた差分では、無関係な行どうしの単語の差分は求めない。
  await expect(page.locator('.diff-table :is(del, ins)')).toHaveCount(0);
  await viewButton(page, '1 列').click();
  await expect(page.locator('.diff-table tbody tr')).toHaveCount(5001);
});

test('controls do not autofill', async ({ page }) => {
  await openApp(page, PAGE);
  const missing = await page.evaluate(() =>
    [...document.querySelectorAll('input, select, textarea')].filter((el) => el.getAttribute('autocomplete') !== 'off').map((el) => el.id),
  );
  expect(missing).toEqual([]);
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
  await viewButton(page, '1 列').click();
  expect(await getViolations(page)).toEqual([]);
});

test('works offline after visiting the top page', async ({ page, context, baseURL }) => {
  // トップだけを開いた後でも、プリキャッシュ済みの Diff ツールがオフラインで動くこと。
  // .html の URL は、オンラインでのサーバーと同じく SW が /diff へ転送する（クエリは引き継ぐ）。
  await openControlled(page);
  await context.setOffline(true);
  for (const [path, target] of [
    ['./diff.html', './diff'],
    ['./diff.html?x=1', './diff?x=1'],
    ['./diff', './diff'],
  ]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(new URL(target, baseURL).href);
    await expect(page, path).toHaveTitle('Diff - Kozo Tools');
  }
  await page.locator('#diff-before').fill('a\nb');
  await page.locator('#diff-after').fill('a\nc');
  await expect(page.locator('#diff-count')).toHaveText('削除 1 行・追加 1 行');
});

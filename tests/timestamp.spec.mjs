import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';
import { openControlled } from './helpers/service-worker.mjs';

const PAGE = './timestamp';
// 2026-12-11 15:17:01.250（日本時間）。
const NOW = new Date('2026-12-11T06:17:01.250Z');

test.use({ timezoneId: 'Asia/Tokyo' });

/** 時計を NOW に止めてからページを開く。 */
async function open(page) {
  await page.clock.setFixedTime(NOW);
  return openApp(page, PAGE);
}

const fields = (page) => ({
  value: page.locator('#timestamp-value'),
  unit: page.locator('#timestamp-unit'),
  date: page.locator('#timestamp-date'),
});

/** タイムゾーンの切り替え（「この端末（…）」または「UTC」）。 */
const zoneButton = (page, name) => page.getByRole('group', { name: 'タイムゾーン' }).getByRole('button', { name, exact: name === 'UTC' });

test('shows the tool with the current time', async ({ page }) => {
  await open(page);
  await expect(page).toHaveTitle('Timestamp - Kozo Tools');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Timestamp');
  await expect(page.getByLabel('タイムスタンプ')).toHaveValue('1796969821');
  // 単位は桁数から見分けて、欄の中に示す。
  await expect(page.getByLabel('タイムスタンプ')).toHaveAccessibleDescription('秒');
  await expect(page.getByLabel('日時')).toHaveValue('2026-12-11 15:17:01');
  // 端末のタイムゾーンの名前を示す。
  await expect(zoneButton(page, 'この端末（Asia/Tokyo）')).toHaveAttribute('aria-pressed', 'true');
  await expect(zoneButton(page, 'UTC')).toHaveAttribute('aria-pressed', 'false');
  // 説明文は置かない。
  await expect(page.locator('main p:not(.visually-hidden, .notice, .k-error)')).toHaveCount(0);
  await page.getByRole('link', { name: 'Kozo Tools' }).click();
  await expect(page).toHaveTitle('Kozo Tools');
});

test('the two fields sit side by side, and stack on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  const { value, date } = fields(page);
  let [a, b] = [await value.boundingBox(), await date.boundingBox()];
  expect(Math.abs(a.y - b.y)).toBeLessThan(1);
  expect(b.x).toBeGreaterThan(a.x + a.width);
  await page.setViewportSize({ width: 375, height: 800 });
  [a, b] = [await value.boundingBox(), await date.boundingBox()];
  expect(b.y).toBeGreaterThan(a.y + a.height);
});

test('a timestamp becomes a date while typing', async ({ page }) => {
  await open(page);
  const { value, unit, date } = fields(page);
  await value.fill('0');
  await expect(date).toHaveValue('1970-01-01 09:00:00');
  await value.fill('1700000000.123456789');
  await expect(date).toHaveValue('2023-11-15 07:13:20.123456789');
  await value.fill('-1.5');
  await expect(date).toHaveValue('1970-01-01 08:59:58.5');
  await value.fill('　１７００００００００　');
  await expect(date).toHaveValue('2023-11-15 07:13:20');
  await expect(unit).toHaveText('秒');
  // 整数部が 12〜14 桁ならミリ秒として読む。
  await value.fill('1700000000123');
  await expect(date).toHaveValue('2023-11-15 07:13:20.123');
  await expect(unit).toHaveText('ミリ秒');
  await value.fill('99999999999');
  await expect(date).toHaveValue('5138-11-16 18:46:39');
  await expect(unit).toHaveText('秒');
});

test('the unit cannot be told apart past 14 integer digits', async ({ page }) => {
  await open(page);
  const { value, unit, date } = fields(page);
  await value.fill('100000000000000');
  await value.blur();
  await expect(page.locator('#timestamp-value-error')).toHaveText('⚠ 桁が多すぎて、秒かミリ秒かを見分けられません（整数部は 14 桁まで）。');
  await expect(date).toHaveValue('');
  await expect(unit).toHaveText('');
});

test('a date becomes a timestamp while typing', async ({ page }) => {
  await open(page);
  const { value, unit, date } = fields(page);
  for (const text of [
    '2023-11-15 07:13:20',
    '2023/11/15 07:13:20',
    '2023年11月15日 07:13:20',
    '２０２３－１１－１５　０７：１３：２０',
    '2023-11-14T22:13:20Z',
    '2023-11-14T17:13:20-05:00',
  ]) {
    await date.fill(text);
    await expect(value, text).toHaveValue('1700000000');
  }
  await date.fill('2023-11-15');
  await expect(value).toHaveValue('1699974000');
  await date.fill('2023-11-15 07:13:20.5');
  await expect(value).toHaveValue('1700000000.5');
  await expect(unit).toHaveText('秒');
  // 日時からは、最後にタイムスタンプの欄で見分けた単位で書く。
  await value.fill('1700000000000');
  await date.fill('2023-11-15 07:13:20.5');
  await expect(value).toHaveValue('1700000000500');
  await expect(unit).toHaveText('ミリ秒');
});

test('the time zone reformats the current time', async ({ page }) => {
  await open(page);
  const { value, date } = fields(page);
  await zoneButton(page, 'UTC').click();
  await expect(value).toHaveValue('1796969821');
  await expect(date).toHaveValue('2026-12-11 06:17:01');
  await expect(zoneButton(page, 'UTC')).toBeFocused();
});

test('the time zone rewrites the other field from the one that was typed', async ({ page }) => {
  await open(page);
  const { value, date } = fields(page);
  await value.fill('1700000000');
  await zoneButton(page, 'UTC').click();
  await expect(value).toHaveValue('1700000000');
  await expect(date).toHaveValue('2023-11-14 22:13:20');
  await expect(zoneButton(page, 'UTC')).toBeFocused();

  await date.fill('2023-11-14 22:13:20');
  await expect(value).toHaveValue('1700000000');
  await zoneButton(page, 'この端末').click();
  await expect(date).toHaveValue('2023-11-14 22:13:20');
  await expect(value).toHaveValue('1699967600');
  // 日時に UTC との差を書いたときは、タイムゾーンの選択より優先する。
  await date.fill('2023-11-14 22:13:20Z');
  await expect(value).toHaveValue('1700000000');
});

test('the zone buttons keep their widths whichever is selected', async ({ page }) => {
  await open(page);
  const group = page.getByRole('group', { name: 'タイムゾーン' });
  // 端末のタイムゾーンの名前はスクリプトで入れる。その名前でも、通常と太字の両方の幅を先に取っておく。
  const widths = () => group.locator('button').evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().width));
  const first = await widths();
  for (const name of ['UTC', 'この端末']) {
    await zoneButton(page, name).click();
    await expect(zoneButton(page, name)).toHaveAttribute('aria-pressed', 'true');
    expect(await widths()).toEqual(first);
  }
  await expect(zoneButton(page, 'この端末')).toHaveAccessibleName('この端末（Asia/Tokyo）');
});

test('errors are shown after the value is committed, and cleared when fixed', async ({ page }) => {
  await open(page);
  const { value, date } = fields(page);
  const valueError = page.locator('#timestamp-value-error');
  await value.fill('1e3');
  // 入力中はエラーを出さない（:user-invalid）が、もう一方の欄は空にする。
  await expect(valueError).toBeHidden();
  await expect(value).toHaveAttribute('aria-invalid', 'false');
  await expect(date).toHaveValue('');
  await value.press('Enter');
  await expect(valueError).toBeVisible();
  await expect(valueError).toHaveText('⚠ タイムスタンプは 1700000000 や -1.5 のように数字で入力してください。');
  await expect(value).toHaveAttribute('aria-invalid', 'true');
  await expect(value).toHaveAttribute('aria-describedby', 'timestamp-unit timestamp-value-error');
  await expect(page.locator('#timestamp-status')).toHaveText(
    'タイムスタンプ: タイムスタンプは 1700000000 や -1.5 のように数字で入力してください。',
  );
  await value.fill('1');
  await expect(valueError).toBeHidden();
  await expect(value).toHaveAttribute('aria-invalid', 'false');
  await expect(value).toHaveAttribute('aria-describedby', 'timestamp-unit');
  await expect(date).toHaveValue('1970-01-01 09:00:01');

  for (const [text, message] of [
    ['2026-02-30', '存在しない日時です。'],
    ['2026-12-11 25:00', '存在しない日時です。'],
    ['昨日', '日時は 2026-12-11 15:30:00 のように入力してください。'],
    ['2026-12-11 15:30:00.1234567891', '秒の小数点以下は 9 桁（ナノ秒）までにしてください。'],
    ['0000-01-01', '年は 0001〜9999 にしてください。'],
  ]) {
    await date.fill(text);
    await date.blur();
    await expect(page.locator('#timestamp-date-error'), text).toHaveText(`⚠ ${message}`);
    await expect(page.locator('#timestamp-date-error')).toBeVisible();
    await expect(date).toHaveAttribute('aria-invalid', 'true');
    await expect(value).toHaveValue('');
  }
  // もう一方の欄に入力すると、この欄は結果で書き直され、エラーも消える。
  await value.fill('0');
  await expect(date).toHaveValue('1970-01-01 09:00:00');
  await expect(page.locator('#timestamp-date-error')).toBeHidden();
  await expect(date).toHaveAttribute('aria-invalid', 'false');
});

test('timestamp precision errors follow the detected unit', async ({ page }) => {
  await open(page);
  const { value } = fields(page);
  const error = page.locator('#timestamp-value-error');
  await value.fill('1.0000000001');
  await value.blur();
  await expect(error).toHaveText('⚠ 小数点以下は 9 桁（ナノ秒）までにしてください。');
  await value.fill('1700000000000.0000001');
  await value.blur();
  await expect(error).toHaveText('⚠ 小数点以下は 6 桁（ナノ秒）までにしてください。');
});

test('an empty field empties the other one and shows no error', async ({ page }) => {
  await open(page);
  const { value, unit, date } = fields(page);
  await value.fill('');
  await value.blur();
  await expect(date).toHaveValue('');
  await expect(page.locator('#timestamp-value-error')).toBeHidden();
  await expect(value).toHaveAttribute('aria-invalid', 'false');
  await expect(unit).toHaveText('');
  await date.fill('2000-01-01');
  await date.fill('  ');
  await date.blur();
  await expect(value).toHaveValue('');
  await expect(page.locator('#timestamp-date-error')).toBeHidden();
});

test('the current time button sets both fields again', async ({ page }) => {
  await open(page);
  const { value, unit, date } = fields(page);
  await value.fill('1700000000000');
  await date.fill('2000-01-01');
  await page.clock.setFixedTime(new Date('2027-01-01T00:00:00.500Z'));
  await page.getByRole('button', { name: '現在時刻' }).click();
  // 現在時刻は、いまの単位（最後に見分けた単位）で書く。
  await expect(value).toHaveValue('1798761600500');
  await expect(date).toHaveValue('2027-01-01 09:00:00.5');
  await expect(unit).toHaveText('ミリ秒');
  await expect.poll(() => page.locator('#timestamp-status').evaluate((el) => el.textContent)).toBe(
    'タイムスタンプ 1798761600500 ミリ秒、日時 2027-01-01 09:00:00.5',
  );
  // その後のタイムゾーンの切り替えは、同じ時刻を書き直す。
  await zoneButton(page, 'UTC').click();
  await expect(value).toHaveValue('1798761600500');
  await expect(date).toHaveValue('2027-01-01 00:00:00.5');
});

test('announces the result only when a value is committed', async ({ page }) => {
  await open(page);
  const { value, date } = fields(page);
  const status = page.locator('#timestamp-status');
  const statusText = () => status.evaluate((el) => el.textContent);
  await expect(status).toHaveRole('status');
  await page.waitForTimeout(700);
  expect(await statusText()).toBe('');
  await value.fill('1700000000');
  await page.waitForTimeout(700);
  expect(await statusText()).toBe('');
  await value.press('Enter');
  await expect.poll(statusText).toBe('日時 2023-11-15 07:13:20');
  await zoneButton(page, 'UTC').click();
  await expect.poll(statusText).toBe('日時 2023-11-14 22:13:20');
  await date.fill('2023-11-14 22:13:21');
  await date.press('Enter');
  await expect.poll(statusText).toBe('タイムスタンプ 1700000001 秒');
  // 入力を続けると、待っている読み上げは取り消す。
  await date.fill('2023-11-14 22:13:22');
  await date.press('Enter');
  await date.press('End');
  await date.pressSequentially('.5');
  await page.waitForTimeout(700);
  expect(await statusText()).toBe('');
});

test.describe('in a time zone with daylight saving time', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('local dates follow the offset of their own date', async ({ page }) => {
    await open(page);
    const { value, date } = fields(page);
    await expect(zoneButton(page, 'この端末（America/New_York）')).toHaveAttribute('aria-pressed', 'true');
    await expect(date).toHaveValue('2026-12-11 01:17:01');
    await value.fill('1690000000');
    await expect(date).toHaveValue('2023-07-22 00:26:40');
    // 2 回ある時刻は早いほう、存在しない時刻は 1 時間後（Date と同じ）。
    await date.fill('2026-11-01 01:30');
    await expect(value).toHaveValue('1793511000');
    await date.fill('2026-03-08 02:30');
    await expect(value).toHaveValue('1772955000');
  });
});

test('controls do not autofill and the form carries no input', async ({ page }) => {
  await open(page);
  const missing = await page.evaluate(() =>
    [...document.querySelectorAll('input, select, textarea')].filter((el) => el.getAttribute('autocomplete') !== 'off').map((el) => el.id),
  );
  expect(missing).toEqual([]);
  const entries = await page.evaluate(() => [...new FormData(document.querySelector('#timestamp-form')).entries()]);
  expect(entries).toEqual([]);
});

test('input never appears in any request, URL or storage, and Enter submits nothing', async ({ page }) => {
  const { requests } = await open(page);
  const { value, date } = fields(page);
  await value.fill('1234567890.987');
  await value.press('Enter');
  await expect(date).toHaveValue('2009-02-14 08:31:30.987');
  await date.fill('2001-02-03 04:05:06');
  await date.press('Enter');
  await expect(value).toHaveValue('981140706');
  await page.waitForTimeout(300);
  for (const request of requests) {
    for (const marker of ['1234567890', '2001-02-03', '981140706']) {
      expect(decodeURIComponent(request.url())).not.toContain(marker);
      expect(request.postData() ?? '').not.toContain(marker);
    }
  }
  expect(page.url()).toMatch(/\/timestamp$/);
  const stored = await page.evaluate(async () => [
    localStorage.length,
    sessionStorage.length,
    document.cookie,
    (await indexedDB.databases()).length,
  ]);
  expect(stored).toEqual([0, 0, '', 0]);
  expect(await getViolations(page)).toEqual([]);
});

test('works offline after visiting the top page', async ({ page, context, baseURL }) => {
  // トップだけを開いた後でも、プリキャッシュ済みの Timestamp ツールがオフラインで動くこと。
  // .html の URL は、オンラインでのサーバーと同じく SW が /timestamp へ転送する（クエリは引き継ぐ）。
  await openControlled(page);
  await context.setOffline(true);
  for (const [path, target] of [
    ['./timestamp.html', './timestamp'],
    ['./timestamp.html?x=1', './timestamp?x=1'],
    ['./timestamp', './timestamp'],
  ]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(new URL(target, baseURL).href);
    await expect(page, path).toHaveTitle('Timestamp - Kozo Tools');
  }
  await page.getByRole('button', { name: 'UTC', exact: true }).click();
  await page.locator('#timestamp-value').fill('1700000000');
  await expect(page.locator('#timestamp-date')).toHaveValue('2023-11-14 22:13:20');
});

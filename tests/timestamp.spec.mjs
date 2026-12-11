import { test, expect } from '@playwright/test';
import { openApp, getViolations } from './helpers/page.mjs';

const PAGE = './timestamp.html';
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
  zone: page.locator('#timestamp-zone'),
});

test('shows the tool with the current time and navigation', async ({ page }) => {
  await open(page);
  await expect(page).toHaveTitle('TIMESTAMP KOZO - Kozo Tools');
  await expect(page.getByLabel('タイムスタンプ')).toHaveValue('1796969821');
  await expect(page.getByLabel('単位')).toHaveValue('s');
  await expect(page.getByLabel('日時')).toHaveValue('2026-12-11 15:17:01');
  await expect(page.getByLabel('タイムゾーン')).toHaveValue('local');
  // 端末のタイムゾーンの名前を示す。
  await expect(page.getByLabel('タイムゾーン').locator('option:checked')).toHaveText('Asia/Tokyo');
  // 説明文は置かない。
  await expect(page.locator('main p:not(.visually-hidden, .notice)')).toHaveCount(0);

  const nav = page.getByRole('navigation', { name: 'ツール' });
  await expect(nav.getByRole('link', { name: 'TIMESTAMP KOZO' })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('link', { name: 'RATIO KOZO' }).click();
  await expect(page).toHaveTitle('RATIO KOZO - Kozo Tools');
  await page.getByRole('navigation', { name: 'ツール' }).getByRole('link', { name: 'TIMESTAMP KOZO' }).click();
  await expect(page).toHaveTitle('TIMESTAMP KOZO - Kozo Tools');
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
  await unit.selectOption('ms');
  await value.fill('1700000000123');
  await expect(date).toHaveValue('2023-11-15 07:13:20.123');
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
  await unit.selectOption('ms');
  await expect(value).toHaveValue('1700000000500');
});

test('the unit reformats the current time, or rereads a typed timestamp', async ({ page }) => {
  await open(page);
  const { value, unit, date } = fields(page);
  // 「現在時刻」のままなら、同じ時刻を新しい単位で書く。
  await unit.focus();
  await unit.selectOption('ms');
  await expect(value).toHaveValue('1796969821250');
  await expect(date).toHaveValue('2026-12-11 15:17:01.25');
  await expect(unit).toBeFocused();
  await unit.selectOption('s');
  await expect(value).toHaveValue('1796969821');
  await expect(date).toHaveValue('2026-12-11 15:17:01');

  // 入力したタイムスタンプは、その数を新しい単位で読み直す。
  await value.fill('1700000000000');
  await value.blur();
  await expect(page.locator('#timestamp-value-error')).toHaveText('⚠ 0001〜9999 年の範囲を超えています。');
  await expect(date).toHaveValue('');
  await unit.selectOption('ms');
  await expect(value).toHaveValue('1700000000000');
  await expect(date).toHaveValue('2023-11-15 07:13:20');
  await expect(page.locator('#timestamp-value-error')).toBeHidden();
  await expect(value).toHaveAttribute('aria-invalid', 'false');
});

test('the time zone rewrites the other field from the one that was typed', async ({ page }) => {
  await open(page);
  const { value, date, zone } = fields(page);
  await value.fill('1700000000');
  await zone.focus();
  await zone.selectOption('utc');
  await expect(value).toHaveValue('1700000000');
  await expect(date).toHaveValue('2023-11-14 22:13:20');
  await expect(zone).toBeFocused();

  await date.fill('2023-11-14 22:13:20');
  await expect(value).toHaveValue('1700000000');
  await zone.selectOption('local');
  await expect(date).toHaveValue('2023-11-14 22:13:20');
  await expect(value).toHaveValue('1699967600');
  // 日時に UTC との差を書いたときは、タイムゾーンの選択より優先する。
  await date.fill('2023-11-14 22:13:20Z');
  await expect(value).toHaveValue('1700000000');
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
  await expect(value).toHaveAttribute('aria-describedby', 'timestamp-value-error');
  await expect(page.locator('#timestamp-status')).toHaveText(
    'タイムスタンプ: タイムスタンプは 1700000000 や -1.5 のように数字で入力してください。',
  );
  await value.fill('1');
  await expect(valueError).toBeHidden();
  await expect(value).toHaveAttribute('aria-invalid', 'false');
  await expect(value).not.toHaveAttribute('aria-describedby');
  await expect(date).toHaveValue('1970-01-01 09:00:01');

  for (const [text, message] of [
    ['', '日時を入力してください。'],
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

test('timestamp errors for precision and range follow the unit', async ({ page }) => {
  await open(page);
  const { value, unit } = fields(page);
  const error = page.locator('#timestamp-value-error');
  await value.fill('1.0000000001');
  await value.blur();
  await expect(error).toHaveText('⚠ 小数点以下は 9 桁（ナノ秒）までにしてください。');
  await unit.selectOption('ms');
  await expect(error).toHaveText('⚠ 小数点以下は 6 桁（ナノ秒）までにしてください。');
  await value.fill('');
  await value.blur();
  await expect(error).toHaveText('⚠ タイムスタンプを入力してください。');
});

test('the current time button sets both fields again', async ({ page }) => {
  await open(page);
  const { value, unit, date } = fields(page);
  await date.fill('2000-01-01');
  await unit.selectOption('ms');
  await page.clock.setFixedTime(new Date('2027-01-01T00:00:00.500Z'));
  await page.getByRole('button', { name: '現在時刻' }).click();
  await expect(value).toHaveValue('1798761600500');
  await expect(date).toHaveValue('2027-01-01 09:00:00.5');
  await expect.poll(() => page.locator('#timestamp-status').evaluate((el) => el.textContent)).toBe(
    'タイムスタンプ 1798761600500、日時 2027-01-01 09:00:00.5',
  );
  // その後の単位の切り替えは、同じ時刻を書き直す。
  await unit.selectOption('s');
  await expect(value).toHaveValue('1798761600');
});

test('announces the result only when a value is committed', async ({ page }) => {
  await open(page);
  const { value, date, zone } = fields(page);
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
  await zone.selectOption('utc');
  await expect.poll(statusText).toBe('日時 2023-11-14 22:13:20');
  await date.fill('2023-11-14 22:13:21');
  await date.press('Enter');
  await expect.poll(statusText).toBe('タイムスタンプ 1700000001');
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
    await expect(page.getByLabel('タイムゾーン').locator('option:checked')).toHaveText('America/New_York');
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
  expect(page.url()).toMatch(/timestamp\.html$/);
  const stored = await page.evaluate(async () => [
    localStorage.length,
    sessionStorage.length,
    document.cookie,
    (await indexedDB.databases()).length,
  ]);
  expect(stored).toEqual([0, 0, '', 0]);
  expect(await getViolations(page)).toEqual([]);
});

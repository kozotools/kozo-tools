// src/lib/unix-time.js の単体テスト（ブラウザを使わず Node の Vitest で実行する）。
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  LOCAL,
  UTC,
  dateTimeToTimestamp,
  detectUnit,
  formatTimestamp,
  nowTimestamp,
  parseDateTime,
  parseTimestamp,
  timestampToDateTime,
} from '../../src/lib/unix-time.js';

/** 固定の差のタイムゾーン（ミリ秒）。 */
const fixed = (offsetMs) => ({ offsetAt: () => offsetMs });
const JST = fixed(9 * 3_600_000);
const toDate = (text, unit = 's', zone = UTC) => timestampToDateTime(text, unit, zone);
const toTimestamp = (text, unit = 's', zone = UTC) => dateTimeToTimestamp(text, unit, zone);

test('timestamps in seconds and milliseconds to dates', () => {
  expect(toDate('0')).toEqual({ text: '1970-01-01 00:00:00' });
  expect(toDate('1700000000')).toEqual({ text: '2023-11-14 22:13:20' });
  expect(toDate('1700000000', 's', JST)).toEqual({ text: '2023-11-15 07:13:20' });
  expect(toDate('1700000000123', 'ms')).toEqual({ text: '2023-11-14 22:13:20.123' });
  expect(toDate('1700000000000', 'ms')).toEqual({ text: '2023-11-14 22:13:20' });
});

test('fractions and negative timestamps are exact, down to nanoseconds', () => {
  expect(toDate('-1.5')).toEqual({ text: '1969-12-31 23:59:58.5' });
  expect(toDate('1700000000.123456789')).toEqual({ text: '2023-11-14 22:13:20.123456789' });
  expect(toDate('1700000000000.5', 'ms')).toEqual({ text: '2023-11-14 22:13:20.0005' });
  expect(toDate('-0.000000001')).toEqual({ text: '1969-12-31 23:59:59.999999999' });
  // 末尾の 0 は精度に数えない。
  expect(toDate('1.5000000000000')).toEqual({ text: '1970-01-01 00:00:01.5' });
  expect(toDate('1.0000000001')).toEqual({ error: 'precision' });
  expect(toDate('1.0000001', 'ms')).toEqual({ error: 'precision' });
});

test('reads full-width digits, signs and surrounding whitespace', () => {
  expect(parseTimestamp('　１７００００００００．５　', 's')).toEqual({ ns: 1_700_000_000_500_000_000n });
  expect(parseTimestamp('\u22121', 's')).toEqual({ ns: -1_000_000_000n });
  expect(parseTimestamp('+.5', 's')).toEqual({ ns: 500_000_000n });
  expect(parseTimestamp('5.', 'ms')).toEqual({ ns: 5_000_000n });
  expect(parseTimestamp('007', 's')).toEqual({ ns: 7_000_000_000n });
});

test('rejects what is not a plain decimal number', () => {
  for (const text of ['1e3', '.', '-', '1.2.3', '1,000', '1 000', '0x10', 'abc', '--1', 'Infinity']) {
    expect(parseTimestamp(text, 's'), text).toEqual({ error: 'invalid' });
  }
  expect(parseTimestamp('   ', 's')).toEqual({ error: 'empty' });
  expect(() => parseTimestamp('1', 'us')).toThrow(RangeError);
});

test('years 0001 to 9999 in the chosen time zone', () => {
  expect(toDate('253402300799.999999999')).toEqual({ text: '9999-12-31 23:59:59.999999999' });
  expect(toDate('253402300800')).toEqual({ error: 'range' });
  expect(toDate('-62135596800')).toEqual({ text: '0001-01-01 00:00:00' });
  expect(toDate('-62135596800.000000001')).toEqual({ error: 'range' });
  // 範囲はタイムゾーンでの年で決まる。
  expect(toDate('253402300799', 's', JST)).toEqual({ error: 'range' });
  expect(toDate('253402268399', 's', JST)).toEqual({ text: '9999-12-31 23:59:59' });
  // 秒のつもりでミリ秒を入れたような大きな数、極端に長い数。
  expect(toDate('1700000000000')).toEqual({ error: 'range' });
  expect(toDate('9'.repeat(1000))).toEqual({ error: 'range' });
  expect(toDate(`0.${'0'.repeat(1000)}`)).toEqual({ text: '1970-01-01 00:00:00' });
});

test('dates to timestamps', () => {
  expect(toTimestamp('2023-11-14 22:13:20')).toEqual({ text: '1700000000' });
  expect(toTimestamp('2023-11-14 22:13:20', 'ms')).toEqual({ text: '1700000000000' });
  expect(toTimestamp('2023-11-15 07:13:20', 's', JST)).toEqual({ text: '1700000000' });
  expect(toTimestamp('2023-11-14 22:13:20.5')).toEqual({ text: '1700000000.5' });
  expect(toTimestamp('2023-11-14 22:13:20.5', 'ms')).toEqual({ text: '1700000000500' });
  expect(toTimestamp('2023-11-14 22:13:20.123456789', 'ms')).toEqual({ text: '1700000000123.456789' });
  expect(toTimestamp('1969-12-31 23:59:58.5')).toEqual({ text: '-1.5' });
  expect(toTimestamp('0001-01-01')).toEqual({ text: '-62135596800' });
  expect(toTimestamp('9999-12-31 23:59:59.999999999')).toEqual({ text: '253402300799.999999999' });
});

test('date formats: separators, Japanese, ISO 8601 with T and offsets, full-width', () => {
  for (const text of [
    '2023-11-14 22:13:20',
    '2023/11/14 22:13:20',
    '2023年11月14日 22:13:20',
    '2023-11-14T22:13:20',
    '2023-11-14t22:13:20',
    '２０２３－１１－１４　２２：１３：２０',
    '  2023-11-14   22:13:20  ',
    '2023-11-14T22:13:20Z',
    '2023-11-14 22:13:20 UTC',
    '2023-11-15T07:13:20+09:00',
    '2023-11-15 07:13:20 +0900',
    '2023-11-15T07:13:20+09',
    '2023-11-14T18:43:20-03:30',
    '2023-11-14T22:13:20,0',
  ]) {
    expect(toTimestamp(text), text).toEqual({ text: '1700000000' });
  }
  expect(toTimestamp('2023-1-2')).toEqual({ text: '1672617600' });
  expect(toTimestamp('2023-01-02 3:04')).toEqual({ text: '1672628640' });
});

test('an offset in the text wins over the chosen time zone', () => {
  expect(toTimestamp('2023-11-14T22:13:20Z', 's', JST)).toEqual({ text: '1700000000' });
  expect(toTimestamp('2023-11-15T07:13:20+09:00', 's', fixed(-5 * 3_600_000))).toEqual({ text: '1700000000' });
});

test('rejects dates that do not exist or cannot be read', () => {
  for (const text of ['2023-02-29', '2023-13-01', '2023-00-10', '2023-04-31', '2023-11-14 24:00', '2023-11-14 23:60', '2023-11-14 23:59:60']) {
    expect(parseDateTime(text), text).toEqual({ error: 'date' });
  }
  expect(parseDateTime('2024-02-29')).not.toHaveProperty('error');
  for (const text of ['2023-11', '23-11-14', '2023-11/14', '2023-11-14 22', '2023-11-14 22:13:20+25:00', '2023-11-14 22:13:20+09:60', '1700000000', 'today']) {
    expect(parseDateTime(text), text).toEqual({ error: 'invalid' });
  }
  expect(parseDateTime('')).toEqual({ error: 'empty' });
  expect(parseDateTime('0000-01-01')).toEqual({ error: 'range' });
  expect(parseDateTime('2023-11-14 22:13:20.1234567891')).toEqual({ error: 'precision' });
  expect(parseDateTime('2023-11-14 22:13:20.1234567890')).not.toHaveProperty('error');
});

test('timestamps are written exactly, with only the decimals needed', () => {
  expect(formatTimestamp(0n, 's')).toBe('0');
  expect(formatTimestamp(-500_000_000n, 's')).toBe('-0.5');
  expect(formatTimestamp(-1n, 'ms')).toBe('-0.000001');
  expect(formatTimestamp(1_700_000_000_123_456_789n, 's')).toBe('1700000000.123456789');
  expect(formatTimestamp(1_700_000_000_123_456_789n, 'ms')).toBe('1700000000123.456789');
});

test('the current time is floored to the unit', () => {
  expect(nowTimestamp(1_700_000_000_999, 's')).toBe('1700000000');
  expect(nowTimestamp(-1, 's')).toBe('-1');
  expect(nowTimestamp(1_700_000_000_999, 'ms')).toBe('1700000000999');
});

test('round trips between timestamps and dates', () => {
  for (const zone of [UTC, JST, fixed(-(3 * 3_600_000 + 30 * 60_000))]) {
    // 0001-01-01 12:00 UTC と 9999-12-31 12:00 UTC は、どのゾーンでも範囲内。
    for (const text of ['0', '1700000000.123456789', '-1.5', '-62135553600', '253402257600']) {
      const date = toDate(text, 's', zone);
      expect(toTimestamp(date.text, 's', zone), `${text} ${date.text}`).toEqual({ text });
    }
  }
});

// ---------- 端末のタイムゾーン（夏時間のある地域） ----------

const savedTZ = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'America/New_York';
});
afterAll(() => {
  if (savedTZ === undefined) delete process.env.TZ;
  else process.env.TZ = savedTZ;
});

test('the local time zone follows daylight saving time', () => {
  expect(toDate('1700000000', 's', LOCAL)).toEqual({ text: '2023-11-14 17:13:20' });
  expect(toDate('1690000000', 's', LOCAL)).toEqual({ text: '2023-07-22 00:26:40' });
});

test('local times that repeat or are skipped resolve like Date (and Temporal "compatible")', () => {
  // 2026-11-01 01:30 は 2 回ある。早いほう（夏時間、−04:00）。
  expect(toTimestamp('2026-11-01 01:30', 's', LOCAL)).toEqual({ text: '1793511000' });
  // 2026-03-08 02:30 は存在しない。切り替わる前の差（−05:00）で読み、03:30 になる。
  expect(toTimestamp('2026-03-08 02:30', 's', LOCAL)).toEqual({ text: '1772955000' });
  expect(toDate('1772955000', 's', LOCAL)).toEqual({ text: '2026-03-08 03:30:00' });
  for (const text of ['2026-11-01 01:30', '2026-03-08 02:30', '2026-03-08 01:59:59.5', '2026-11-01 00:59:59', '1800-06-01 12:00']) {
    const [y, mo, d, h, mi, s] = text.split(/[- :.]/).map(Number);
    const expected = new Date(y, mo - 1, d, h, mi, s ?? 0, text.endsWith('.5') ? 500 : 0).getTime();
    expect(toTimestamp(text, 'ms', LOCAL), text).toEqual({ text: String(expected) });
  }
});

test('the unit is told apart by the number of integer digits', () => {
  // 11 桁までは秒、12〜14 桁はミリ秒（先頭の 0、符号、小数、全角、前後の空白は桁に数えない）。
  for (const text of ['0', '1700000000', '-1.5', '.5', '99999999999', '000000000001700000000', ' １７００００００００ ']) {
    expect(detectUnit(text), text).toBe('s');
  }
  for (const text of ['100000000000', '1700000000000', '1700000000000.5', '-99999999999999', '+１７０００００００００００']) {
    expect(detectUnit(text), text).toBe('ms');
  }
  expect(detectUnit('100000000000000')).toBe('unknown');
  expect(detectUnit('1e3')).toBeNull();
  expect(detectUnit('1,000')).toBeNull();
  // 空は秒とみなす（何も変換しないので、どちらでもよい）。
  expect(detectUnit('')).toBe('s');
  // 見分けた単位で、その範囲の時刻を読める。
  expect(toDate('1700000000', detectUnit('1700000000'))).toEqual({ text: '2023-11-14 22:13:20' });
  expect(toDate('1700000000000', detectUnit('1700000000000'))).toEqual({ text: '2023-11-14 22:13:20' });
  expect(toDate('99999999999', 's')).toEqual({ text: '5138-11-16 09:46:39' });
});

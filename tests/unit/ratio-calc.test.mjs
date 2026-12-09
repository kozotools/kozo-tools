// js/ratio-calc.js の単体テスト（ブラウザを使わず Node の Vitest で実行する）。
// 期待値は Python の decimal（80 桁）で求めた真の値を四捨五入したもの。
import { test, expect } from 'vitest';
import { MAX_DECIMALS, MAX_DIGITS, calculate, parseLength } from '../../js/ratio-calc.js';

const at = (text, decimals) => calculate(parseLength(text), decimals);

test('golden and silver results for 100', () => {
  expect(at('100', 2)).toEqual({
    golden: { long: '161.80', short: '61.80', major: '61.80', minor: '38.20' },
    silver: { long: '141.42', short: '70.71', major: '58.58', minor: '41.42' },
  });
});

test('the ratios themselves, to every supported number of decimals', () => {
  expect(at('1', MAX_DECIMALS)).toEqual({
    golden: { long: '1.6180339887', short: '0.6180339887', major: '0.6180339887', minor: '0.3819660113' },
    silver: { long: '1.4142135624', short: '0.7071067812', major: '0.5857864376', minor: '0.4142135624' },
  });
  expect(at('1', 0)).toEqual({
    golden: { long: '2', short: '1', major: '1', minor: '0' },
    silver: { long: '1', short: '1', major: '1', minor: '0' },
  });
});

test('rounds the true value, where floating point would not', () => {
  // (1532705.58558 * φ).toFixed(10) は '2479969.7322152508'。
  expect(at('1532705.58558', 10).golden.long).toBe('2479969.7322152507');
  // 2^53 を超える整数もそのまま扱う。
  expect(at('123456789012345678901234567890', 0).golden.long).toBe('199757280763899870123370692655');
  expect(at('0.0000000001', 10).silver.long).toBe('0.0000000001');
  expect(at('0.00000000001', 10).golden.long).toBe('0.0000000000');
});

test('zero gives zeros', () => {
  expect(at('0', 3).golden).toEqual({ long: '0.000', short: '0.000', major: '0.000', minor: '0.000' });
});

test('split parts add up to the input when it has no more decimals than shown', () => {
  // 大 + 小 = 入力（真の値）で、どちらも無理数なので、片方は切り上がり、もう片方は切り捨てられる。
  const units = (text, decimals) => {
    const [whole, fraction = ''] = text.split('.');
    return BigInt(whole + fraction.padEnd(decimals, '0'));
  };
  for (const [text, decimals] of [['120.5', 1], ['5', 0], ['20947.27', 2], ['0.1', 4], ['99999.99999', 5]]) {
    for (const r of Object.values(at(text, decimals))) {
      expect(units(r.major, decimals) + units(r.minor, decimals), `${text} ${decimals}`).toBe(units(text, decimals));
    }
  }
});

test('parseLength reads digits with at most one decimal point', () => {
  expect(parseLength('12')).toEqual({ digits: 12n, scale: 0 });
  expect(parseLength('12.50')).toEqual({ digits: 1250n, scale: 2 });
  expect(parseLength('.5')).toEqual({ digits: 5n, scale: 1 });
  expect(parseLength('5.')).toEqual({ digits: 5n, scale: 0 });
  expect(parseLength('007')).toEqual({ digits: 7n, scale: 0 });
  // 全角の数字と小数点、前後の空白（全角を含む）。
  expect(parseLength('\u3000１２０．５ ')).toEqual({ digits: 1205n, scale: 1 });
});

test('parseLength rejects signs, exponents, separators and other text', () => {
  for (const text of ['-1', '+1', '1e3', '1,000', '1.2.3', '.', '1 2', '0x10', 'Infinity', '１２０。５', '٣']) {
    expect(parseLength(text), text).toEqual({ error: 'invalid' });
  }
  for (const text of ['', '  ', '\u3000']) expect(parseLength(text)).toEqual({ error: 'empty' });
});

test(`parseLength accepts up to ${MAX_DIGITS} digits`, () => {
  expect(parseLength('9'.repeat(MAX_DIGITS))).toEqual({ digits: 10n ** BigInt(MAX_DIGITS) - 1n, scale: 0 });
  expect(parseLength(`${'9'.repeat(20)}.${'9'.repeat(MAX_DIGITS - 20)}`)).toHaveProperty('scale', MAX_DIGITS - 20);
  expect(parseLength('9'.repeat(MAX_DIGITS + 1))).toEqual({ error: 'too-long' });
  expect(parseLength(`0.${'0'.repeat(MAX_DIGITS)}`)).toEqual({ error: 'too-long' });
});

test('calculate rejects decimals outside 0 to 10', () => {
  for (const decimals of [-1, 11, 1.5, Number.NaN]) {
    expect(() => at('1', decimals), String(decimals)).toThrow(RangeError);
  }
});

// src/lib/password-gen.js の単体テスト（ブラウザを使わず Node の Vitest で実行する）。
import { test, expect } from 'vitest';
import {
  AMBIGUOUS,
  CHARSETS,
  buildCharsets,
  countPasswords,
  entropyBits,
  generatePassword,
  parseSymbols,
  randomIndex,
  strengthLabel,
} from '../../src/lib/password-gen.js';

/** 決まった値を順に返す乱数（テスト用）。返した回数も数える。 */
function sequence(values) {
  const fill = (array) => {
    array[0] = values[fill.calls % values.length];
    fill.calls += 1;
  };
  fill.calls = 0;
  return fill;
}

const ALL = { upper: true, lower: true, digits: true, symbols: CHARSETS.symbols };

test('symbols are the 32 printable ASCII punctuation characters', () => {
  const ascii = Array.from({ length: 0x7e - 0x21 + 1 }, (_, i) => String.fromCharCode(0x21 + i));
  expect([...CHARSETS.symbols].sort()).toEqual(ascii.filter((c) => !/[A-Za-z0-9]/.test(c)).sort());
});

test('randomIndex rejects values that would bias the result', () => {
  // 2^32 は 3 で割り切れず 1 余る。最大値 2^32-1 を使うと 0 がわずかに出やすくなるため、捨てて引き直す。
  const fill = sequence([2 ** 32 - 1, 5]);
  expect(randomIndex(3, fill)).toBe(2);
  expect(fill.calls).toBe(2);
  // 割り切れる範囲の最大値（2^32-2）は使う。
  const edge = sequence([2 ** 32 - 2]);
  expect(randomIndex(3, edge)).toBe((2 ** 32 - 2) % 3);
  expect(edge.calls).toBe(1);
  // 2 の累乗なら捨てる値はない。
  const power = sequence([2 ** 32 - 1]);
  expect(randomIndex(64, power)).toBe(63);
  expect(power.calls).toBe(1);
});

test('randomIndex rejects invalid ranges', () => {
  for (const n of [0, -1, 1.5, 2 ** 32 + 1, Number.NaN]) {
    expect(() => randomIndex(n)).toThrow(RangeError);
  }
  expect(randomIndex(1)).toBe(0);
});

test('randomIndex is roughly uniform with crypto.getRandomValues', () => {
  // カイ二乗検定（自由度 93）。正しいコードでも偶然に落ちないよう、有意水準を約 1e-9 にする（臨界値 ≈ 200）。
  // 大きな偏り（範囲の誤りなど）を見つけるためのもの。剰余による偏りは上の決まった値のテストで確かめる。
  const n = 94;
  const draws = 94_000;
  const counts = new Array(n).fill(0);
  for (let i = 0; i < draws; i += 1) counts[randomIndex(n)] += 1;
  const expected = draws / n;
  const chi2 = counts.reduce((sum, c) => sum + (c - expected) ** 2 / expected, 0);
  expect(chi2).toBeLessThan(200);
});

test('buildCharsets picks the selected kinds and can exclude ambiguous characters', () => {
  expect(buildCharsets(ALL).map((set) => set.join(''))).toEqual([
    CHARSETS.upper,
    CHARSETS.lower,
    CHARSETS.digits,
    CHARSETS.symbols,
  ]);
  const clear = buildCharsets({ ...ALL, excludeAmbiguous: true }).flat();
  for (const char of AMBIGUOUS) expect(clear).not.toContain(char);
  expect(clear).toHaveLength(94 - AMBIGUOUS.length);
  // 記号は欄の指定どおり（紛らわしい文字の除外は英数字だけ）。
  expect(buildCharsets({ symbols: '|-', excludeAmbiguous: true })).toEqual([['|', '-']]);
  expect(buildCharsets({ digits: true, symbols: null })).toEqual([[...CHARSETS.digits]]);
  expect(buildCharsets({})).toEqual([]);
});

test('parseSymbols keeps unique ASCII symbols and reports anything else', () => {
  expect(parseSymbols('!!-_-')).toEqual({ symbols: ['!', '-', '_'], invalid: [] });
  expect(parseSymbols('a! あ😀')).toEqual({ symbols: ['!'], invalid: ['a', ' ', 'あ', '😀'] });
  expect(parseSymbols('')).toEqual({ symbols: [], invalid: [] });
});

test('generatePassword uses only the given characters at the given length', () => {
  const sets = buildCharsets({ digits: true, symbols: '#' });
  for (let i = 0; i < 50; i += 1) {
    const password = generatePassword(sets, 32);
    expect(password).toMatch(/^[0-9#]{32}$/);
  }
  expect(generatePassword(buildCharsets(ALL), 128)).toHaveLength(128);
});

test('generatePassword with requireEach redraws the whole password until every kind appears', () => {
  // 0 番目の文字（A）ばかりが出ると数字が含まれないため、全体を引き直す。
  const sets = [['A', 'B'], ['1']];
  const fill = sequence([0, 0, 0, 2]);
  expect(generatePassword(sets, 2, { requireEach: true, fill })).toBe('A1');
  expect(fill.calls).toBe(4);
  // requireEach なしなら最初の結果をそのまま使う。
  expect(generatePassword(sets, 2, { fill: sequence([0, 0]) })).toBe('AA');
});

test('generatePassword with requireEach contains every kind', () => {
  const sets = buildCharsets({ ...ALL, excludeAmbiguous: true });
  for (let i = 0; i < 200; i += 1) {
    const password = generatePassword(sets, 4, { requireEach: true });
    for (const set of sets) expect([...password].some((char) => set.includes(char))).toBe(true);
  }
});

test('generatePassword with requireEach is uniform over valid passwords', () => {
  // 2 種類・長さ 2 で条件を満たすのは AB / BA の 2 通り。どちらも同じくらい出る。
  const counts = { AB: 0, BA: 0 };
  for (let i = 0; i < 4000; i += 1) counts[generatePassword([['A'], ['B']], 2, { requireEach: true })] += 1;
  expect(Object.keys(counts)).toEqual(['AB', 'BA']);
  expect(Math.abs(counts.AB - counts.BA)).toBeLessThan(400);
});

test('generatePassword rejects impossible requests', () => {
  expect(() => generatePassword([], 8)).toThrow(RangeError);
  expect(() => generatePassword([['a']], 0)).toThrow(RangeError);
  expect(() => generatePassword([['a'], ['b'], ['c']], 2, { requireEach: true })).toThrow(RangeError);
});

test('countPasswords counts exactly, with inclusion-exclusion for requireEach', () => {
  const sets = [['A', 'B'], ['1']];
  expect(countPasswords(sets, 2)).toBe(9n);
  // AA AB BA BB 11 を除く: A1 B1 1A 1B
  expect(countPasswords(sets, 2, true)).toBe(4n);
  expect(countPasswords(buildCharsets(ALL), 20)).toBe(94n ** 20n);
});

test('entropyBits and strength labels', () => {
  const sets = buildCharsets(ALL);
  expect(entropyBits(sets, 20)).toBeCloseTo(20 * Math.log2(94), 6);
  const each = entropyBits(sets, 20, true);
  expect(each).toBeLessThan(20 * Math.log2(94));
  expect(each).toBeGreaterThan(130);
  expect(entropyBits([['a']], 8)).toBe(0);
  expect(strengthLabel(0)).toBe('弱い');
  expect(strengthLabel(49)).toBe('弱い');
  expect(strengthLabel(50)).toBe('普通');
  expect(strengthLabel(80)).toBe('強い');
  expect(strengthLabel(128)).toBe('とても強い');
});

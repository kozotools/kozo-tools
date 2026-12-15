// src/lib/contrast-ratio.js の単体テスト（ブラウザを使わず Node の Vitest で実行する）。
import { test, expect } from 'vitest';
import {
  CRITERIA,
  contrastRatio,
  evaluate,
  formatRatio,
  isOpaque,
  isOutOfGamut,
  parseSRGB,
  relativeLuminance,
  summarize,
  toHex,
  toRGB8,
} from '../../src/lib/contrast-ratio.js';

/** '#rrggbb' → 8 ビットの色 */
const rgb = (hex) => ({
  r: Number.parseInt(hex.slice(1, 3), 16),
  g: Number.parseInt(hex.slice(3, 5), 16),
  b: Number.parseInt(hex.slice(5, 7), 16),
});

test('relative luminance follows WCAG 2.x', () => {
  expect(relativeLuminance(rgb('#000000'))).toBe(0);
  expect(relativeLuminance(rgb('#ffffff'))).toBeCloseTo(1, 12);
  // 原色の係数
  expect(relativeLuminance(rgb('#ff0000'))).toBeCloseTo(0.2126, 12);
  expect(relativeLuminance(rgb('#00ff00'))).toBeCloseTo(0.7152, 12);
  expect(relativeLuminance(rgb('#0000ff'))).toBeCloseTo(0.0722, 12);
  // 線形部分（0.04045 以下）
  expect(relativeLuminance(rgb('#0a0a0a'))).toBeCloseTo(10 / 255 / 12.92, 12);
});

test('contrast ratio of well-known pairs', () => {
  expect(contrastRatio(rgb('#000000'), rgb('#ffffff'))).toBeCloseTo(21, 12);
  expect(contrastRatio(rgb('#ffffff'), rgb('#000000'))).toBeCloseTo(21, 12);
  expect(contrastRatio(rgb('#123456'), rgb('#123456'))).toBe(1);
  expect(formatRatio(contrastRatio(rgb('#767676'), rgb('#ffffff')))).toBe('4.54:1');
  expect(formatRatio(contrastRatio(rgb('#777777'), rgb('#ffffff')))).toBe('4.47:1');
  expect(formatRatio(contrastRatio(rgb('#595959'), rgb('#ffffff')))).toBe('7.00:1');
  expect(formatRatio(contrastRatio(rgb('#ff0000'), rgb('#ffffff')))).toBe('3.99:1');
});

test('the ratio is truncated, never rounded up to a passing value', () => {
  expect(formatRatio(4.499)).toBe('4.49:1');
  expect(formatRatio(4.4999999)).toBe('4.49:1');
  expect(formatRatio(21)).toBe('21.00:1');
  expect(formatRatio(1)).toBe('1.00:1');
  // 浮動小数点の誤差でちょうどの値をわずかに下回っても、ちょうどの値として扱う。
  expect(formatRatio(4.5 - 1e-12)).toBe('4.50:1');
  expect(evaluate(4.5 - 1e-12)['text-aa']).toBe(true);
});

test('judges every criterion at its threshold', () => {
  expect(CRITERIA.map(({ id, ratio }) => [id, ratio])).toEqual([
    ['text-aa', 4.5],
    ['text-aaa', 7],
    ['large-aa', 3],
    ['large-aaa', 4.5],
    ['ui-aa', 3],
  ]);
  const all = (pass) => Object.fromEntries(CRITERIA.map(({ id }) => [id, pass]));
  expect(evaluate(21)).toEqual(all(true));
  expect(evaluate(1)).toEqual(all(false));
  expect(evaluate(7)).toEqual(all(true));
  expect(evaluate(6.999)).toEqual({ ...all(true), 'text-aaa': false });
  expect(evaluate(4.5)).toEqual({ ...all(true), 'text-aaa': false });
  expect(evaluate(4.499)).toEqual({ 'text-aa': false, 'text-aaa': false, 'large-aa': true, 'large-aaa': false, 'ui-aa': true });
  expect(evaluate(3)).toEqual({ 'text-aa': false, 'text-aaa': false, 'large-aa': true, 'large-aaa': false, 'ui-aa': true });
  expect(evaluate(2.999)).toEqual(all(false));
});

test('summarizes the result', () => {
  expect(summarize(21)).toBe('すべての基準に適合します。');
  expect(summarize(4.54)).toBe('通常の文字は AA に適合します。AAA に適合するのは大きな文字だけです。');
  expect(summarize(3.99)).toBe('大きな文字と UI 部品・図形だけが AA に適合します。通常の文字は不適合です。');
  expect(summarize(2.5)).toBe('どの基準にも適合しません。');
});

test('parses the sRGB colors that browsers serialize', () => {
  expect(parseSRGB('color(srgb 0.462745 0.462745 0.462745)')).toEqual({ r: 0.462745, g: 0.462745, b: 0.462745, alpha: 1 });
  expect(parseSRGB('color(srgb 0 0 0 / 0.501961)')).toEqual({ r: 0, g: 0, b: 0, alpha: 0.501961 });
  expect(parseSRGB('color(srgb 1.09302 -0.22669 -0.150073)')).toEqual({ r: 1.09302, g: -0.22669, b: -0.150073, alpha: 1 });
  expect(parseSRGB('color(srgb 1e-05 .5 1)')).toEqual({ r: 1e-5, g: 0.5, b: 1, alpha: 1 });
  expect(parseSRGB('rgb(118, 118, 118)')).toEqual({ r: 118 / 255, g: 118 / 255, b: 118 / 255, alpha: 1 });
  expect(parseSRGB('rgba(0, 0, 0, 0.5)')).toEqual({ r: 0, g: 0, b: 0, alpha: 0.5 });
  // 欠けた成分（none）は 0 として扱う。
  expect(parseSRGB('color(srgb none 0.5 1)')).toEqual({ r: 0, g: 0.5, b: 1, alpha: 1 });
  expect(parseSRGB('color(srgb -0.153058 0.45306 0.476905 / none)')).toEqual({ r: -0.153058, g: 0.45306, b: 0.476905, alpha: 0 });
  expect(parseSRGB('COLOR(SRGB NONE 0 0)')).toEqual({ r: 0, g: 0, b: 0, alpha: 1 });
  for (const text of ['', 'red', '#ffffff', 'color(display-p3 1 0 0)', 'oklch(0.7 0.1 200)', 'rgb(1, 2)', 'color(srgb 1 2)', 'color(srgb nonenone 0 0)']) {
    expect(parseSRGB(text), text).toBeNull();
  }
});

test('converts to 8-bit colors, clamping out-of-gamut values', () => {
  const gray = parseSRGB('color(srgb 0.462745 0.462745 0.462745)');
  expect(toHex(toRGB8(gray))).toBe('#767676');
  const p3red = parseSRGB('color(srgb 1.09302 -0.22669 -0.150073)');
  expect(toHex(toRGB8(p3red))).toBe('#ff0000');
  expect(isOutOfGamut(p3red)).toBe(true);
  expect(isOutOfGamut(gray)).toBe(false);
  // 8 ビットに丸めれば変わらない程度のはみ出しは範囲内とみなす。
  expect(isOutOfGamut({ r: 1.0001, g: -0.0001, b: 0.5, alpha: 1 })).toBe(false);
});

test('composites a translucent foreground over the background', () => {
  const white = parseSRGB('color(srgb 1 1 1)');
  const halfBlack = parseSRGB('color(srgb 0 0 0 / 0.501961)');
  expect(toHex(toRGB8(halfBlack, white))).toBe('#7f7f7f');
  // 50% を 0.5 と書き出すブラウザでも、アルファを 8 ビットにそろえて同じ結果になる。
  expect(toHex(toRGB8(parseSRGB('color(srgb 0 0 0 / 0.5)'), white))).toBe('#7f7f7f');
  expect(toHex(toRGB8(parseSRGB('rgba(0, 0, 0, 0.5)'), white))).toBe('#7f7f7f');
  // 背景を渡さなければアルファは見ない。
  expect(toHex(toRGB8(halfBlack))).toBe('#000000');
  expect(toHex(toRGB8(parseSRGB('color(srgb 1 0 0 / 0)'), white))).toBe('#ffffff');
  expect(isOpaque(white)).toBe(true);
  expect(isOpaque(halfBlack)).toBe(false);
  expect(isOpaque({ r: 0, g: 0, b: 0, alpha: 0.999 })).toBe(true);
  expect(isOpaque({ r: 0, g: 0, b: 0, alpha: 0.996 })).toBe(false);
});

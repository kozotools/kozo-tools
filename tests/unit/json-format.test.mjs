// src/lib/json-format.js の単体テスト（ブラウザを使わず Node の Vitest で実行する）。
import { test, expect } from 'vitest';
import { JSONSyntaxError, MAX_DEPTH, lineColumn, parseJSON, stringifyNode } from '../../src/lib/json-format.js';

/** 画面と同じ順に解析して書き出す（既定は 2 空白のインデント、並べ替えなし）。 */
function formatJSON(text, { indent = '  ', sortKeys = false } = {}) {
  const { root, duplicateKeys } = parseJSON(text);
  return { output: stringifyNode(root, { indent, sortKeys }), duplicateKeys };
}

test('formats with two-space indent like JSON.stringify', () => {
  const value = { b: [1, { d: null, c: true }], a: 'あ', e: {}, f: [] };
  const text = JSON.stringify(value);
  expect(formatJSON(text).output).toBe(JSON.stringify(value, null, 2));
  expect(formatJSON(text, { indent: '\t' }).output).toBe(JSON.stringify(value, null, '\t'));
  expect(formatJSON(JSON.stringify(value, null, 4), { indent: '' }).output).toBe(text);
});

test('sorts keys recursively and keeps array order', () => {
  const text = '{"b":1,"a":{"z":[{"y":1,"x":2},3,1],"B":0,"_":0}}';
  expect(formatJSON(text, { indent: '', sortKeys: true }).output).toBe(
    '{"a":{"B":0,"_":0,"z":[{"x":2,"y":1},3,1]},"b":1}',
  );
});

test('keeps number literals exactly as written', () => {
  const text = '[12345678901234567890, 1.50, 1E5, -0, 0.1e-7, 9007199254740993]';
  expect(formatJSON(text, { indent: '' }).output).toBe('[12345678901234567890,1.50,1E5,-0,0.1e-7,9007199254740993]');
});

test('keeps duplicate keys and reports them', () => {
  const result = formatJSON('{"a":1,"b":{"c":1,"c":2},"a":3}', { indent: '', sortKeys: true });
  expect(result.output).toBe('{"a":1,"a":3,"b":{"c":1,"c":2}}');
  expect(result.duplicateKeys.sort()).toEqual(['a', 'c']);
});

test('handles __proto__ and unicode strings as data', () => {
  const text = '{"__proto__":{"x":1},"s":"\\u3042\\n\\"𠮷🍣\\ud800"}';
  expect(formatJSON(text, { indent: '' }).output).toBe('{"__proto__":{"x":1},"s":"あ\\n\\"𠮷🍣\\ud800"}');
});

test('skips a leading BOM and surrounding whitespace', () => {
  expect(formatJSON('\uFEFF \n {"a":1} \n').output).toBe('{\n  "a": 1\n}');
});

const ERRORS = [
  ['', 0, 'JSON が空です。'],
  ['{"a":1,}', 6, '最後の要素の後ろにカンマは書けません。'],
  ['[1,\n 2,\n]', 6, '最後の要素の後ろにカンマは書けません。'],
  ["{'a':1}", 1, 'キーはダブルクォート'],
  ['{a:1}', 1, 'キーがありません'],
  ['{"a" 1}', 5, 'コロン'],
  ['[1 2]', 3, 'カンマ（,）か ] が必要です'],
  ['{"a":1', 0, '{ が閉じられていません。'],
  ['[1', 0, '[ が閉じられていません。'],
  ['"abc', 0, '文字列が閉じられていません'],
  ['"a\tb"', 2, 'タブ'],
  ['"\\x"', 1, '使えないエスケープ'],
  ['"\\u12"', 1, '16 進数 4 桁'],
  ['["\\u12', 1, '文字列が閉じられていません'],
  ['01', 1, '数値の書き方'],
  ['1.', 1, '数値の書き方'],
  ['NaN', 0, '予期しない「N」'],
  ['{"a":1} x', 8, '余分な「x」'],
];
for (const [text, index, message] of ERRORS) {
  test(`rejects ${JSON.stringify(text)}`, () => {
    let error;
    try {
      formatJSON(text);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(JSONSyntaxError);
    expect(error.index).toBe(index);
    expect(error.message).toContain(message);
  });
}

test('accepts everything JSON.parse accepts (round-trip)', () => {
  const samples = ['0', '-1.5e+10', 'true', 'null', '"\\/"', '[[],[{}]]', '{"":""}', JSON.stringify({ deep: [[[[{ a: [1, 'x'] }]]]] })];
  for (const text of samples) {
    expect(JSON.parse(formatJSON(text).output)).toEqual(JSON.parse(text));
  }
});

test('reports line and column in code points', () => {
  expect(lineColumn('ab\n𠮷x', 5)).toEqual({ line: 2, column: 2 });
  expect(lineColumn('abc', 0)).toEqual({ line: 1, column: 1 });
});

test('reads very long strings without overflowing the stack', () => {
  const long = 'A'.repeat(10_000_000);
  expect(formatJSON(`{"img":"${long}"}`, { indent: '' }).output).toBe(`{"img":"${long}"}`);
  const escaped = '\\n'.repeat(1_000_000);
  expect(formatJSON(`"${escaped}"`).output).toBe(`"${escaped}"`);
});

test('decodes escapes exactly like JSON.parse', () => {
  const pieces = ['a', '\\"', '\\\\', '\\/', '\\b\\f\\n\\r\\t', '\\u00e9', '\\ud83c\\udf63', '\\ud800', '\\uDC00x', '𠮷', 'é'];
  for (const a of pieces) {
    for (const b of pieces) {
      const text = `"${a}${b}"`;
      expect(formatJSON(text).output).toBe(JSON.stringify(JSON.parse(text)));
    }
  }
});

test(`limits nesting to ${MAX_DEPTH} levels with a syntax error`, () => {
  const ok = '['.repeat(MAX_DEPTH) + ']'.repeat(MAX_DEPTH);
  expect(formatJSON(ok, { indent: '' }).output).toBe(ok);
  let error;
  try {
    formatJSON(`{"a":${ok}}`);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(JSONSyntaxError);
  expect(error.index).toBe(5 + MAX_DEPTH - 1);
  expect(error.message).toBe(`入れ子が深すぎます（${MAX_DEPTH} 段まで）。`);
});

test('a missing leading BOM does not skip the first character', () => {
  expect(formatJSON('{"a":1}', { indent: '' }).output).toBe('{"a":1}');
});

test('counts columns without splitting surrogate pairs', () => {
  expect(lineColumn('𠮷𠮷x', 4)).toEqual({ line: 1, column: 3 });
  expect(lineColumn('a\nb\nc', 4)).toEqual({ line: 3, column: 1 });
  expect(lineColumn('ab\n', 3)).toEqual({ line: 2, column: 1 });
});

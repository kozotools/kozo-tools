// js/text-diff.js の単体テスト（ブラウザを使わず Node で実行する）。
import { test, expect } from '@playwright/test';
import { diffInline, diffLines, diffSequences, splitLines, tokenize } from '../js/text-diff.js';

/** 手順から 2 つの列を組み立て直す。 */
function apply(ops, a, b) {
  const outA = [];
  const outB = [];
  let i = 0;
  let j = 0;
  for (const op of ops) {
    if (op === 0) {
      if (a[i] !== b[j]) throw new Error(`共通とされた要素が違います: ${a[i]} / ${b[j]}`);
      outA.push(a[i++]);
      outB.push(b[j++]);
    } else if (op === 1) {
      outA.push(a[i++]);
    } else {
      outB.push(b[j++]);
    }
  }
  return [outA, outB];
}

/** 最長共通部分列の長さ（動的計画法。小さな入力の検算用）。 */
function lcsLength(a, b) {
  const row = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = 0;
    for (let j = 1; j <= b.length; j += 1) {
      const temp = row[j];
      row[j] = a[i - 1] === b[j - 1] ? prev + 1 : Math.max(row[j], row[j - 1]);
      prev = temp;
    }
  }
  return row[b.length];
}

test('finds a minimal diff on random sequences', () => {
  let seed = 1;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed / 2 ** 31;
  };
  for (let round = 0; round < 2000; round += 1) {
    const alphabet = 1 + Math.floor(random() * 5);
    const a = Int32Array.from({ length: Math.floor(random() * 20) }, () => Math.floor(random() * alphabet));
    const b = Int32Array.from({ length: Math.floor(random() * 20) }, () => Math.floor(random() * alphabet));
    const { ops, exact } = diffSequences(a, b, Infinity);
    const [outA, outB] = apply(ops, a, b);
    const common = [...ops].filter((op) => op === 0).length;
    const ok = exact && outA.join() === [...a].join() && outB.join() === [...b].join() && common === lcsLength([...a], [...b]);
    if (!ok) expect({ a: [...a], b: [...b], ops: [...ops] }).toBe('a minimal diff');
  }
});

test('falls back to a valid but non-minimal diff over the budget', () => {
  const a = Int32Array.from({ length: 300 }, (_, i) => i % 7);
  const b = Int32Array.from({ length: 300 }, (_, i) => i % 11);
  const { ops, exact } = diffSequences(a, b, 100);
  expect(exact).toBe(false);
  const [outA, outB] = apply(ops, a, b);
  expect(outA).toEqual([...a]);
  expect(outB).toEqual([...b]);
});

test('splits lines and reports the final newline', () => {
  expect(splitLines('')).toEqual({ lines: [], finalNewline: false });
  expect(splitLines('a')).toEqual({ lines: ['a'], finalNewline: false });
  expect(splitLines('a\n')).toEqual({ lines: ['a'], finalNewline: true });
  expect(splitLines('a\n\nb')).toEqual({ lines: ['a', '', 'b'], finalNewline: false });
  expect(splitLines('\n')).toEqual({ lines: [''], finalNewline: true });
});

test('diffs lines with deletes before inserts in each change', () => {
  const result = diffLines('a\nb\nc\nd', 'a\nB\nc\nd\ne');
  expect(result.entries).toEqual([
    { type: 'equal', before: 0, after: 0 },
    { type: 'delete', before: 1 },
    { type: 'insert', after: 1 },
    { type: 'equal', before: 2, after: 2 },
    { type: 'equal', before: 3, after: 3 },
    { type: 'insert', after: 4 },
  ]);
  expect(result).toMatchObject({ added: 2, removed: 1, exact: true, finalNewlineDiffers: false });
});

test('handles empty inputs', () => {
  expect(diffLines('', '')).toMatchObject({ entries: [], added: 0, removed: 0 });
  expect(diffLines('', 'x\ny')).toMatchObject({ added: 2, removed: 0 });
  expect(diffLines('x', '')).toMatchObject({ added: 0, removed: 1, finalNewlineDiffers: false });
});

test('reports a difference only in the final newline', () => {
  const result = diffLines('a\nb', 'a\nb\n');
  expect(result).toMatchObject({ added: 0, removed: 0, finalNewlineDiffers: true });
  expect(diffLines('a\nb', 'a\nb\n', { ignoreWhitespace: true }).finalNewlineDiffers).toBe(false);
});

test('can ignore whitespace', () => {
  const before = 'function f() {\n  return  1;\n}';
  const after = 'function f() {\n\treturn 1;\n}';
  expect(diffLines(before, after)).toMatchObject({ added: 1, removed: 1 });
  expect(diffLines(before, after, { ignoreWhitespace: true })).toMatchObject({ added: 0, removed: 0 });
  expect(diffLines('a b', 'ab', { ignoreWhitespace: true })).toMatchObject({ added: 0, removed: 0 });
});

test('stays fast on large inputs', () => {
  const lines = Array.from({ length: 50000 }, (_, i) => `line ${i}`);
  const changed = lines.map((line, i) => (i % 1000 === 0 ? `${line} changed` : line));
  const start = performance.now();
  const result = diffLines(lines.join('\n'), changed.join('\n'));
  expect(result).toMatchObject({ added: 50, removed: 50, exact: true });
  expect(performance.now() - start).toBeLessThan(2000);
});

test('very different large inputs finish within the budget', () => {
  const a = Array.from({ length: 30000 }, (_, i) => `a${i}`).join('\n');
  const b = Array.from({ length: 30000 }, (_, i) => `b${i}`).join('\n');
  const start = performance.now();
  const result = diffLines(a, b);
  expect(result).toMatchObject({ added: 30000, removed: 30000 });
  expect(performance.now() - start).toBeLessThan(5000);
});

test('tokenizes Japanese and English into words', () => {
  expect(tokenize('Hello, world')).toEqual(['Hello', ',', ' ', 'world']);
  expect(tokenize('').length).toBe(0);
  expect(tokenize('今日は晴れです').join('')).toBe('今日は晴れです');
  expect(tokenize('今日は晴れです').length).toBeGreaterThan(1);
});

test('marks the changed words inside a line', () => {
  expect(diffInline('The quick brown fox', 'The quick red fox')).toEqual({
    before: [
      { text: 'The quick ', changed: false },
      { text: 'brown', changed: true },
      { text: ' fox', changed: false },
    ],
    after: [
      { text: 'The quick ', changed: false },
      { text: 'red', changed: true },
      { text: ' fox', changed: false },
    ],
  });
  const ja = diffInline('今日は晴れです。', '今日は雨です。');
  expect(ja.before.filter((p) => p.changed).map((p) => p.text)).toEqual(['晴れ']);
  expect(ja.after.filter((p) => p.changed).map((p) => p.text)).toEqual(['雨']);
});

test('does not mark parts of lines that share too little', () => {
  expect(diffInline('alpha beta gamma', 'one two three')).toBeNull();
  expect(diffInline('', 'abc')).toBeNull();
});

test('ignores whitespace inside a line when asked', () => {
  const result = diffInline('a  b c', 'a b\tc x', { ignoreWhitespace: true });
  expect(result.before.some((p) => p.changed)).toBe(false);
  expect(result.after.filter((p) => p.changed).map((p) => p.text)).toEqual(['x']);
});

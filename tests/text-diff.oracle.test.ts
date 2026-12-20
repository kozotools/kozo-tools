/*
この oracle は Diff の差分（`src/lib/text-diff.js`）が、2 つのテキストの違いを最小の手順で、元のテキストを
変えずに示すという約束を、画面と同じ呼び方（diffLines(before, after, { ignoreWhitespace })、変更行の組ごとの
diffInline(a, b, { ignoreWhitespace })）と、その中で使う splitLines、diffSequences の戻り値で確かめる。

```ts
splitLines('a\nb\n') // → { lines: ['a', 'b'], finalNewline: true }（末尾の改行は行を増やさない）
diffLines('a\nb\nc', 'a\nx\nc') // → equal 0/0, delete 1, insert 1, equal 2/2：変わらない行が最も多い並べ方
diffSequences(a, b, budget) // → 0 共通 / 1 削除 / 2 追加 の手順。exact なら最小、上限を超えたら exact: false
diffInline('foo bar baz', 'foo qux baz') // → 「bar」と「qux」だけに印。印のない部分は両側で同じ
```

行の差分は、変わらない行（空白を無視するときは空白を除いて同じ行）ができるだけ多くなる並べ方で、
変更のまとまりの中では削除を追加より先に並べる。行の中の差分は、単語（Intl.Segmenter で分けた部分）を
単位に同じことをし、共通部分が 3 割に満たない組と、2 行で INLINE_MAX_LENGTH 文字を超える組は、行全体の変更
（null）とする。

仕組みは 3 つある。行と単語を整数に置き換えて Myers の方法で最短の手順を探すこと、探す量に上限を設けて
超えた範囲をまとめて削除・追加にすること、空白を無視するときに空白を比べるキーから除くことである。

法則は 4 つ。
- 行への分け方：どのテキストについても、splitLines の行を \n でつなぎ、finalNewline なら \n を足すと元に戻り、
  行に \n は含まれず、行の数は（空でなければ）\n の数 + 1、末尾が \n なら 1 つ少ない。
- 行の差分：どの 2 つのテキストと ignoreWhitespace についても、diffLines は両方の全行を順に 1 度ずつ並べ、
  equal は比べるキーが同じ行どうしを結び、equal の数は最長共通部分列の長さで、変更のまとまりの中で削除が
  追加より先に並び、added / removed / finalNewlineDiffers が規則どおり。
- 上限つきの差分：どの 2 つの整数列と上限についても、diffSequences の手順は a を b に変える正しい手順で、
  exact は調べた量が上限以下のときに限り true、exact なら最小で、必ず足りる上限 (n + m + 2)^2 のときと同じ手順・同じ量、調べた量は上限を 1 回分（両方の長さ + 2）
  より多く超えない。上限がその量以上なら exact。
- 行の中の差分：どの 2 行と ignoreWhitespace についても、diffInline は、2 行で INLINE_MAX_LENGTH 文字を超えれば
  null。そうでなければ、null（共通部分が 3 割未満になる最小の差分があるときか、変更が √INLINE_BUDGET か所を超えるときに限る）か、元の行を単語の境目で
  分けた部分で、印のない部分が両側で同じ並び（空白を無視するときは空白を除いた文字が同じ）になり、印のない
  単語の数が最長共通部分列の長さ（空白を無視するときはそれ以上で、空白の入り方だけが違う変更には印を付けない）で、
  共通部分は 3 割以上。
  上限で打ち切るのは変更の多い組だけ（√INLINE_BUDGET か所以下の変更は必ず最後まで求める）。
根拠は docs/tools.md の `src/lib/text-diff.js` の節、text-diff.js の JSDoc、tests/unit/text-diff.test.mjs。

モデルは最長共通部分列を動的計画法で求め（Myers の方法は使わない）、単語は Intl.Segmenter で分ける。

この oracle が確かめないこと：Intl.Segmenter がない環境の正規表現（Node には Intl.Segmenter がある。
エンジンによる違いとして docs/tools.md に記載）。同じ長さの最小の差分がいくつかあるとき、どれを選ぶか（決めて
いない）。行の差分の上限（LINE_BUDGET）に届く大きさの入力（上限の働きは diffSequences の法則で確かめる）。

gap check で残る変更（2026-12-08、全 10 件）。
- Intl.Segmenter がない環境の正規表現（4 件）：Node では通らない、エンジンの違い。
- INLINE_BUDGET を超える組（2 件）：その大きさの入力を 1 つ入れると、gap check が変異に許す作業量が数百倍になり、
  止まらない変異の判定に 1 件数十分かかる。上限で打ち切る働きそのものは diffSequences の法則が確かめる。
- middleSnake の最後の return null（1 件）：Myers の方法では d ≤ (n + m) / 2 で必ず前後が重なるので届かない。
- 作業用の配列の端の大きさ（1 件）：d が両方の長さの和の半分に届いたときだけ触れ、そのときはどの経路も同じ長さ。
  20 万件のランダムな組で、結果にも cost にも表れないことを確かめた。
- 共通の末尾を先に除くかどうか（1 件）：同じ長さの最小の差分のうちどれを選ぶかが変わるだけ（決めていない）。
- cost の数え方（1 件）：調べた対角線の数のモデルを持たない。
*/
import fc from 'fast-check';
import { differs, oracleProperty, pass, violation } from '@tanstack/oracles';
import type { Verdict } from '@tanstack/oracles';
import { INLINE_BUDGET, INLINE_MAX_LENGTH, diffInline, diffLines, diffSequences, splitLines } from '../src/lib/text-diff.js';

// ---- モデル -------------------------------------------------------------------

/** 2 つの列の最長共通部分列の長さ（動的計画法）。 */
function lcsLength<T>(a: ReadonlyArray<T>, b: ReadonlyArray<T>): number {
  let row = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i += 1) {
    const next = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j += 1) next[j] = a[i - 1] === b[j - 1] ? row[j - 1] + 1 : Math.max(row[j], next[j - 1]);
    row = next;
  }
  return row[b.length];
}

/**
 * 最長共通部分列のうち、共通部分の文字数（両側の合計）が最も少ないもの：[長さ, 文字数]。
 * 行の中の差分の共通部分の割合は、選んだ最小の差分によって変わるので、その下限を求める。
 */
function lcsMinChars(a: ReadonlyArray<string>, b: ReadonlyArray<string>): [number, number] {
  // 各マスに（長さ, 文字数）を持つ。長さが大きいほう、同じなら文字数が少ないほうを選ぶ。
  let count = new Int32Array(b.length + 1);
  let chars = new Int32Array(b.length + 1);
  for (let i = 1; i <= a.length; i += 1) {
    const nextCount = new Int32Array(b.length + 1);
    const nextChars = new Int32Array(b.length + 1);
    for (let j = 1; j <= b.length; j += 1) {
      const options: [number, number][] = [
        [count[j], chars[j]],
        [nextCount[j - 1], nextChars[j - 1]],
      ];
      if (a[i - 1] === b[j - 1]) options.push([count[j - 1] + 1, chars[j - 1] + 2 * a[i - 1].length]);
      let [bestCount, bestChars] = options[0];
      for (const [c, h] of options) {
        if (c > bestCount || (c === bestCount && h < bestChars)) [bestCount, bestChars] = [c, h];
      }
      nextCount[j] = bestCount;
      nextChars[j] = bestChars;
    }
    count = nextCount;
    chars = nextChars;
  }
  return [count[b.length], chars[b.length]];
}

const WHITESPACE = /\s+/gu;
const noSpace = (text: string) => text.replace(WHITESPACE, '');
const isSpace = (token: string) => /^\s+$/u.test(token);

/** 行への分け方（モデル）：\n の間の部分。末尾の \n のあとは行にしない。 */
function modelSplit(text: string) {
  if (text === '') return { lines: [] as string[], finalNewline: false };
  const finalNewline = text.endsWith('\n');
  const lines = (finalNewline ? text.slice(0, -1) : text).split('\n');
  return { lines, finalNewline };
}

const words = new Intl.Segmenter('ja', { granularity: 'word' });
const tokensOf = (text: string) => Array.from(words.segment(text), (s) => s.segment);

// ---- 生成 ---------------------------------------------------------------------

// 同じ行・空白だけ違う行がよく現れる小さな行の集まり。
const LINE = fc.constantFrom('', 'a', 'b', 'a b', 'ab', ' a', 'a\t', 'foo bar', 'foobar', '日本語', '日本 語', '\t', 'x');
const TEXT = fc.record({ lines: fc.array(LINE, { maxLength: 10 }), finalNewline: fc.boolean() });
type Text = { lines: string[]; finalNewline: boolean };
const textOf = ({ lines, finalNewline }: Text) => lines.join('\n') + (finalNewline ? '\n' : '');

// ---- 法則 1：行への分け方 -----------------------------------------------------

oracleProperty({
  id: 'text-diff/split-lines',
  law: {
    statement:
      'どのテキストについても、splitLines の行を \\n でつなぎ、finalNewline なら末尾に \\n を足すと元のテキストに戻り、どの行にも \\n は含まれず、finalNewline はテキストが \\n で終わるときに限り true で、行の数は空のテキストなら 0、それ以外は \\n の数 + 1（\\n で終わるなら \\n の数）である。',
    authority: 'docs/tools.md「src/lib/text-diff.js」の節（Lines split on \\n only. A final newline does not add a line）と、splitLines の JSDoc（"a\\n" も "a" も 1 行）。',
    limits: '\\r は行の区切りにしない（テキストエリアの値は \\n に正規化されている）ので、ふつうの文字として扱う。',
  },
  histories: {
    arbitrary: fc.array(fc.constantFrom('a', '\n', '\r', ' ', '日'), { maxLength: 12 }),
    runs: 300,
    fixedSeeds: [1],
    states: ['empty', 'only a newline', 'blank last line'],
    constructed: [
      { name: 'empty', enters: ['empty'], build: (): string[] => [] },
      { name: 'one newline', enters: ['only a newline'], build: (): string[] => ['\n'] },
      { name: 'two newlines at the end', enters: ['blank last line'], build: (g): string[] => [...g.slice(0, 8), 'a', '\n', '\n'] },
    ],
  },
  model: (chars) => modelSplit(chars.join('')),
  reached: (chars) => {
    const text = chars.join('');
    const states: string[] = [];
    if (text === '') states.push('empty');
    if (text === '\n') states.push('only a newline');
    if (text.endsWith('\n\n')) states.push('blank last line');
    return states;
  },
  driver: (chars, observe) => {
    try {
      observe('split', splitLines(chars.join('')));
    } catch (error) {
      observe('split', { error: String(error) });
    }
  },
  check: (chars, observations, expected): Verdict => {
    const split = observations.find((o) => o.checkpoint === 'split')?.value as { lines: string[]; finalNewline: boolean };
    const text = chars.join('');
    if (split.lines?.join('\n') + (split.finalNewline ? '\n' : '') !== text) {
      return violation('split', 'the lines do not give back the text', 'split lines', { actual: split, expected: text });
    }
    return differs('split', 'split lines', split, expected) ?? pass;
  },
  calibrations: [
    {
      name: 'final newline adds an empty line',
      law: 'split lines',
      history: { constructed: 'two newlines at the end' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'split' ? { ...o, value: { lines: [...(o.value as Text).lines, ''], finalNewline: false } } : o)),
    },
  ],
  owns: ['src/lib/text-diff.js#splitLines'],
});

// ---- 法則 2：行の差分 ---------------------------------------------------------

type LineHistory = { before: Text; after: Text; ignoreWhitespace: boolean };
type Entry = { type: 'equal'; before: number; after: number } | { type: 'delete'; before: number } | { type: 'insert'; after: number };
type LineResult = { before: string[]; after: string[]; entries: Entry[]; added: number; removed: number; exact: boolean; finalNewlineDiffers: boolean };

oracleProperty({
  id: 'text-diff/line-diff',
  law: {
    statement:
      'どの 2 つのテキストと ignoreWhitespace についても、diffLines は before / after に splitLines の行を返し、entries は両方の行を先頭から順に 1 度ずつ並べ、equal は比べるキー（空白を無視するときは空白を除いた行）が同じ行どうしを結び、equal の数はキーの列の最長共通部分列の長さで、変更のまとまり（equal にはさまれた部分）の中では削除が追加より先に並ぶ。added / removed は追加 / 削除の数で、exact は true、finalNewlineDiffers は空白を無視せず、両側に 1 行以上あり、末尾の改行の有無が違うときに限り true。',
    authority:
      'docs/tools.md「src/lib/text-diff.js」の節（Myers O(ND)、"Ignore whitespace" removes all whitespace from the comparison keys (like diff -w)、finalNewlineDiffers）、Entry の JSDoc（変更のまとまりの中では、削除が追加より先に並ぶ）、tests/unit/text-diff.test.mjs（minimality against an LCS on random inputs）、DIFF KOZO のスレッドでの説明（finalNewlineDiffers は両側に 1 行以上あるときだけ）。',
    limits: '同じ長さの最小の並べ方がいくつかあるとき、どれを選ぶかは決めていない。LINE_BUDGET に届く大きさは試さない（上限の働きは法則「budgeted sequences」で確かめる）。',
  },
  histories: {
    arbitrary: fc.record({ before: TEXT, after: TEXT, ignoreWhitespace: fc.boolean() }),
    runs: 300,
    fixedSeeds: [1],
    states: ['equal only after removing whitespace', 'final newline differs', 'final newline on an empty side', 'deletes and inserts in one change'],
    constructed: [
      {
        name: 'spaces moved',
        enters: ['equal only after removing whitespace'],
        build: (g): LineHistory => ({ ignoreWhitespace: true, before: { lines: ['a b', 'x'], finalNewline: false }, after: { lines: ['ab', 'x'], finalNewline: g.after.finalNewline } }),
      },
      {
        name: 'newline only at the end',
        enters: ['final newline differs'],
        build: (): LineHistory => ({ ignoreWhitespace: false, before: { lines: ['a'], finalNewline: true }, after: { lines: ['a'], finalNewline: false } }),
      },
      {
        name: 'empty before',
        enters: ['final newline on an empty side'],
        build: (g): LineHistory => ({ ignoreWhitespace: false, before: { lines: [], finalNewline: false }, after: { lines: g.after.lines.length ? g.after.lines : ['a'], finalNewline: true } }),
      },
      {
        name: 'replace two lines',
        enters: ['deletes and inserts in one change'],
        build: (): LineHistory => ({ ignoreWhitespace: false, before: { lines: ['x', 'a', 'b', 'x'], finalNewline: false }, after: { lines: ['x', 'foo bar', '日本語', 'x'], finalNewline: false } }),
      },
    ],
  },
  model: ({ before, after, ignoreWhitespace }) => {
    const a = modelSplit(textOf(before));
    const b = modelSplit(textOf(after));
    const key = (line: string) => (ignoreWhitespace ? noSpace(line) : line);
    return {
      before: a.lines,
      after: b.lines,
      keysBefore: a.lines.map(key),
      keysAfter: b.lines.map(key),
      common: lcsLength(a.lines.map(key), b.lines.map(key)),
      finalNewlineDiffers: !ignoreWhitespace && a.finalNewline !== b.finalNewline && a.lines.length > 0 && b.lines.length > 0,
      finalNewlineOnEmptySide: a.finalNewline !== b.finalNewline && (a.lines.length === 0 || b.lines.length === 0) && a.lines.length + b.lines.length > 0,
    };
  },
  reached: ({ ignoreWhitespace }, trace, expected) => {
    const states: string[] = [];
    const result = trace.find((o) => o.checkpoint === 'diff')?.value as LineResult | undefined;
    if (ignoreWhitespace && expected.keysBefore.some((k, i) => expected.before[i] !== k && expected.keysAfter.includes(k))) states.push('equal only after removing whitespace');
    if (expected.finalNewlineDiffers) states.push('final newline differs');
    if (expected.finalNewlineOnEmptySide) states.push('final newline on an empty side');
    const types = Array.isArray(result?.entries) ? result.entries.map((e) => e?.type).join(',') : '';
    if (/delete,(delete,)*insert/.test(types) && /delete,delete|insert,insert/.test(types)) states.push('deletes and inserts in one change');
    return states;
  },
  driver: ({ before, after, ignoreWhitespace }, observe) => {
    try {
      observe('diff', diffLines(textOf(before), textOf(after), { ignoreWhitespace }));
      // オプションを省いたとき（{} やなし）は ignoreWhitespace: false と同じ。
      if (!ignoreWhitespace) observe('omitted', [diffLines(textOf(before), textOf(after), {}), diffLines(textOf(before), textOf(after))]);
    } catch (error) {
      observe('diff', { error: String(error) });
    }
  },
  check: (_h, observations, expected): Verdict => {
    const result = observations.find((o) => o.checkpoint === 'diff')?.value as (LineResult & { error?: string }) | undefined;
    if (!result || result.error !== undefined || !Array.isArray(result.entries)) return violation('diff', 'the diff failed', 'line diff', { actual: result, expected: 'a diff' });
    const omitted = observations.find((o) => o.checkpoint === 'omitted')?.value as LineResult[] | undefined;
    if (omitted) {
      for (const other of omitted) {
        const same = differs('omitted', 'line diff', other, result, 'leaving out the options is not the same as ignoreWhitespace: false');
        if (same) return same;
      }
    }
    const lines = differs('diff', 'line diff', { before: result.before, after: result.after }, { before: expected.before, after: expected.after });
    if (lines) return lines;
    let i = 0;
    let j = 0;
    let equal = 0;
    let lastChange: 'delete' | 'insert' | null = null;
    for (const entry of result.entries) {
      if (entry.type !== 'insert' && entry.before !== i) return violation('diff', 'a line of before is skipped, repeated or out of order', 'line diff', { actual: entry, expected: `before ${i}` });
      if (entry.type !== 'delete' && entry.after !== j) return violation('diff', 'a line of after is skipped, repeated or out of order', 'line diff', { actual: entry, expected: `after ${j}` });
      if (entry.type === 'equal') {
        if (expected.keysBefore[i] !== expected.keysAfter[j]) return violation('diff', 'equal joins lines that differ', 'line diff', { actual: [expected.before[i], expected.after[j]], expected: 'the same key' });
        equal += 1;
        lastChange = null;
      } else if (entry.type === 'delete' && lastChange === 'insert') {
        return violation('diff', 'a delete follows an insert in one change', 'line diff', { actual: result.entries, expected: 'deletes before inserts' });
      } else lastChange = entry.type;
      if (entry.type !== 'insert') i += 1;
      if (entry.type !== 'delete') j += 1;
    }
    if (i !== expected.before.length || j !== expected.after.length) return violation('diff', 'not every line is listed', 'line diff', { actual: [i, j], expected: [expected.before.length, expected.after.length] });
    if (equal !== expected.common) return violation('diff', 'the diff is not minimal', 'line diff', { actual: equal, expected: expected.common });
    return (
      differs(
        'diff',
        'line diff',
        { added: result.added, removed: result.removed, exact: result.exact, finalNewlineDiffers: result.finalNewlineDiffers },
        { added: expected.after.length - equal, removed: expected.before.length - equal, exact: true, finalNewlineDiffers: expected.finalNewlineDiffers },
      ) ?? pass
    );
  },
  calibrations: [
    {
      name: 'inserts before deletes',
      law: 'line diff',
      history: { constructed: 'replace two lines' },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== 'diff') return o;
          const r = o.value as LineResult;
          const changes = r.entries.slice(1, -1);
          return { ...o, value: { ...r, entries: [r.entries[0], ...changes.filter((e) => e.type === 'insert'), ...changes.filter((e) => e.type === 'delete'), r.entries.at(-1)] } };
        }),
    },
  ],
  owns: ['src/lib/text-diff.js#diffLines', 'src/lib/text-diff.js#normalize', 'src/lib/text-diff.js#intern', 'src/lib/text-diff.js#groupChanges'],
});

// ---- 法則 3：上限つきの差分 ---------------------------------------------------

type SeqHistory = { a: number[]; b: number[]; budget: number };
type SeqResult = { ops: number[]; exact: boolean; cost: number };
const LARGE = 100_000;
/** 必ず足りる上限：(a と b の長さの和 + 2)^2。Myers の方法の作業量はこれ以下（プローブでは最大でその 0.6 倍）。 */
const enough = (a: ReadonlyArray<number>, b: ReadonlyArray<number>) => (a.length + b.length + 2) ** 2;

oracleProperty({
  id: 'text-diff/budgeted-sequences',
  law: {
    statement:
      'どの 2 つの整数列 a, b と 0 以上の上限 budget についても、diffSequences(a, b, budget) の ops は、0 で a と b の同じ値を 1 つずつ、1 で a を 1 つ、2 で b を 1 つ読んで両方を読み終える手順で、exact は cost が budget 以下のときに限り true、exact なら 0 の数は最長共通部分列の長さで、ops と cost は上限 (a と b の長さの和 + 2)^2 で求めたとき（このときは必ず exact）と同じ。cost は 0 以上で、budget を a と b の長さの和 + 2 より多く超えない。その cost 以上の budget では exact は true。',
    authority:
      'docs/tools.md「src/lib/text-diff.js」の節（Work is capped (LINE_BUDGET); past it, the remaining ranges become "delete all, insert all" (valid but not minimal, exact: false), so huge, very different inputs never hang the page / diffSequences also returns cost (diagonals examined)）と、diffSequences の JSDoc。',
    limits: '「上限を 1 回分より多く超えない」の 1 回分は、中央の snake を探す 1 段（2d + 1 本の対角線、d は両方の長さの和の半分以下）。cost そのものの値（調べた対角線の数）はモデルを持たない。同じ長さの最小の手順がいくつかあるとき、どれを選ぶか（共通の末尾を先に除くかどうかで変わる）は決めていない。作業用の配列の両端の対角線は、d が両方の長さの和の半分に届いたときだけ触れ、そのときはどの経路も同じ長さなので、端の大きさは結果に表れない（20 万件のランダムな組で確認）。middleSnake の最後の return null は、Myers の方法では届かない（d ≤ (n + m) / 2 で必ず重なる）安全のための出口。',
  },
  histories: {
    // b の値の範囲をずらすと、共通部分の少ない（手順の長い）組が出る。
    arbitrary: fc.oneof(
      fc.record({
        a: fc.array(fc.integer({ min: 0, max: 3 }), { maxLength: 24 }),
        b: fc.array(fc.integer({ min: 0, max: 3 }), { maxLength: 24 }),
        budget: fc.oneof(fc.integer({ min: 0, max: 60 }), fc.integer({ min: 0, max: 2000 }), fc.constant(LARGE)),
      }),
      fc.record({
        a: fc.array(fc.integer({ min: 0, max: 5 }), { maxLength: 40 }),
        b: fc.array(fc.integer({ min: 3, max: 8 }), { maxLength: 40 }),
        budget: fc.oneof(fc.integer({ min: 0, max: 400 }), fc.constant(LARGE)),
      }),
    ),
    runs: 300,
    fixedSeeds: [1],
    states: ['budget ran out', 'nothing in common'],
    constructed: [
      { name: 'disjoint values', enters: ['nothing in common'], build: (): SeqHistory => ({ a: [0, 1, 2, 0, 1, 2, 0], b: [3, 4, 5, 3, 4], budget: LARGE }) },
      { name: 'nothing in common, tiny budget', enters: ['budget ran out'], build: (): SeqHistory => ({ a: [0, 1, 0, 1], b: [2, 3, 2, 3], budget: 3 }) },
    ],
  },
  model: ({ a, b }) => ({ common: lcsLength(a, b) }),
  reached: ({ a, b }, trace, expected) => {
    const r = trace.find((o) => o.checkpoint === 'ops')?.value as { run?: SeqResult } | undefined;
    const states: string[] = [];
    if (r?.run && !r.run.exact) states.push('budget ran out');
    if (a.length && b.length && expected.common === 0) states.push('nothing in common');
    return states;
  },
  driver: ({ a, b, budget }, observe) => {
    try {
      const pack = (r: { ops: Uint8Array; exact: boolean; cost: number }): SeqResult => ({ ops: [...r.ops], exact: r.exact, cost: r.cost });
      const full = pack(diffSequences(Int32Array.from(a), Int32Array.from(b), enough(a, b)));
      // 必ず足りる上限で求めたときの cost ちょうどの上限でも試す（境目）。
      const atFull = pack(diffSequences(Int32Array.from(a), Int32Array.from(b), full.cost));
      observe('ops', { run: pack(diffSequences(Int32Array.from(a), Int32Array.from(b), budget)), full, atFull });
    } catch (error) {
      observe('ops', { error: String(error) });
    }
  },
  check: ({ a, b, budget }, observations, expected): Verdict => {
    const r = observations.find((o) => o.checkpoint === 'ops')?.value as { run: SeqResult; full: SeqResult; atFull: SeqResult; error?: string } | undefined;
    if (!r || r.error !== undefined) return violation('ops', 'the diff failed', 'budgeted sequences', { actual: r.error, expected: 'ops' });
    const runs: [SeqResult, number][] = [
      [r.run, budget],
      [r.full, enough(a, b)],
      [r.atFull, r.full.cost],
    ];
    for (const [run, cap] of runs) {
      let i = 0;
      let j = 0;
      let common = 0;
      for (const op of run.ops) {
        if (op === 0) {
          if (a[i] !== b[j] || i >= a.length || j >= b.length) return violation('ops', 'a common step joins different values', 'budgeted sequences', { actual: run.ops, expected: 'a valid edit script' });
          i += 1;
          j += 1;
          common += 1;
        } else if (op === 1) i += 1;
        else if (op === 2) j += 1;
        else return violation('ops', 'an unknown step', 'budgeted sequences', { actual: op, expected: '0, 1 or 2' });
      }
      if (i !== a.length || j !== b.length) return violation('ops', 'the steps do not read both sequences to the end', 'budgeted sequences', { actual: [i, j], expected: [a.length, b.length] });
      if (run.exact !== run.cost <= cap) return violation('ops', 'exact does not say whether the budget held', 'budgeted sequences', { actual: run, expected: `exact = cost ≤ ${cap}` });
      if (run.exact && common !== expected.common) return violation('ops', 'an exact diff is not minimal', 'budgeted sequences', { actual: common, expected: expected.common });
      if (!(run.cost >= 0) || run.cost > cap + a.length + b.length + 2) return violation('ops', 'the work ran far past the budget', 'budgeted sequences', { actual: run.cost, expected: `0 … ${cap} + ${a.length + b.length + 2}` });
      // 上限が足りたときは、上限がないときと同じ手順を同じ量の作業で求める（上限は作業を打ち切るだけ）。
      if (run.exact) {
        const same = differs('ops', 'budgeted sequences', { ops: run.ops, cost: run.cost }, { ops: r.full.ops, cost: r.full.cost }, 'a budget that held changed the result or the work');
        if (same) return same;
      }
    }
    if (!r.full.exact || !r.atFull.exact) return violation('ops', 'a budget at least the full cost did not give an exact diff', 'budgeted sequences', { actual: [r.full, r.atFull], expected: 'exact' });
    return pass;
  },
  calibrations: [
    {
      name: 'gives up within the budget',
      law: 'budgeted sequences',
      history: { constructed: 'nothing in common, tiny budget' },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== 'ops') return o;
          const v = o.value as { run: SeqResult };
          return { ...o, value: { ...v, run: { ...v.run, cost: 1 } } };
        }),
    },
  ],
  owns: ['src/lib/text-diff.js#diffSequences', 'src/lib/text-diff.js#middleSnake'],
});

// ---- 法則 4：行の中の差分 -----------------------------------------------------

type Part = { text: string; changed: boolean };
type InlineHistory = { before: string[]; after: string[]; ignoreWhitespace: boolean; pad: 'none' | 'at limit' | 'over limit' };

const TOKEN = fc.constantFrom('foo', 'bar', 'baz', ' ', '  ', '\t', '日本語', 'の', 'テキスト', '-', 'x1', 'é', 'é');

/** 2 行の合計がちょうど INLINE_MAX_LENGTH（over なら + 1）になるよう、両方に同じ長い単語を足す。 */
function linesOf({ before, after, pad }: InlineHistory): [string, string] {
  let a = before.join('');
  const b = after.join('');
  if (pad === 'none') return [a, b];
  const target = INLINE_MAX_LENGTH + (pad === 'over limit' ? 1 : 0);
  if ((target - a.length - b.length) % 2) a += '-';
  const half = (target - a.length - b.length - 2) / 2;
  return [`${a} ${'z'.repeat(half)}`, `${b} ${'z'.repeat(half)}`];
}

oracleProperty({
  id: 'text-diff/inline',
  law: {
    statement:
      'どの 2 行と ignoreWhitespace についても、diffInline は、2 行の長さの和が INLINE_MAX_LENGTH を超えれば null を返す。そうでなければ、null を返すのは、比べる単語（Intl.Segmenter の単語。空白を無視するときは空白以外）の最長共通部分列のうち共通部分の文字の割合が 3 割未満のものがあるとき、または最小の差分の変更が √INLINE_BUDGET か所を超えるとき（上限で打ち切る）に限る。null でなければ、before / after は元の行を単語の境目で、印の有無が交互になるよう分けた部分で、空白を無視しないときは印のない単語の並びが両側で同じで、その数は最長共通部分列の長さ。空白を無視するときは空白に印を付けず、印のない部分から空白を除いた文字が両側で同じで、印のない単語の数は最長共通部分列の長さ以上で、同じ場所で両側に印のある変更は空白を除くと違う（空白の入り方だけが違う変更には印を付けない）。どちらも、比べた文字のうち印のない部分の割合は 3 割以上。',
    authority:
      'docs/tools.md「src/lib/text-diff.js」の節（diffed by word (Intl.Segmenter)、Pairs sharing under 30% are shown as whole-line changes, and so are pairs longer than INLINE_MAX_LENGTH (checked before splitting into words)、In word diffs it skips whitespace tokens, computes the 30% share without them, and does not mark a change run whose words only gained or lost spaces）と、diffInline の JSDoc。',
    limits:
      '同じ長さの最小の差分がいくつかあるとき、どれを選ぶか（したがって 3 割の境目近くで null になるか）は決めていない。上限で打ち切る変更の数のちょうどの境目（√INLINE_BUDGET から、その数倍のあいだ）は決めていない。INLINE_BUDGET に届く組（変更が数百か所）は生成しない：その 1 回の呼び出しの作業量で gap check の作業の上限が数百倍になり、止まらない変異の判定に 1 件数十分かかるため（diffInline の上限超えの分岐は gap check で未検出として残る）。Intl.Segmenter がない環境の正規表現は Node では通らない。オプションを省いたときは ignoreWhitespace: false と同じ。',
  },
  histories: {
    arbitrary: fc.record({
      before: fc.array(TOKEN, { maxLength: 14 }),
      after: fc.array(TOKEN, { maxLength: 14 }),
      ignoreWhitespace: fc.boolean(),
      pad: fc.constantFrom('none', 'none', 'none', 'at limit', 'over limit'),
    }),
    runs: 300,
    fixedSeeds: [1],
    states: ['whole-line change', 'word change shown', 'only spaces moved', 'at the length limit', 'over the length limit', 'shares exactly 30%'],
    constructed: [
      {
        name: 'one word replaced',
        enters: ['word change shown'],
        build: (g): InlineHistory => ({ ...g, pad: 'none', before: ['foo', ' ', 'bar', ' ', 'baz'], after: ['foo', ' ', 'x1', ' ', 'baz'] }),
      },
      {
        name: 'nothing shared',
        enters: ['whole-line change'],
        build: (g): InlineHistory => ({ ...g, pad: 'none', before: ['foo', ' ', 'bar'], after: ['日本語', 'の', 'テキスト'] }),
      },
      {
        // 空白を除くと「foo bar」と「foobar」は同じ。共通の「テキスト」だけで 3 割を超えるので、null にはできない。
        name: 'space removed between words',
        enters: ['only spaces moved'],
        build: (): InlineHistory => ({ ignoreWhitespace: true, pad: 'none', before: ['foo', ' ', 'bar', ' ', 'テキスト', ' ', 'x1'], after: ['foo', 'bar', ' ', 'テキスト', ' ', 'baz'] }),
      },
      // 比べる文字は両側 10 文字ずつで、共通は「foo」（両側で 6 文字）：ちょうど 3 割。
      {
        name: 'exactly 30%',
        enters: ['shares exactly 30%', 'word change shown'],
        build: (): InlineHistory => ({ ignoreWhitespace: false, pad: 'none', before: ['foo', 'テキスト', '日本語'], after: ['foo', '-', 'baz', '-', 'x1'] }),
      },
      { name: 'at the limit', enters: ['at the length limit'], build: (g): InlineHistory => ({ ...g, pad: 'at limit' }) },
      { name: 'over the limit', enters: ['over the length limit'], build: (g): InlineHistory => ({ ...g, pad: 'over limit' }) },
    ],
  },
  model: (h) => {
    const [a, b] = linesOf(h);
    const compared = (text: string) => tokensOf(text).filter((t) => !(h.ignoreWhitespace && isSpace(t)));
    const ka = compared(a).map((t) => (h.ignoreWhitespace ? noSpace(t) : t));
    const kb = compared(b).map((t) => (h.ignoreWhitespace ? noSpace(t) : t));
    const [common, minChars] = lcsMinChars(ka, kb);
    const total = ka.join('').length + kb.join('').length;
    const changes = ka.length + kb.length - 2 * common;
    return { a, b, tooLong: a.length + b.length > INLINE_MAX_LENGTH, common, minShare: minChars / total, minShareBelow: total > 0 && minChars / total < 0.3, total, manyChanges: changes > Math.sqrt(INLINE_BUDGET) };
  },
  reached: (h, trace, expected) => {
    const states: string[] = [];
    const value = trace.find((o) => o.checkpoint === 'parts')?.value as { before: Part[]; after: Part[] } | null | undefined;
    const parts = value && Array.isArray(value.before) && Array.isArray(value.after) ? value : undefined;
    if (value === null && !expected.tooLong && !expected.manyChanges) states.push('whole-line change');
    if (parts && [...parts.before, ...parts.after].some((p) => p?.changed)) states.push('word change shown');
    if (h.ignoreWhitespace && expected.a.includes('foo bar') && expected.b.includes('foobar') && !expected.a.includes('foobar')) states.push('only spaces moved');
    if (expected.minShare === 0.3) states.push('shares exactly 30%');
    if (expected.a.length + expected.b.length === INLINE_MAX_LENGTH && h.pad === 'at limit') states.push('at the length limit');
    if (expected.tooLong) states.push('over the length limit');
    return states;
  },
  driver: (h, observe) => {
    const [a, b] = linesOf(h);
    try {
      observe('parts', diffInline(a, b, { ignoreWhitespace: h.ignoreWhitespace }));
      if (!h.ignoreWhitespace) observe('omitted', [diffInline(a, b, {}), diffInline(a, b)]);
    } catch (error) {
      observe('parts', { error: String(error) });
    }
  },
  check: (h, observations, expected): Verdict => {
    const parts = observations.find((o) => o.checkpoint === 'parts')?.value as { before: Part[]; after: Part[]; error?: string } | null;
    if (expected.tooLong) return differs('parts', 'inline', parts, null, 'a pair over INLINE_MAX_LENGTH was diffed by word') ?? pass;
    const omitted = observations.find((o) => o.checkpoint === 'omitted')?.value as unknown[] | undefined;
    for (const other of omitted ?? []) {
      const same = differs('omitted', 'inline', other, parts, 'leaving out the options is not the same as ignoreWhitespace: false');
      if (same) return same;
    }
    if (parts === null) {
      return expected.minShareBelow || expected.manyChanges
        ? pass
        : violation('parts', 'a pair that shares at least 30% in every minimal diff was shown as a whole-line change', 'inline', { actual: null, expected: 'word parts' });
    }
    if (!parts || parts.error !== undefined || !Array.isArray(parts.before) || !Array.isArray(parts.after)) {
      return violation('parts', 'the word diff failed', 'inline', { actual: parts, expected: 'parts or null' });
    }
    const unchanged: string[][] = [];
    let sharedChars = 0;
    for (const [side, text] of [
      [parts.before, expected.a],
      [parts.after, expected.b],
    ] as const) {
      if (side.map((p) => p.text).join('') !== text) return violation('parts', 'the parts do not give back the line', 'inline', { actual: side, expected: text });
      if (side.some((p, i) => p.text === '' || (i > 0 && side[i - 1].changed === p.changed))) return violation('parts', 'parts are empty or not merged', 'inline', { actual: side, expected: 'alternating parts' });
      // 部分の境目が単語の境目にあること、各単語の印。
      const ends = new Set<number>();
      let at = 0;
      for (const p of side) ends.add((at += p.text.length));
      const kept: string[] = [];
      let pos = 0;
      let partIndex = 0;
      let partEnd = side.length ? side[0].text.length : 0;
      for (const token of tokensOf(text)) {
        const end = pos + token.length;
        if (end > partEnd && !ends.has(pos)) return violation('parts', 'a part boundary splits a word', 'inline', { actual: side, expected: tokensOf(text) });
        while (pos >= partEnd) partEnd += side[++partIndex].text.length;
        const changed = side[partIndex].changed;
        if (h.ignoreWhitespace && isSpace(token)) {
          if (changed) return violation('parts', 'whitespace is marked while ignoring whitespace', 'inline', { actual: side, expected: 'no mark on whitespace' });
        } else if (!changed) {
          kept.push(h.ignoreWhitespace ? noSpace(token) : token);
          sharedChars += (h.ignoreWhitespace ? noSpace(token) : token).length;
        }
        pos = end;
      }
      unchanged.push(kept);
    }
    const [keptA, keptB] = unchanged;
    if (h.ignoreWhitespace) {
      // 同じ場所（印のない部分の、空白を除いた文字数で数える）で両側に印があるなら、空白を除くと違う。
      const marksAt = (side: Part[]) => {
        const marks = new Map<number, string>();
        let offset = 0;
        for (const p of side) {
          if (p.changed) marks.set(offset, (marks.get(offset) ?? '') + noSpace(p.text));
          else offset += noSpace(p.text).length;
        }
        return marks;
      };
      const marksB = marksAt(parts.after);
      for (const [offset, text] of marksAt(parts.before)) {
        if (marksB.get(offset) === text) return violation('parts', 'a change that only gained or lost spaces is marked', 'inline', { actual: [text, marksB.get(offset)], expected: 'no mark' });
      }
      if (keptA.join('') !== keptB.join('')) return violation('parts', 'the unmarked text differs between the lines', 'inline', { actual: [keptA, keptB], expected: 'the same text' });
      if (keptA.length < expected.common || keptB.length < expected.common) return violation('parts', 'more words are marked than a minimal diff needs', 'inline', { actual: [keptA.length, keptB.length], expected: `≥ ${expected.common}` });
    } else {
      const same = differs('parts', 'inline', keptA, keptB, 'the unmarked words differ between the lines');
      if (same) return same;
      if (keptA.length !== expected.common) return violation('parts', 'the word diff is not minimal', 'inline', { actual: keptA.length, expected: expected.common });
    }
    if (expected.total > 0 && sharedChars / expected.total < 0.3) return violation('parts', 'a pair sharing under 30% was diffed by word', 'inline', { actual: sharedChars / expected.total, expected: '≥ 0.3' });
    return pass;
  },
  calibrations: [
    {
      name: 'marks an unchanged word',
      law: 'inline',
      history: { constructed: 'one word replaced' },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== 'parts') return o;
          const v = o.value as { before: Part[]; after: Part[] };
          return { ...o, value: { ...v, before: v.before.map((p) => ({ ...p, changed: true })).slice(0, 1).map((p) => ({ ...p, text: v.before.map((q) => q.text).join('') })) } };
        }),
    },
    {
      name: 'diffs a pair over the limit',
      law: 'inline',
      history: { constructed: 'over the limit' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'parts' ? { ...o, value: { before: [], after: [] } } : o)),
    },
  ],
  owns: ['src/lib/text-diff.js#diffInline', 'src/lib/text-diff.js#tokenize', 'src/lib/text-diff.js#toParts'],
});

/*
この oracle は JSON の解析と書き出し（`src/lib/json-format.js` の `parseJSON`、
`stringifyNode`、`lineColumn`）が、入力の JSON を「中身を変えずに」整形するという約束を、
画面と同じ呼び方（`parseJSON` → `stringifyNode`）の戻り値で確かめる。

```ts
parseJSON(text) // → 受理するのは JSON.parse が受理する JSON だけ（先頭の BOM 1 個は読み飛ばす、入れ子は 1000 段まで）
parseJSON(text) // → それ以外は JSONSyntaxError（index は 0 以上 text.length 以下）
parseJSON('{"a":1') // → index は JSON として読めなくなる最初の位置以下。途中で終わるので、開いたままの { の 0
parseJSON('[1,]') // → index は末尾のカンマの 2
parseJSON('[1 x]').message // → index 3 の文字を「x」と名指しする（改行、タブ、制御文字 U+XXXX、空白文字 U+XXXX も同じ）
stringifyNode(parseJSON('[1.50, 1E5, 12345678901234567890]').root, { indent: '' }) // → '[1.50,1E5,12345678901234567890]'
stringifyNode(parseJSON('{"b":1,"a":2,"b":3}').root, { sortKeys: true }) // → a, b(1), b(3) の順。重複も全部残る
parseJSON('{"a":1,"a":2}').duplicateKeys // → ['a']：同じオブジェクトの中で 2 回以上出たキー
lineColumn('a\n😀b', 4) // → { line: 2, column: 2 }：列はコードポイントで数える
```

JSON.parse → JSON.stringify で整形すると、`1.50` は `1.5` に、`12345678901234567890` は
`12345678901234567000` に、重複したキーは後のものだけになる。このツールはそれを避けるために
自前で解析しているので、「JSON.parse と同じ JSON を受理し、そのうえで JSON.parse が失うものを
失わない」ことが約束の中心になる。並べ替えは UTF-16 コード単位の順なので、`"｡"`（U+FF61）は
`"😀"`（U+1F600）より後ろに来る。コードポイント順で比べる実装はここで間違える。

仕組みは 3 つある。受理の境界（JSON の文法、先頭の BOM、1000 段の入れ子上限）、
書き出しの形（数値と true/false/null は書かれたとおり、文字列は値を保って JSON.stringify と同じ
エスケープ、レイアウトは JSON.stringify(value, null, indent) と同じ、sortKeys は再帰的で安定）、
エラー位置の行と列（行は \n で区切り、列はコードポイントで数える）である。

法則は 6 つ。
- 受理の一致：どの文字列についても、parseJSON が値を返すのは、先頭の BOM を 1 個除いた文字列を
  JSON.parse が受理し、かつ入れ子が 1000 段以下のときに限る。それ以外は JSONSyntaxError を投げ、
  その index は入力の範囲内にある。根拠は docs/tools.md「src/lib/json-format.js」の節と json-format.js の BOM の注記。
- 書き出しの保存：どの JSON 文書についても、書き出しは文書の木から次の規則で決まる文字列と一致する。
  数値と true/false/null は書かれたとおり、文字列とキーは値を JSON.stringify で書いたもの、
  オブジェクトのエントリは重複を含めて書かれた順（sortKeys のときはキーの UTF-16 コード単位順で安定に）、
  配列は書かれた順、レイアウトは JSON.stringify と同じ。根拠は docs/tools.md と既存のテスト。
- 重複キーの報告：duplicateKeys は、どこかのオブジェクトの中で 2 回以上出たキーの集合と一致する。
- 行と列：どの文字列と位置についても、行は位置より前の \n の数 + 1、列はその行の先頭から位置までの
  コードポイントの数 + 1（位置がサロゲートペアの間なら前半を 1 文字と数える）。
- エラー位置：JSON.parse が受理しない文字列について、JSONSyntaxError の index は、JSON として読めなく
  なる最初の文字の位置（その手前までは、何かを書き足せば正しい JSON になる）より後ろを指さない。
  画面はこの位置を選択してスクロールするので、後ろにずれると、壊れた箇所が見えない場所を示してしまう。
  入力が途中で終わる（最後の数値やリテラルが書きかけではない）ときは、いちばん内側の開いたままの { [ "
  （\u12 のようにエスケープの途中で終わる文字列も含む）の位置を、閉じ括弧の直前がカンマならそのカンマを指す。
  ほかの壊れ方（書きかけの数値、使えないエスケープなど）では、読めなくなる文字より手前を指すのは許される。
  Decision by hiz8 (GitHub hiz8), 2026-12-08: エラー位置は壊れた位置より後ろを指さない。
  Decision by hiz8 (GitHub hiz8), 2026-12-08: 閉じていない構造はその開き位置を、末尾のカンマはそのカンマを指す。
- 名指しする文字：メッセージが名指しする文字は index の位置の文字で、「x」（コードポイント 1 つ）、改行、タブ、
  制御文字 U+XXXX、空白文字 U+XXXX のどれかの形で書く。index が読めなくなる最初の文字を指すときは、
  シングルクォートと数値に続く数値の文字を除いて、必ずその文字を名指しする。
  Decision by hiz8 (GitHub hiz8), 2026-12-08: 予期しない文字を「x」、改行、U+XXXX の形で名指しする。

oracle は文書の木（数値は符号・整数部・小数部・指数部の書き方ごと）と書き方（空白、エスケープの
種類、BOM、外側の配列の段数）を生成し、それを文字列にして解析させる。受理の法則では、さらに 1 文字の
削除・挿入・置換を加えて、壊れた JSON に近い入力を作る。モデルは JSON.parse（V8 の実装で、
本番コードとは独立）と、木から直接書き出す単純な規則で答えを出す。

「読めなくなる最初の位置」は、接頭辞を JSON.parse に渡し、失敗が入力の終わりで起きたか
（"Unexpected end of JSON input"、または "at position N" の N が接頭辞の長さ）で、二分探索して求める。
V8 のエラーメッセージの書き方に頼るので、Node を上げたときにメッセージが変わると、この oracle は
誤って失敗する（黙って通ることはない）。

この oracle が確かめないこと：エラーメッセージの、名指しする文字のほかの文面。入れ子の上限を越えたときの
位置は範囲内であることだけ（JSON.parse には上限がないため）。\r だけの改行は行として数えない
（textarea は改行を \n にそろえるため）。

gap check で残る変更（2026-12-08、npm run test:oracles、全 16 件）。どれも法則が約束していない文面か位置で、
法則を足さない限り区別できない。
- シングルクォートへの助言（5 件）：「文字列はダブルクォート（"）で囲んでください」「キーはダブルクォート…」を
  出さず、「予期しない「'」」と名指しする変更。
- 何が必要だったかを言う文面（9 件）：「キーがありません」「カンマ（,）か } が必要です」「数値の書き方が
  正しくありません」を、同じ位置の同じ文字を名指しする別の文に変える変更や、使えないエスケープの書き方。
- 読めなくなる文字より手前の位置（2 件）：{a:1} や {"a" 1} を、開き位置 0 の「{ が閉じられていません」に変える変更。
  途中で終わらない入力では、読めなくなる文字以下のどこを指してもよいため。
*/
import fc from 'fast-check';
import { differs, oracleProperty, pass, violation } from '@tanstack/oracles';
import type { Observation, Verdict } from '@tanstack/oracles';
import { lineColumn, parseJSON, stringifyNode } from '../src/lib/json-format.js';

// ---- 文書の木（生成する履歴） --------------------------------------------

type Num = {
  t: 'num';
  neg: boolean;
  /** '0'、または [先頭の 1〜9, 続く数字] */
  int: '0' | [string, string];
  /** 小数部の数字（'' なら小数部なし） */
  frac: string;
  exp: null | { e: 'e' | 'E'; sign: '' | '+' | '-'; digits: string };
};
type Lit = { t: 'lit'; v: 'true' | 'false' | 'null' };
type Str = { t: 'str'; v: string };
type Arr = { t: 'arr'; items: Doc[] };
type Obj = { t: 'obj'; entries: { k: string; v: Doc }[] };
type Doc = Num | Lit | Str | Arr | Obj;

type Style = {
  /** トークンの間に順に使う空白（JSON の空白 4 種だけ） */
  ws: string[];
  /** 文字列の書き方 */
  esc: 'plain' | 'u-lower' | 'u-upper' | 'solidus';
};

type DocHistory = {
  doc: Doc;
  style: Style;
  bom: boolean;
  /** 文書を包む配列の段数 */
  nest: number;
  indent: '' | '  ' | '    ' | '\t';
  sortKeys: boolean;
};

type Edit = { kind: 'none' | 'delete' | 'insert' | 'replace' | 'truncate'; at: number; ch: string };
type InputHistory = DocHistory & { edit: Edit };

const DIGIT = fc.constantFrom('0', '1', '2', '3', '4', '5', '6', '7', '8', '9');
const digits = (minLength: number, maxLength: number) => fc.string({ unit: DIGIT, minLength, maxLength });

// 文字列に入れる文字：エスケープが必要なもの、サロゲートの片割れ、並べ替えで順序が分かれるもの、任意のコードポイント。
const SPECIAL_CHARS = ['a', 'B', '_', '"', '\\', '/', '\u0000', '\u001f', '\b', '\f', '\n', '\r', '\t', '\u007f', '\u2028', '\uD800', '\uDC00', '\uFF61', '\uD83D\uDE00', '\u00E9', '\u3042'];
const CHAR = fc.oneof(fc.constantFrom(...SPECIAL_CHARS), fc.string({ unit: 'binary', minLength: 1, maxLength: 1 }));
const text = (maxLength: number) => fc.string({ unit: CHAR, maxLength });
// キーは重複しやすいように小さな集合からも選ぶ。__proto__ や constructor もただのデータとして扱われる必要がある。
const KEY = fc.oneof(fc.constantFrom('a', 'b', 'B', '_', '', '__proto__', 'constructor', '\uFF61', '\uD83D\uDE00', '\uD800'), text(4));

const numArb: fc.Arbitrary<Num> = fc.record({
  t: fc.constant('num' as const),
  neg: fc.boolean(),
  int: fc.oneof(fc.constant('0' as const), fc.tuple(fc.constantFrom('1', '2', '3', '4', '5', '6', '7', '8', '9'), digits(0, 24))),
  frac: digits(0, 4),
  exp: fc.option(fc.record({ e: fc.constantFrom('e' as const, 'E' as const), sign: fc.constantFrom('' as const, '+' as const, '-' as const), digits: digits(1, 3) }), { nil: null }),
});

const { doc: docArb } = fc.letrec<{ doc: Doc }>((tie) => ({
  doc: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    numArb,
    fc.record({ t: fc.constant('lit' as const), v: fc.constantFrom('true' as const, 'false' as const, 'null' as const) }),
    fc.record({ t: fc.constant('str' as const), v: text(8) }),
    fc.record({ t: fc.constant('arr' as const), items: fc.array(tie('doc'), { maxLength: 4 }) }),
    fc.record({ t: fc.constant('obj' as const), entries: fc.array(fc.record({ k: KEY, v: tie('doc') }), { maxLength: 5 }) }),
  ),
}));

const styleArb: fc.Arbitrary<Style> = fc.record({
  ws: fc.array(fc.constantFrom('', ' ', '\t', '\n', '\r', '\r\n  '), { minLength: 1, maxLength: 5 }),
  esc: fc.constantFrom('plain' as const, 'u-lower' as const, 'u-upper' as const, 'solidus' as const),
});

const INDENT = fc.constantFrom('' as const, '  ' as const, '    ' as const, '\t' as const);

// 書き出しの法則用：入れ子の上限に届かない、正しい文書だけ。
const docHistoryArb: fc.Arbitrary<DocHistory> = fc.record({
  doc: docArb,
  style: styleArb,
  bom: fc.boolean(),
  nest: fc.integer({ min: 0, max: 2 }),
  indent: INDENT,
  sortKeys: fc.boolean(),
});

// 受理の法則用：1 文字の編集か、途中で切る（貼り付けが途中で切れる）編集を加える。外側の配列はふだんは浅く
// （編集が文書の中に落ちるように）、ときどき上限を越えるところまで深くする。
const EDIT_CHARS = ['{', '}', '[', ']', ',', ':', '"', '\\', '0', '1', '-', '+', '.', 'e', 't', 'u', ' ', '\n', '\t', '\r', "'", '\u0000', '\u007F', '\uFEFF', '\u00A0', '\uD83D\uDE00', 'x'];
const inputHistoryArb: fc.Arbitrary<InputHistory> = fc.record({
  doc: docArb,
  style: styleArb,
  bom: fc.boolean(),
  nest: fc.oneof({ arbitrary: fc.integer({ min: 0, max: 2 }), weight: 9 }, { arbitrary: fc.integer({ min: 0, max: 1001 }), weight: 1 }),
  indent: INDENT,
  sortKeys: fc.boolean(),
  edit: fc.record({
    kind: fc.constantFrom('none' as const, 'delete' as const, 'insert' as const, 'replace' as const, 'truncate' as const),
    at: fc.nat(),
    ch: fc.constantFrom(...EDIT_CHARS),
  }),
});

// ---- 履歴から入力文字列を作る（resolve） ------------------------------------

function hex4(code: number, upper: boolean) {
  const h = code.toString(16).padStart(4, '0');
  return `\\u${upper ? h.toUpperCase() : h}`;
}

/** 文字列を JSON の文字列リテラルとして書く。どの書き方も JSON.parse で同じ値に戻る。 */
function writeString(value: string, esc: Style['esc']) {
  if (esc === 'u-lower' || esc === 'u-upper') {
    let out = '"';
    for (let i = 0; i < value.length; i += 1) out += hex4(value.charCodeAt(i), esc === 'u-upper');
    return `${out}"`;
  }
  const plain = JSON.stringify(value);
  return esc === 'solidus' ? plain.replaceAll('/', '\\/') : plain;
}

function writeNumber(n: Num) {
  const int = n.int === '0' ? '0' : n.int[0] + n.int[1];
  const frac = n.frac ? `.${n.frac}` : '';
  const exp = n.exp ? `${n.exp.e}${n.exp.sign}${n.exp.digits}` : '';
  return `${n.neg ? '-' : ''}${int}${frac}${exp}`;
}

/** 生成した木を、生成した空白とエスケープで JSON テキストにする（本番の解析器を通さない）。 */
function writeInput(h: DocHistory) {
  let slot = 0;
  const ws = () => h.style.ws[slot++ % h.style.ws.length];
  const write = (d: Doc): string => {
    switch (d.t) {
      case 'num':
        return writeNumber(d);
      case 'lit':
        return d.v;
      case 'str':
        return writeString(d.v, h.style.esc);
      case 'arr':
        return `[${ws()}${d.items.map((item) => write(item) + ws()).join(`,${ws()}`)}]`;
      case 'obj':
        return `{${ws()}${d.entries.map((e) => `${writeString(e.k, h.style.esc)}${ws()}:${ws()}${write(e.v)}${ws()}`).join(`,${ws()}`)}}`;
    }
  };
  const body = `${ws()}${'['.repeat(h.nest)}${write(h.doc)}${']'.repeat(h.nest)}${ws()}`;
  return (h.bom ? '\uFEFF' : '') + body;
}

function applyEdit(input: string, edit: Edit) {
  const at = edit.at % (input.length + 1);
  switch (edit.kind) {
    case 'none':
      return input;
    case 'delete':
      return input.slice(0, at) + input.slice(at + 1);
    case 'insert':
      return input.slice(0, at) + edit.ch + input.slice(at);
    case 'replace':
      return input.slice(0, at) + edit.ch + input.slice(at + 1);
    case 'truncate':
      return input.slice(0, at);
  }
}

// ---- 壊れた入力の決まった形（構築履歴） -------------------------------------

const PLAIN: Style = { ws: [''], esc: 'plain' };
const TRUE: Doc = { t: 'lit', v: 'true' };
/** 空白なしで書いた文書に編集を 1 つ加える履歴。 */
const broken = (g: InputHistory, doc: Doc, edit: (written: string) => Edit): InputHistory => {
  const h: InputHistory = { ...g, doc, style: PLAIN, bom: false, nest: 0, edit: { kind: 'none', at: 0, ch: ',' } };
  return { ...h, edit: edit(writeInput(h)) };
};
/** 典型的な壊れ方：空、閉じていない [ / { / "、文字列の中の \ で終わる、末尾のカンマ、コロンなし、キーで終わる、シングルクォート。 */
const BROKEN_SHAPES: { name: string; enters: string[]; build: (g: InputHistory) => InputHistory }[] = [
  { name: 'empty input', enters: ['empty input'], build: (g) => broken(g, TRUE, () => ({ kind: 'truncate', at: 0, ch: ',' })) },
  { name: 'unclosed array', enters: ['unclosed array'], build: (g) => broken(g, { t: 'arr', items: [g.doc] }, (w) => ({ kind: 'truncate', at: w.length - 1, ch: ',' })) },
  { name: 'unclosed string', enters: ['ends inside a string'], build: (g) => broken(g, { t: 'str', v: 'abc' }, (w) => ({ kind: 'truncate', at: w.length - 1, ch: ',' })) },
  { name: 'ends after a backslash', enters: ['ends after a backslash'], build: (g) => broken(g, { t: 'str', v: '\\' }, () => ({ kind: 'truncate', at: 2, ch: ',' })) },
  { name: 'trailing comma in an object', enters: ['trailing comma in an object'], build: (g) => broken(g, { t: 'obj', entries: [{ k: 'a', v: TRUE }] }, (w) => ({ kind: 'insert', at: w.length - 1, ch: ',' })) },
  { name: 'trailing comma in an array', enters: ['trailing comma in an array'], build: (g) => broken(g, { t: 'arr', items: [TRUE] }, (w) => ({ kind: 'insert', at: w.length - 1, ch: ',' })) },
  { name: 'missing colon', enters: ['missing colon'], build: (g) => broken(g, { t: 'obj', entries: [{ k: 'a', v: TRUE }] }, (w) => ({ kind: 'replace', at: w.indexOf(':'), ch: ' ' })) },
  { name: 'ends after a key', enters: ['ends after a key'], build: (g) => broken(g, { t: 'obj', entries: [{ k: 'a', v: TRUE }] }, (w) => ({ kind: 'truncate', at: w.indexOf(':'), ch: ',' })) },
  { name: 'single-quoted key', enters: ['not a key'], build: (g) => broken(g, { t: 'obj', entries: [{ k: 'a', v: TRUE }] }, () => ({ kind: 'replace', at: 1, ch: "'" })) },
];

/**
 * 読める接頭辞（JSON として途中まで正しい文字列）の、終わりの状態。本番の解析器を使わない。位置はすべて input の中の位置。
 * top / topAt：いちばん内側の開いたままのもの（'[' / '{' / '"'、文字列の中の \ の直後なら '\\'）とその開き位置。
 * last / lastAt：最後の意味のある記号（キーを読み終えた直後は 'key'）とその位置。
 * tail：接頭辞の終わりの、文字列の外の数値やリテラルの書きかけ（書き終えていれば ''）。
 */
function prefixState(input: string, from: number, to: number) {
  const open: { ch: string; at: number }[] = [];
  let string: number | null = null;
  let escaped = false;
  let isKey = false;
  let last = '';
  let lastAt = -1;
  for (let i = from; i < to; i += 1) {
    const ch = input[i];
    if (string !== null) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') {
        string = null;
        last = isKey ? 'key' : '"';
        lastAt = i;
      }
      continue;
    }
    if (ch === '"') {
      string = i;
      isKey = open.at(-1)?.ch === '{' && (last === '{' || last === ',');
      continue;
    }
    if (ch === '{' || ch === '[') open.push({ ch, at: i });
    else if (ch === '}' || ch === ']') open.pop();
    if (!/\s/.test(ch)) {
      last = ch;
      lastAt = i;
    }
  }
  const run = string === null ? (/[-+.0-9A-Za-z]+$/.exec(input.slice(from, to))?.[0] ?? '') : '';
  // JSON の数値の文法（RFC 8259 §6）と、3 つのリテラル。
  const complete = run === '' || /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/.test(run) || ['true', 'false', 'null'].includes(run);
  return {
    top: string !== null ? (escaped ? '\\' : '"') : open.at(-1)?.ch,
    topAt: string ?? open.at(-1)?.at ?? null,
    last,
    lastAt,
    tail: complete ? '' : run,
  };
}

function depthOf(d: Doc): number {
  if (d.t === 'arr') return 1 + Math.max(0, ...d.items.map(depthOf));
  if (d.t === 'obj') return 1 + Math.max(0, ...d.entries.map((e) => depthOf(e.v)));
  return 0;
}

// ---- モデル（本番コードを使わない） ---------------------------------------

/** 入れ子の上限（docs/tools.md：Nesting is capped at MAX_DEPTH (1000)）。 */
const NESTING_LIMIT = 1000;

function depthOfValue(value: unknown): number {
  if (value === null || typeof value !== 'object') return 0;
  const children = Array.isArray(value) ? value : Object.values(value);
  return 1 + Math.max(0, ...children.map(depthOfValue));
}

/** 受理の法則のモデル：先頭の BOM 1 個を除いて JSON.parse が受理し、入れ子が上限以下なら受理。 */
function expectAccepted(input: string): { accepted: boolean; depth: number } {
  const body = input.startsWith('\uFEFF') ? input.slice(1) : input;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { accepted: false, depth: -1 };
  }
  const depth = depthOfValue(parsed);
  return { accepted: depth <= NESTING_LIMIT, depth };
}

/** UTF-16 コード単位の順（docs/tools.md：by UTF-16 code unit (locale-independent)）。 */
function compareCodeUnits(a: string, b: string) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    const d = a.charCodeAt(i) - b.charCodeAt(i);
    if (d !== 0) return d;
  }
  return a.length - b.length;
}

/** 書き出しの法則のモデル：木から、JSON.stringify(value, null, indent) と同じレイアウトで書く。 */
function expectOutput(h: DocHistory): string {
  const colon = h.indent ? ': ' : ':';
  const layout = (open: string, close: string, children: string[], level: number) => {
    if (children.length === 0) return open + close;
    if (!h.indent) return open + children.join(',') + close;
    const pad = h.indent.repeat(level + 1);
    return `${open}\n${children.map((c) => pad + c).join(',\n')}\n${h.indent.repeat(level)}${close}`;
  };
  const write = (d: Doc, level: number): string => {
    switch (d.t) {
      case 'num':
        return writeNumber(d);
      case 'lit':
        return d.v;
      case 'str':
        return JSON.stringify(d.v);
      case 'arr':
        return layout('[', ']', d.items.map((item) => write(item, level + 1)), level);
      case 'obj': {
        // Array.prototype.toSorted は安定なので、同じキーは書かれた順のまま残る。
        const entries = h.sortKeys ? d.entries.toSorted((x, y) => compareCodeUnits(x.k, y.k)) : d.entries;
        return layout('{', '}', entries.map((e) => JSON.stringify(e.k) + colon + write(e.v, level + 1)), level);
      }
    }
  };
  let wrapped: Doc = h.doc;
  for (let i = 0; i < h.nest; i += 1) wrapped = { t: 'arr', items: [wrapped] };
  return write(wrapped, 0);
}

/** 重複キーの法則のモデル：どこかのオブジェクトの中で 2 回以上出たキーの集合（並べて返す）。 */
function expectDuplicates(d: Doc): string[] {
  const found = new Set<string>();
  const walk = (node: Doc) => {
    if (node.t === 'arr') node.items.forEach(walk);
    if (node.t === 'obj') {
      const counts = new Map<string, number>();
      for (const e of node.entries) counts.set(e.k, (counts.get(e.k) ?? 0) + 1);
      for (const [k, c] of counts) if (c > 1) found.add(k);
      node.entries.forEach((e) => walk(e.v));
    }
  };
  walk(d);
  return [...found].sort(compareCodeUnits);
}

// ---- ドライバー（本番コードを画面と同じ順に呼ぶ） ---------------------------

type Outcome =
  | { kind: 'ok'; output: string; duplicateKeys: string[] }
  | { kind: 'error'; name: string; index: unknown; message: string };

function runProduction(input: string, indent: string, sortKeys: boolean): Outcome {
  try {
    const { root, duplicateKeys } = parseJSON(input);
    const output: string = stringifyNode(root, { indent, sortKeys });
    return { kind: 'ok', output, duplicateKeys: [...duplicateKeys].sort(compareCodeUnits) };
  } catch (error) {
    const e = error as Error & { index?: unknown };
    return { kind: 'error', name: Object.prototype.toString.call(e) === '[object Error]' ? e.name : String(e), index: e.index ?? null, message: String(e.message) };
  }
}

const outcomeOf = (observations: ReadonlyArray<Observation>) =>
  observations.find((o) => o.checkpoint === 'result')?.value as Outcome | undefined;

// ---- 法則 1：受理の一致 ----------------------------------------------------

type InputPlan = { input: string; history: InputHistory };

oracleProperty({
  id: 'json-format/accepts-exactly-json',
  law: {
    statement:
      'どの文字列についても、parseJSON が値を返すのは、先頭の BOM を 1 個除いた文字列を JSON.parse が受理し、かつ入れ子が 1000 段以下のときに限る。それ以外は JSONSyntaxError を投げ、その index は 0 以上 入力の長さ以下の整数である。',
    authority:
      'docs/tools.md「src/lib/json-format.js」の節（Syntax errors are JSONSyntaxError with an index / Nesting is capped at MAX_DEPTH (1000) and reported as a JSONSyntaxError）と、src/lib/json-format.js の parseDocument の注記（先頭の BOM は読み飛ばす）。',
    limits: 'エラーメッセージの文面は確かめない（名指しする文字は法則「error names character」が受け持つ）。index がどこを指すかは法則「error position」が受け持つ。編集は 1 文字か、途中で切るものだけ。',
  },
  histories: {
    arbitrary: inputHistoryArb,
    runs: 150,
    fixedSeeds: [1],
    states: ['accepted', 'rejected', 'leading BOM accepted', 'nesting at the limit', 'nesting past the limit'],
    constructed: [
      { name: 'unchanged document', enters: ['accepted'], build: (g): InputHistory => ({ ...g, bom: false, nest: 0, edit: { kind: 'none', at: 0, ch: ',' } }) },
      { name: 'leading comma', enters: ['rejected'], build: (g): InputHistory => ({ ...g, edit: { kind: 'insert', at: 0, ch: ',' } }) },
      { name: 'leading BOM', enters: ['accepted', 'leading BOM accepted'], build: (g): InputHistory => ({ ...g, bom: true, nest: 0, edit: { kind: 'none', at: 0, ch: ',' } }) },
      { name: 'nesting at the limit', enters: ['accepted', 'nesting at the limit'], build: (g): InputHistory => ({ ...g, nest: Math.max(0, NESTING_LIMIT - depthOf(g.doc)), edit: { kind: 'none', at: 0, ch: ',' } }) },
      { name: 'nesting past the limit', enters: ['rejected', 'nesting past the limit'], build: (g): InputHistory => ({ ...g, nest: Math.max(0, NESTING_LIMIT + 1 - depthOf(g.doc)), edit: { kind: 'none', at: 0, ch: ',' } }) },
      ...BROKEN_SHAPES.map((shape) => ({ ...shape, enters: ['rejected'] })),
    ],
  },
  resolve: (history): InputPlan => ({ input: applyEdit(writeInput(history), history.edit), history }),
  model: (plan) => expectAccepted(plan.input),
  reached: (plan, _trace, expected) => {
    const states = [expected.accepted ? 'accepted' : 'rejected'];
    if (expected.accepted && plan.input.startsWith('\uFEFF')) states.push('leading BOM accepted');
    if (expected.depth === NESTING_LIMIT) states.push('nesting at the limit');
    if (expected.depth === NESTING_LIMIT + 1) states.push('nesting past the limit');
    return states;
  },
  driver: (plan, observe) => {
    observe('result', runProduction(plan.input, '', false));
  },
  check: (plan, observations, expected): Verdict => {
    const outcome = outcomeOf(observations);
    if (!outcome) return violation('result', 'no result was observed', 'accepts exactly JSON');
    if (expected.accepted) {
      return differs('result', 'accepts exactly JSON', outcome.kind, 'ok', 'parseJSON rejected JSON that JSON.parse accepts') ?? pass;
    }
    if (outcome.kind === 'ok') return violation('result', 'parseJSON accepted text that is not JSON', 'accepts exactly JSON', { actual: outcome.output, expected: 'JSONSyntaxError' });
    return (
      differs('result', 'accepts exactly JSON', outcome.name, 'JSONSyntaxError', 'the error is not a JSONSyntaxError') ??
      (Number.isInteger(outcome.index) && (outcome.index as number) >= 0 && (outcome.index as number) <= plan.input.length
        ? pass
        : violation('result', 'the error index is outside the input', 'accepts exactly JSON', { actual: outcome.index, expected: `0..${plan.input.length}` }))
    );
  },
  calibrations: [
    {
      name: 'accepts nesting past the limit',
      law: 'accepts exactly JSON',
      history: { constructed: 'nesting past the limit' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'result' ? { ...o, value: { kind: 'ok', output: '[]', duplicateKeys: [] } } : o)),
    },
    {
      name: 'error index past the end',
      law: 'accepts exactly JSON',
      difference: 'outside the input',
      history: { constructed: 'leading comma' },
      corrupt: (trace, plan) => trace.map((o) => (o.checkpoint === 'result' ? { ...o, value: { ...(o.value as object), index: plan.input.length + 1 } } : o)),
    },
  ],
  owns: ['src/lib/json-format.js#parseJSON'],
});

// ---- 法則 5：エラー位置 ------------------------------------------------------

/** 接頭辞が、何かを書き足せば正しい JSON になるか（V8 の JSON.parse が入力の終わりで失敗したか）。 */
function isViablePrefix(prefix: string) {
  try {
    JSON.parse(prefix);
    return true;
  } catch (error) {
    const message = String((error as Error).message);
    if (message === 'Unexpected end of JSON input') return true;
    // V8 のメッセージには入力の抜粋が入るので、末尾の位置だけを読む。
    const at = / at position (\d+)(?: \(line \d+ column \d+\))?$/.exec(message);
    return at !== null && Number(at[1]) === prefix.length;
  }
}

/** JSON として読めなくなる最初の文字の位置（全体が読める接頭辞なら入力の長さ）。先頭の BOM 1 個は読み飛ばす。 */
function firstUnreadable(input: string) {
  const bom = input.startsWith('\uFEFF') ? 1 : 0;
  const body = input.slice(bom);
  if (isViablePrefix(body)) return input.length;
  // 読める接頭辞の最長の長さを二分探索する（読める接頭辞の接頭辞は読める）。
  let low = 0;
  let high = body.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (isViablePrefix(body.slice(0, mid))) low = mid;
    else high = mid - 1;
  }
  return bom + low;
}

oracleProperty({
  id: 'json-format/error-position',
  law: {
    statement:
      'JSON.parse が受理しない（先頭の BOM 1 個を除いて）どの文字列についても、parseJSON が投げる JSONSyntaxError の index は、JSON として読めなくなる最初の文字の位置以下である。入力が途中で終わる（最後の数値やリテラルが書きかけではない）ときは、いちばん内側の開いたままの { [ " の位置（何も開いていなければ入力の終わり）を指す。読めなくなる文字が、開いたままの構造を閉じる } か ] で、その直前の記号がカンマなら、そのカンマを指す。',
    authority:
      'Decision by hiz8 (GitHub hiz8), 2026-12-08: エラー位置は壊れた位置より後ろを指さない。Decision by hiz8 (GitHub hiz8), 2026-12-08: 閉じていない構造はその開き位置を、末尾のカンマはそのカンマを指す。docs/tools.md「src/lib/json-format.js」の節（the UI shows line/column, selects the spot and scrolls to it）と、tests/unit/json-format.test.mjs の ERRORS（{"a":1 → 0、"abc → 0、{"a":1,} → 6）。',
    limits:
      '入れ子の上限だけで拒まれる入力（JSON.parse は受理する）は対象外で、範囲内であることは法則「accepts exactly JSON」が確かめる。ほかの壊れ方（書きかけの数値やリテラル、使えないエスケープ、予期しない文字）は、読めなくなる文字以下であることだけを確かめる。「読めなくなる位置」は V8 のエラーメッセージから求めるので、その書き方が変わると誤って失敗する。',
  },
  histories: {
    arbitrary: inputHistoryArb,
    runs: 150,
    fixedSeeds: [1],
    states: [
      'rejected by JSON.parse',
      'points before the unreadable character',
      'unreadable at the end',
      'ends with a structure open',
      'ends inside an escape',
      'ends inside a nested structure',
      'escape that JSON does not have',
      'empty input',
      'unclosed array',
      'ends inside a string',
      'ends after a backslash',
      'trailing comma in an object',
      'trailing comma in an array',
      'missing colon',
      'ends after a key',
      'not a key',
    ],
    constructed: [
      { name: 'leading comma', enters: ['rejected by JSON.parse'], build: (g): InputHistory => ({ ...g, edit: { kind: 'insert', at: 0, ch: ',' } }) },
      {
        name: 'unclosed object',
        enters: ['rejected by JSON.parse', 'points before the unreadable character', 'unreadable at the end'],
        build: (g): InputHistory => {
          const h: InputHistory = { ...g, bom: false, nest: 0, doc: { t: 'obj', entries: [{ k: 'a', v: g.doc }] }, edit: { kind: 'none', at: 0, ch: '}' } };
          return { ...h, edit: { kind: 'delete', at: writeInput(h).lastIndexOf('}'), ch: '}' } };
        },
      },
      ...BROKEN_SHAPES.map((shape) => ({ ...shape, enters: ['rejected by JSON.parse', ...shape.enters] })),
      {
        name: 'ends inside a \\u escape',
        enters: ['rejected by JSON.parse', 'ends with a structure open', 'ends inside an escape'],
        // ["\u3042"] を ["\u30 で切る。
        build: (g): InputHistory => ({ ...broken(g, { t: 'arr', items: [{ t: 'str', v: '\u3042' }] }, () => ({ kind: 'truncate', at: 6, ch: ',' })), style: { ws: [''], esc: 'u-lower' } }),
      },
      {
        name: 'ends after a colon',
        enters: ['rejected by JSON.parse', 'ends with a structure open'],
        build: (g): InputHistory => broken(g, { t: 'obj', entries: [{ k: 'a', v: TRUE }] }, (w) => ({ kind: 'truncate', at: w.indexOf(':') + 1, ch: ',' })),
      },
      {
        name: 'escape that JSON does not have',
        enters: ['rejected by JSON.parse', 'escape that JSON does not have'],
        // "ab" の a の前に \ を入れて "\ab" にする。
        build: (g): InputHistory => broken(g, { t: 'str', v: 'ab' }, () => ({ kind: 'insert', at: 1, ch: '\\' })),
      },
      {
        name: 'ends inside a nested object',
        enters: ['rejected by JSON.parse', 'ends with a structure open', 'ends inside a nested structure'],
        build: (g): InputHistory => broken(g, { t: 'arr', items: [TRUE, { t: 'obj', entries: [{ k: 'a', v: TRUE }] }] }, (w) => ({ kind: 'truncate', at: w.length - 2, ch: ',' })),
      },
    ],
  },
  resolve: (history): InputPlan => ({ input: applyEdit(writeInput(history), history.edit), history }),
  model: (plan) => {
    const { accepted, depth } = expectAccepted(plan.input);
    // 入れ子の上限だけで拒まれる入力（JSON.parse は受理）は、この法則の対象外。
    const judged = !accepted && depth === -1;
    const limit = judged ? firstUnreadable(plan.input) : plan.input.length;
    const state = prefixState(plan.input, plan.input.startsWith('\uFEFF') ? 1 : 0, limit);
    const next = plan.input[limit];
    /** index がちょうど決まる場合の位置（決まらなければ null で、limit 以下ならよい）。 */
    let exact: number | null = null;
    if (judged && next === undefined && state.tail === '') exact = state.topAt ?? plan.input.length;
    const closes = (state.top === '[' && next === ']') || (state.top === '{' && next === '}');
    if (judged && closes && state.last === ',') exact = state.lastAt;
    return { judged, limit, exact, state, next };
  },
  reached: (plan, trace, expected) => {
    if (!expected.judged) return [];
    const states = ['rejected by JSON.parse'];
    if (expected.limit === plan.input.length) states.push('unreadable at the end');
    const bom = plan.input.startsWith('\uFEFF') ? 1 : 0;
    const { top, topAt, last } = expected.state;
    const next = expected.next;
    if (next === undefined && expected.exact !== null && topAt !== null) {
      states.push('ends with a structure open');
      if (/\\u[0-9a-fA-F]{0,3}$/.test(plan.input) && top === '"') states.push('ends inside an escape');
      if (topAt > bom && /[[{]/.test(plan.input[topAt]) && prefixState(plan.input, bom, topAt).top !== undefined) states.push('ends inside a nested structure');
    }
    if (plan.input.slice(bom).trim() === '') states.push('empty input');
    if (next === undefined && top === '[') states.push('unclosed array');
    if (next === undefined && top === '"') states.push('ends inside a string');
    if (next === undefined && top === '\\') states.push('ends after a backslash');
    if (next === '}' && last === ',') states.push('trailing comma in an object');
    if (next === ']' && last === ',') states.push('trailing comma in an array');
    if (next !== undefined && last === 'key') states.push('missing colon');
    if (next === undefined && last === 'key') states.push('ends after a key');
    if (next !== undefined && top === '{' && (last === '{' || last === ',')) states.push('not a key');
    if (next !== undefined && top === '\\') states.push('escape that JSON does not have');
    const outcome = outcomeOf(trace);
    if (outcome?.kind === 'error' && typeof outcome.index === 'number' && outcome.index < expected.limit) states.push('points before the unreadable character');
    return states;
  },
  driver: (plan, observe) => {
    observe('result', runProduction(plan.input, '', false));
  },
  check: (plan, observations, expected): Verdict => {
    if (!expected.judged) return pass;
    const outcome = outcomeOf(observations);
    if (!outcome || outcome.kind !== 'error') return violation('result', 'parseJSON accepted text that JSON.parse rejects', 'error position', { actual: outcome, expected: 'JSONSyntaxError' });
    if (typeof outcome.index !== 'number' || !(outcome.index <= expected.limit)) {
      return violation('result', 'the error index points past the first unreadable character', 'error position', { actual: outcome.index, expected: `0..${expected.limit} of ${plan.input.length}` });
    }
    if (expected.exact !== null) {
      return differs('result', 'error position', outcome.index, expected.exact, 'the error index is not the open structure or the trailing comma') ?? pass;
    }
    return pass;
  },
  calibrations: [
    {
      name: 'points at the end of the input',
      law: 'error position',
      difference: 'past the first unreadable character',
      history: { constructed: 'leading comma' },
      corrupt: (trace, plan) => trace.map((o) => (o.checkpoint === 'result' ? { ...o, value: { ...(o.value as object), index: plan.input.length } } : o)),
    },
    {
      name: 'points at the closing bracket after a trailing comma',
      law: 'error position',
      difference: 'open structure or the trailing comma',
      history: { constructed: 'trailing comma in an array' },
      corrupt: (trace, plan) => trace.map((o) => (o.checkpoint === 'result' ? { ...o, value: { ...(o.value as object), index: plan.input.lastIndexOf(']') } } : o)),
    },
    {
      name: 'points at the outer structure',
      law: 'error position',
      difference: 'open structure or the trailing comma',
      history: { constructed: 'ends inside a nested object' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'result' ? { ...o, value: { ...(o.value as object), index: 0 } } : o)),
    },
  ],
  owns: ['src/lib/json-format.js#parseJSON'],
});

// ---- 法則 6：エラーメッセージが名指しする文字 ----------------------------------

/** 画面に出す 1 文字の書き方（コードポイント単位）。 */
function describeAt(input: string, index: number) {
  const code = input.codePointAt(index)!;
  const ch = String.fromCodePoint(code);
  const hex = `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
  if (ch === '\n') return '改行';
  if (ch === '\t') return 'タブ';
  if (code < 0x20 || code === 0x7f) return `制御文字 ${hex}`;
  if (/\s/u.test(ch)) return `空白文字 ${hex}`;
  return `「${ch}」`;
}

/** メッセージの中の、1 文字の書き方（4 つの形）をすべて取り出す。 */
const NAMED = /「[^]+?」|改行|タブ|(?:制御文字|空白文字) U\+[0-9A-F]{4,6}/gu;

const named = (g: InputHistory, doc: Doc, at: (written: string) => number, ch: string) => broken(g, doc, (w) => ({ kind: 'insert', at: at(w), ch }));

oracleProperty({
  id: 'json-format/error-names-character',
  law: {
    statement:
      'JSON.parse が受理しない（先頭の BOM 1 個を除いて）どの文字列についても、JSONSyntaxError のメッセージが名指しする文字は index の位置の文字で、改行は「改行」、タブは「タブ」、ほかの制御文字（U+0000〜U+001F、U+007F）は「制御文字 U+XXXX」、ほかの空白文字は「空白文字 U+XXXX」、それ以外は「x」（コードポイント 1 つ）と書く。index が JSON として読めなくなる最初の文字を指すときは、その文字を名指しする（シングルクォートと、数値に続く数値の文字を除く）。',
    authority: 'Decision by hiz8 (GitHub hiz8), 2026-12-08: 予期しない文字を「x」、改行、U+XXXX の形で名指しする。tests/unit/json-format.test.mjs の ERRORS（"a\\tb" → タブ、NaN → 予期しない「N」、{"a":1} x → 余分な「x」）。',
    limits:
      'メッセージの残りの文面（「{ が閉じられていません」「キーはダブルクォートで囲んでください」など）は確かめない。シングルクォートは、値やキーの位置では二重引用符を使うよう促すので、名指しを求めない。数値に続く数値の文字（01 の 1、1.5. の 2 つ目の .）は、数値の書き方の誤りとして伝える。',
  },
  histories: {
    arbitrary: inputHistoryArb,
    runs: 150,
    fixedSeeds: [1],
    states: ['unreadable character in the input', 'newline named', 'tab named', 'control character named', 'whitespace named', 'astral character named', 'U+007F named'],
    constructed: [
      { name: 'newline in a string', enters: ['unreadable character in the input', 'newline named'], build: (g): InputHistory => named(g, { t: 'str', v: 'ab' }, () => 2, '\n') },
      { name: 'tab in a string', enters: ['unreadable character in the input', 'tab named'], build: (g): InputHistory => named(g, { t: 'str', v: 'ab' }, () => 2, '\t') },
      { name: 'NUL in a string', enters: ['unreadable character in the input', 'control character named'], build: (g): InputHistory => named(g, { t: 'str', v: 'ab' }, () => 2, '\u0000') },
      { name: 'no-break space in an array', enters: ['unreadable character in the input', 'whitespace named'], build: (g): InputHistory => named(g, { t: 'arr', items: [TRUE] }, () => 1, '\u00A0') },
      { name: 'astral character after a value', enters: ['unreadable character in the input', 'astral character named'], build: (g): InputHistory => named(g, { t: 'arr', items: [TRUE] }, (w) => w.length - 1, '\uD83D\uDE00') },
      { name: 'DEL as a key', enters: ['unreadable character in the input', 'U+007F named'], build: (g): InputHistory => named(g, { t: 'obj', entries: [{ k: 'a', v: TRUE }] }, () => 1, '\u007F') },
    ],
  },
  resolve: (history): InputPlan => ({ input: applyEdit(writeInput(history), history.edit), history }),
  model: (plan) => {
    const { accepted, depth } = expectAccepted(plan.input);
    const judged = !accepted && depth === -1;
    return { judged, limit: judged ? firstUnreadable(plan.input) : plan.input.length };
  },
  reached: (plan, _trace, expected) => {
    if (!expected.judged || expected.limit >= plan.input.length) return [];
    const states = ['unreadable character in the input'];
    const code = plan.input.codePointAt(expected.limit)!;
    if (code === 0x0a) states.push('newline named');
    else if (code === 0x09) states.push('tab named');
    else if (code === 0x7f) states.push('U+007F named');
    else if (code < 0x20) states.push('control character named');
    else if (/\s/u.test(String.fromCodePoint(code))) states.push('whitespace named');
    else if (code > 0xffff) states.push('astral character named');
    return states;
  },
  driver: (plan, observe) => {
    observe('result', runProduction(plan.input, '', false));
  },
  check: (plan, observations, expected): Verdict => {
    if (!expected.judged) return pass;
    const outcome = outcomeOf(observations);
    // 拒むかどうかと index の範囲は、法則「accepts exactly JSON」と「error position」が受け持つ。
    if (!outcome || outcome.kind !== 'error' || typeof outcome.index !== 'number' || !(outcome.index < plan.input.length)) return pass;
    const want = describeAt(plan.input, outcome.index);
    for (const [found] of outcome.message.matchAll(NAMED)) {
      if (found !== want) return violation('result', 'the message names a character other than the one at the index', 'error names character', { actual: outcome.message, expected: want });
    }
    const at = plan.input[outcome.index];
    const afterNumber = /[-+.0-9eE]/.test(at) && /[-+.0-9eE]/.test(plan.input[outcome.index - 1] ?? '');
    if (outcome.index === expected.limit && at !== "'" && !afterNumber && !outcome.message.includes(want)) {
      return violation('result', 'the message does not name the unreadable character', 'error names character', { actual: outcome.message, expected: want });
    }
    return pass;
  },
  calibrations: [
    {
      name: 'names half of a surrogate pair',
      law: 'error names character',
      difference: 'names a character other than',
      history: { constructed: 'astral character after a value' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'result' ? { ...o, value: { ...(o.value as object), message: '予期しない「\uD83D」があります。' } } : o)),
    },
    {
      name: 'does not name the character',
      law: 'error names character',
      difference: 'does not name',
      history: { constructed: 'no-break space in an array' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'result' ? { ...o, value: { ...(o.value as object), message: '予期しない文字があります。' } } : o)),
    },
  ],
  owns: ['src/lib/json-format.js#parseJSON'],
});

// ---- 法則 2：書き出しの保存 -------------------------------------------------

type DocPlan = { input: string; history: DocHistory };

const BIG_NUMBERS: Doc = {
  t: 'arr',
  items: [
    { t: 'num', neg: false, int: ['1', '2345678901234567890'], frac: '', exp: null },
    { t: 'num', neg: false, int: ['1', ''], frac: '50', exp: null },
    { t: 'num', neg: false, int: ['1', ''], frac: '', exp: { e: 'E', sign: '', digits: '5' } },
    { t: 'num', neg: true, int: '0', frac: '', exp: null },
  ],
};

oracleProperty({
  id: 'json-format/output-preserves-document',
  law: {
    statement:
      'どの JSON 文書についても、stringifyNode(parseJSON(text).root, { indent, sortKeys }) は、文書の木から次の規則で書いた文字列と一致する：数値と true/false/null は書かれたとおり、文字列とキーは値を JSON.stringify で書いたもの、オブジェクトのエントリは重複を含めて書かれた順（sortKeys のときはキーの UTF-16 コード単位順で安定に、再帰的に）、配列は書かれた順、レイアウトは JSON.stringify(value, null, indent) と同じ。',
    authority:
      'docs/tools.md「src/lib/json-format.js」の節（number literals are kept exactly as written / duplicate keys are all kept / __proto__ is plain data / Key sorting is recursive, stable, and by UTF-16 code unit / Arrays keep their order）と、tests/unit/json-format.test.mjs の「formats with two-space indent like JSON.stringify」。',
    limits:
      'indent は画面で選べる 4 種（なし、2 空白、4 空白、タブ）だけを試す。',
  },
  histories: {
    arbitrary: docHistoryArb,
    runs: 150,
    fixedSeeds: [1],
    states: ['number literals JSON.parse would change', 'sorted duplicate keys', 'UTF-16 order differs from code point order'],
    constructed: [
      { name: 'number literals', enters: ['number literals JSON.parse would change'], build: (g): DocHistory => ({ ...g, doc: { t: 'arr', items: [BIG_NUMBERS, g.doc] } }) },
      {
        name: 'sorted duplicate keys',
        enters: ['sorted duplicate keys'],
        build: (g): DocHistory => ({
          ...g,
          sortKeys: true,
          doc: { t: 'obj', entries: [{ k: 'b', v: { t: 'lit', v: 'true' } }, { k: 'a', v: g.doc }, { k: 'b', v: { t: 'lit', v: 'false' } }, { k: '__proto__', v: { t: 'lit', v: 'null' } }] },
        }),
      },
      {
        name: 'astral and BMP keys',
        enters: ['UTF-16 order differs from code point order'],
        build: (g): DocHistory => ({
          ...g,
          sortKeys: true,
          doc: { t: 'obj', entries: [{ k: '\uFF61', v: g.doc }, { k: '\uD83D\uDE00', v: { t: 'lit', v: 'null' } }] },
        }),
      },
    ],
  },
  resolve: (history): DocPlan => ({ input: writeInput(history), history }),
  model: (plan) => expectOutput(plan.history),
  reached: (plan) => {
    const states: string[] = [];
    const walk = (d: Doc) => {
      if (d.t === 'num') {
        const raw = writeNumber(d);
        if (String(JSON.parse(raw)) !== raw) states.push('number literals JSON.parse would change');
      }
      if (d.t === 'arr') d.items.forEach(walk);
      if (d.t === 'obj') {
        if (plan.history.sortKeys && new Set(d.entries.map((e) => e.k)).size < d.entries.length) states.push('sorted duplicate keys');
        if (plan.history.sortKeys) {
          const keys = d.entries.map((e) => e.k);
          const byUnit = keys.toSorted(compareCodeUnits).join('\u0000');
          const byPoint = keys.toSorted((x, y) => {
            const a = [...x].map((c) => c.codePointAt(0)!);
            const b = [...y].map((c) => c.codePointAt(0)!);
            for (let i = 0; i < Math.min(a.length, b.length); i += 1) if (a[i] !== b[i]) return a[i] - b[i];
            return a.length - b.length;
          }).join('\u0000');
          if (byUnit !== byPoint) states.push('UTF-16 order differs from code point order');
        }
        d.entries.forEach((e) => walk(e.v));
      }
    };
    walk(plan.history.doc);
    return new Set(states);
  },
  driver: (plan, observe) => {
    observe('result', runProduction(plan.input, plan.history.indent, plan.history.sortKeys));
  },
  check: (_plan, observations, expected): Verdict => {
    const outcome = outcomeOf(observations);
    if (!outcome || outcome.kind !== 'ok') return violation('result', 'parseJSON rejected a valid document', 'output preserves the document', { actual: outcome, expected });
    return differs('result', 'output preserves the document', outcome.output, expected) ?? pass;
  },
  calibrations: [
    {
      name: 'JSON.parse and JSON.stringify round trip',
      law: 'output preserves the document',
      history: { constructed: 'number literals' },
      corrupt: (trace, plan) =>
        trace.map((o) =>
          o.checkpoint === 'result'
            ? { ...o, value: { ...(o.value as object), output: JSON.stringify(JSON.parse(plan.input.replace(/^\uFEFF/, '')), null, plan.history.indent) } }
            : o,
        ),
    },
    {
      name: 'sorting by code point',
      law: 'output preserves the document',
      history: { constructed: 'astral and BMP keys' },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== 'result') return o;
          const value = o.value as { output: string };
          // 2 つのキーの順を入れ替える（コードポイント順で並べた場合の結果）。
          const swapped = JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(value.output)).reverse()));
          return { ...o, value: { ...value, output: swapped } };
        }),
    },
  ],
  owns: ['src/lib/json-format.js#parseJSON', 'src/lib/json-format.js#stringifyNode'],
});

// ---- 法則 3：重複キーの報告 -------------------------------------------------

oracleProperty({
  id: 'json-format/reports-duplicate-keys',
  law: {
    statement: 'どの JSON 文書についても、parseJSON(text).duplicateKeys は、どこかのオブジェクトの中で 2 回以上出たキーの集合と一致する（別々のオブジェクトに 1 回ずつ出たキーは含まない）。',
    authority: 'docs/tools.md「src/lib/json-format.js」の節（duplicate keys are all kept, and reported）と、tests/unit/json-format.test.mjs の「keeps duplicate keys and reports them」。',
    limits: '並び順は約束されていないので、集合として比べる。',
  },
  histories: {
    arbitrary: docHistoryArb,
    runs: 150,
    fixedSeeds: [1],
    states: ['duplicate in one object', 'same key in separate objects'],
    constructed: [
      {
        name: 'duplicate key',
        enters: ['duplicate in one object'],
        build: (g): DocHistory => ({ ...g, doc: { t: 'obj', entries: [{ k: '__proto__', v: g.doc }, { k: '__proto__', v: { t: 'lit', v: 'null' } }] } }),
      },
      {
        name: 'same key in sibling objects',
        enters: ['same key in separate objects'],
        build: (g): DocHistory => ({
          ...g,
          doc: { t: 'arr', items: [{ t: 'obj', entries: [{ k: 'a', v: g.doc }] }, { t: 'obj', entries: [{ k: 'a', v: { t: 'lit', v: 'null' } }] }] },
        }),
      },
    ],
  },
  resolve: (history): DocPlan => ({ input: writeInput(history), history }),
  model: (plan) => expectDuplicates(plan.history.doc),
  reached: (plan, _trace, expected) => {
    const states: string[] = [];
    if (expected.length > 0) states.push('duplicate in one object');
    const objectsWithKey = new Map<string, number>();
    const walk = (d: Doc) => {
      if (d.t === 'arr') d.items.forEach(walk);
      if (d.t === 'obj') {
        for (const k of new Set(d.entries.map((e) => e.k))) objectsWithKey.set(k, (objectsWithKey.get(k) ?? 0) + 1);
        d.entries.forEach((e) => walk(e.v));
      }
    };
    walk(plan.history.doc);
    if ([...objectsWithKey].some(([k, n]) => n > 1 && !expected.includes(k))) states.push('same key in separate objects');
    return states;
  },
  driver: (plan, observe) => {
    observe('result', runProduction(plan.input, '', false));
  },
  check: (_plan, observations, expected): Verdict => {
    const outcome = outcomeOf(observations);
    if (!outcome || outcome.kind !== 'ok') return violation('result', 'parseJSON rejected a valid document', 'reports duplicate keys', { actual: outcome, expected });
    return differs('result', 'reports duplicate keys', outcome.duplicateKeys, expected) ?? pass;
  },
  calibrations: [
    {
      name: 'reports keys repeated across objects',
      law: 'reports duplicate keys',
      history: { constructed: 'same key in sibling objects' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'result' ? { ...o, value: { ...(o.value as object), duplicateKeys: ['a'] } } : o)),
    },
  ],
  owns: ['src/lib/json-format.js#parseJSON'],
});

// ---- 法則 4：行と列 ----------------------------------------------------------

type PositionHistory = { parts: string[]; at: number };
type PositionPlan = { text: string; index: number };

// サロゲートの範囲の両端（U+D800、U+DBFF、U+DC00、U+DFFF）と、そのすぐ外側（U+D7FF、U+E000）も入れる。
const PIECES = ['a', '\u00E9', '\n', '\r', '\t', '\uD83D\uDE00', '\uD800\uDC00', '\uDBFF\uDFFF', '\uD83D', '\uDE00', '\uD7FF', '\uE000', '\uDBFF\uE000', '\uD7FF\uDC00', '\r\n'];

oracleProperty({
  id: 'json-format/line-column',
  law: {
    statement:
      'どの文字列 text と位置 index（0 以上 text.length 以下）についても、lineColumn(text, index) の line は text.slice(0, index) の中の \\n の数 + 1、column はその最後の行の先頭から index までのコードポイントの数 + 1（index がサロゲートペアの間なら前半を 1 文字と数える）。',
    authority: 'docs/tools.md「src/lib/json-format.js」の節（the UI shows line/column (in code points)）と、src/lib/json-format.js の lineColumn の JSDoc（どちらも 1 始まり。列はコードポイント単位）。',
    limits: '\\r だけの改行は行として数えない（textarea の値は改行が \\n にそろう）。',
  },
  histories: {
    arbitrary: fc.record({ parts: fc.array(fc.constantFrom(...PIECES), { maxLength: 12 }), at: fc.nat() }),
    runs: 150,
    fixedSeeds: [1],
    states: ['astral character before index', 'index inside a surrogate pair'],
    constructed: [
      { name: 'astral before index', enters: ['astral character before index'], build: (g): PositionHistory => ({ parts: ['\n', '\uD83D\uDE00', 'a', ...g.parts.slice(0, 9)], at: 4 }) },
      { name: 'inside a pair', enters: ['index inside a surrogate pair'], build: (g): PositionHistory => ({ parts: ['\uD83D\uDE00', ...g.parts.slice(0, 11)], at: 1 }) },
    ],
  },
  resolve: (h): PositionPlan => {
    const text = h.parts.join('');
    return { text, index: h.at % (text.length + 1) };
  },
  model: ({ text, index }) => {
    const before = text.slice(0, index);
    const lastLine = before.slice(before.lastIndexOf('\n') + 1);
    return { line: before.split('\n').length, column: Array.from(lastLine).length + 1 };
  },
  reached: ({ text, index }) => {
    const states: string[] = [];
    const lastLine = text.slice(0, index).slice(text.slice(0, index).lastIndexOf('\n') + 1);
    if (/[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(lastLine)) states.push('astral character before index');
    if (index > 0 && /[\uD800-\uDBFF]/.test(text[index - 1]) && /[\uDC00-\uDFFF]/.test(text[index] ?? '')) states.push('index inside a surrogate pair');
    return states;
  },
  driver: ({ text, index }, observe) => {
    try {
      const { line, column } = lineColumn(text, index);
      observe('position', { line, column });
    } catch (error) {
      observe('position', { error: String(error) });
    }
  },
  check: (_plan, observations, expected): Verdict =>
    differs('position', 'line and column', observations.find((o) => o.checkpoint === 'position')?.value, expected) ?? pass,
  calibrations: [
    {
      name: 'column counted in UTF-16 code units',
      law: 'line and column',
      history: { constructed: 'astral before index' },
      driver: ({ text, index }, observe) => {
        const before = text.slice(0, index);
        observe('position', { line: before.split('\n').length, column: index - (before.lastIndexOf('\n') + 1) + 1 });
      },
    },
  ],
  // lineColumn の JSDoc「巨大な 1 行の入力でも、コピーや配列を作らずに数える」：余計な走査を増やす変更を拒む。
  work: { ratio: 1.3 },
  owns: ['src/lib/json-format.js#lineColumn'],
});

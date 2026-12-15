/*
この oracle は URL KOZO の計算（`src/lib/url-codec.js`）が、テキストを形式ごとの規則でパーセントエンコードし、
%XX を正しい UTF-8 としてだけ戻し、戻せない入力は最初の不正箇所の範囲つきのエラーにするという約束を、
`encode(text, format)` と `decode(text, format)` の戻り値と投げたエラーで確かめる。

```ts
encode('a b!', 'component') // → 'a%20b%21'：非予約文字のほかは UTF-8 のバイトごとに大文字の %XX
encode('/日?q=%41%', 'uri') // → '/%E6%97%A5?q=%41%25'：予約文字と既にある %XX はそのまま
encode('a b~', 'form') // → 'a+b%7E'：URLSearchParams と同じ
decode('a+b%2B', 'form') // → 'a b+'
decode('%E3%81x', 'component') // → PercentEncodingError「%E3%81」は UTF-8 として読めません（index 0, end 6）
```

`encodeURIComponent` は `! ' ( ) *` を残し、`encodeURI` は既にある `%41` を `%2541` にし、`decodeURIComponent` は
`%ED%A0%80`（サロゲートの符号）を拒むが位置を言わない。このモジュールはそれらを使いながら結果を手直しし、
エラーは先に自分で見つける。だから `%E0%9F%BF`（3 バイトの冗長な表現）を通してしまう見落としや、
`%E3%28` の範囲を `%E3%28` まで広げる取り違えは、組み込み関数の側からは見えない。

仕組みは 3 つある。残す文字（形式ごとの集合）、バイト列（文字の UTF-8 と、%XX の並びが読める UTF-8 か）、
最初の不正箇所（入力の先頭から見て最初に読めなくなる位置と、その範囲）である。

法則は 7 つ（Decision by hiz8 (GitHub hiz8), 2026-12-09: 次の 1〜7 と、設計 A〜D を採用）。
1. component：対になっていないサロゲートを含まないどのテキストも、RFC 3986 §2.3 の非予約文字
   （A–Z a–z 0–9 - . _ ~）はそのまま、ほかの文字は UTF-8 のバイトごとに大文字の %XX（§2.1）になる。
2. uri：非予約文字と予約文字（§2.2 の : / ? # [ ] @ ! $ & ' ( ) * + , ; =）はそのまま、16 進数 2 桁が続く % は
   書かれたまま、それ以外の % は %25、ほかは %XX になる。
3. form：WHATWG URL Standard の application/x-www-form-urlencoded serializer と同じ（英数字と * - . _ を残し、
   空白は +、ほかは %XX）。
4. decode：どのテキストも、% の後に 16 進数 2 桁があり、%XX の並びが整形式の UTF-8（Unicode 第 3 章 D92、
   最短の形で表したスカラー値）であるときに限って成功し、%XX の並びを表す文字に置き換え、ほかの文字は
   そのまま残したものを返す。form では先に + を空白にする。それ以外は PercentEncodingError を投げる。
5. エラーの範囲：投げるエラーは入力の最初の不正箇所を指す。16 進数 2 桁の続かない % はその 1 文字、
   読めないバイト列は先頭のバイトから、そこまでがまだ整形式の UTF-8 の先頭になっている最後のバイトまで
   （先頭のバイトが既に読めなければその 1 つ。Unicode §3.9 の maximal subpart）。エンコードでは最初の
   対になっていないサロゲート 1 文字。文面はそれぞれ「%」の後に 16 進数 2 桁がありません。／「…」は UTF-8 として
   読めません。／対になっていないサロゲート U+XXXX は UTF-8 にできません。
6. 往復：component と form では、サロゲートが対になったどのテキストも decode(encode(text)) が text に戻る。
7. 形式：component・uri・form 以外の形式は、どの入力でも encode・decode とも RangeError になる。正しい入力では例外を投げない
   ことは、1〜4 が戻り値を求めることで確かめる。

oracle はテキストを部品（ASCII 1 文字、非 ASCII の文字、対になっていないサロゲート、%XX 1 つ、ある文字の
UTF-8 の %XX、その途中まで、境界の先頭バイトと続きのバイト、16 進数の続かない %、% のない 16 進数 2 桁）の
並びとして生成し、
大文字・小文字の 16 進数を混ぜて 1 つの文字列にする。隣り合う部品はつながってよい（%4 と A で %4A になる）。
モデルは本番コードを使わない：UTF-8 はビットの配分で自分で作り、整形式かどうかは「その並びがあるスカラー値の
最短の符号と等しいか、その先頭か」で決める（表 3-7 は使わない）。ドライバーは戻り値か、エラーの name・
message・index・end を記録する。

この oracle が確かめないこと：画面での位置（行・列）の表示と選択（Playwright）。入力の大きさと速さ
（単体テスト）。uri で既にある %XX を戻したときの往復（%XX を書かれたまま残すので往復しない）。

gap check で残る変更はない（2026-12-09、npm run test:oracles）。
*/
import fc from 'fast-check';
import { differs, oracleProperty, pass, violation } from '@tanstack/oracles';
import type { Observation, Verdict } from '@tanstack/oracles';
import { decode, encode } from '../src/lib/url-codec.js';

// ---- 生成する履歴 -----------------------------------------------------------

/** テキストの部品。 */
type Token =
  | { ascii: number }
  | { char: number }
  | { lone: number }
  | { escape: number; lower: boolean }
  | { encoded: number; lower: boolean }
  | { cut: number; keep: number; lower: boolean }
  | { lead: number; cont: number[]; lower: boolean }
  | { bare: number }
  | { stray: string };
type Format = 'component' | 'uri' | 'form';
type TextHistory = { tokens: Token[] };
type DecodeHistory = { tokens: Token[]; format: Format };
type ErrorHistory = { tokens: Token[]; format: Format; direction: 'encode' | 'decode' };

const FORMAT_LIST: Format[] = ['component', 'uri', 'form'];
const scalarArb = fc.oneof(fc.integer({ min: 0, max: 0xd7ff }), fc.integer({ min: 0xe000, max: 0x10ffff }));
const nonAsciiArb = fc.oneof(fc.integer({ min: 0x80, max: 0x7ff }), fc.integer({ min: 0x800, max: 0xd7ff }), fc.integer({ min: 0xe000, max: 0xffff }), fc.integer({ min: 0x10000, max: 0x10ffff }));
// 2 バイト目の範囲が変わる先頭バイトと、その外側。
const LEADS = [0x80, 0xbf, 0xc0, 0xc1, 0xc2, 0xdf, 0xe0, 0xe1, 0xec, 0xed, 0xee, 0xef, 0xf0, 0xf1, 0xf3, 0xf4, 0xf5, 0xff];

const textTokenArbs: { arbitrary: fc.Arbitrary<Token>; weight: number }[] = [
  { arbitrary: fc.record({ ascii: fc.integer({ min: 0, max: 0x7f }) }), weight: 6 },
  { arbitrary: fc.record({ char: nonAsciiArb }), weight: 3 },
  { arbitrary: fc.record({ ascii: fc.constantFrom(0x25, 0x2b, 0x20) }), weight: 2 }, // % + 空白
];
const escapeTokenArbs: { arbitrary: fc.Arbitrary<Token>; weight: number }[] = [
  { arbitrary: fc.record({ escape: fc.integer({ min: 0, max: 0xff }), lower: fc.boolean() }), weight: 2 },
  { arbitrary: fc.record({ encoded: scalarArb, lower: fc.boolean() }), weight: 4 },
  { arbitrary: fc.record({ cut: nonAsciiArb, keep: fc.integer({ min: 1, max: 3 }), lower: fc.boolean() }), weight: 1 },
  { arbitrary: fc.record({ lead: fc.constantFrom(...LEADS), cont: fc.array(fc.integer({ min: 0x80, max: 0xbf }), { maxLength: 3 }), lower: fc.boolean() }), weight: 2 },
  { arbitrary: fc.record({ stray: fc.constantFrom('%', '%4', '%G', '%z9', '%%') }), weight: 1 },
  // % のない 16 進数 2 桁（%C3A9 のように、続きのバイトに見えて % がない）。
  { arbitrary: fc.record({ bare: fc.integer({ min: 0, max: 0xff }) }), weight: 1 },
];
const loneTokenArb: { arbitrary: fc.Arbitrary<Token>; weight: number } = { arbitrary: fc.record({ lone: fc.integer({ min: 0xd800, max: 0xdfff }) }), weight: 1 };

const MAX_TOKENS = 10;
const tokensOf = (arbs: { arbitrary: fc.Arbitrary<Token>; weight: number }[]) => fc.array(fc.oneof(...arbs), { maxLength: MAX_TOKENS });
/** サロゲートが対になったテキスト（エンコードできる入力）。 */
const pairedTokensArb = tokensOf([...textTokenArbs, ...escapeTokenArbs]);
/** 対になっていないサロゲートも含むテキスト。 */
const anyTokensArb = tokensOf([...textTokenArbs, ...escapeTokenArbs, loneTokenArb]);
const formatArb = fc.constantFrom(...FORMAT_LIST);

// ---- モデル（本番コードを使わない） ---------------------------------------

/** UTF-8（Unicode 表 3-6 のビットの配分）。 */
function utf8(cp: number): number[] {
  if (cp < 0x80) return [cp];
  if (cp < 0x800) return [0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)];
  if (cp < 0x10000) return [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
  return [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
}

const isScalar = (cp: number) => cp >= 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff);

/** あるスカラー値の符号の、真の先頭部分（1〜3 バイト）の集合。 */
const PREFIXES = (() => {
  const set = new Set<string>();
  // 最後のバイトは下位 6 ビットだけを持つので、64 個ずつのそろった区間では真の先頭部分が同じ。
  // サロゲートの範囲（D800–DFFF）も 64 の倍数でそろっている。
  for (let cp = 0x80; cp <= 0x10ffff; cp += 64) {
    if (!isScalar(cp)) continue;
    const bytes = utf8(cp);
    for (let k = 1; k < bytes.length; k += 1) set.add(bytes.slice(0, k).join(','));
  }
  return set;
})();

/** bytes があるスカラー値の最短の符号と等しければ、その値。そうでなければ null（D92）。 */
function scalarOf(bytes: number[]): number | null {
  const n = bytes.length;
  let cp = n === 1 ? bytes[0] : bytes[0] & (0x7f >> n);
  for (let k = 1; k < n; k += 1) cp = cp * 64 + (bytes[k] & 0x3f);
  return isScalar(cp) && utf8(cp).join(',') === bytes.join(',') ? cp : null;
}

const hex2 = (byte: number, lower = false) => {
  const h = byte.toString(16).padStart(2, '0');
  return `%${lower ? h : h.toUpperCase()}`;
};
const escapes = (bytes: number[], lower: boolean) => bytes.map((b) => hex2(b, lower)).join('');

/** 部品をつないだテキスト。 */
function textOf(tokens: Token[]): string {
  return tokens
    .map((t) => {
      if ('ascii' in t) return String.fromCharCode(t.ascii);
      if ('char' in t) return String.fromCodePoint(t.char);
      if ('lone' in t) return String.fromCharCode(t.lone);
      if ('escape' in t) return hex2(t.escape, t.lower);
      if ('encoded' in t) return escapes(utf8(t.encoded), t.lower);
      if ('cut' in t) {
        const bytes = utf8(t.cut);
        return escapes(bytes.slice(0, Math.min(t.keep, bytes.length - 1)), t.lower);
      }
      if ('lead' in t) return escapes([t.lead, ...t.cont], t.lower);
      if ('bare' in t) return hex2(t.bare).slice(1);
      return t.stray;
    })
    .join('');
}

type Failure = { name: string; message: string; index: number; end: number };
type Outcome = { ok: string } | { error: Failure };

const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
/** 形式ごとにそのまま残す ASCII 文字（RFC 3986 §2.2, §2.3、WHATWG URL Standard）。 */
const KEEP: Record<Format, string> = {
  component: `${ALNUM}-._~`,
  uri: `${ALNUM}-._~:/?#[]@!$&'()*+,;=`,
  form: `${ALNUM}*-._`,
};
const isHex2 = (s: string) => /^[0-9A-Fa-f]{2}$/.test(s);

const failure = (message: string, index: number, end: number): { error: Failure } => ({ error: { name: 'PercentEncodingError', message, index, end } });

function modelEncode(text: string, format: Format): Outcome {
  let out = '';
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i) as number;
    if (!isScalar(cp)) return failure(`対になっていないサロゲート U+${cp.toString(16).toUpperCase()} は UTF-8 にできません。`, i, i + 1);
    const char = String.fromCodePoint(cp);
    if (KEEP[format].includes(char) || (format === 'uri' && char === '%' && isHex2(text.slice(i + 1, i + 3)))) out += char;
    else if (format === 'form' && char === ' ') out += '+';
    else out += escapes(utf8(cp), false);
    i += char.length;
  }
  return { ok: out };
}

function modelDecode(text: string, format: Format): Outcome {
  const source = format === 'form' ? text.replaceAll('+', ' ') : text;
  let out = '';
  for (let i = 0; i < source.length; ) {
    if (source[i] !== '%') {
      out += source[i];
      i += 1;
      continue;
    }
    // 続けて並ぶ %XX をまとめて読む。
    const run: { at: number; byte: number }[] = [];
    let p = i;
    while (source[p] === '%' && isHex2(source.slice(p + 1, p + 3))) {
      run.push({ at: p, byte: Number.parseInt(source.slice(p + 1, p + 3), 16) });
      p += 3;
    }
    if (!run.length) return failure('「%」の後に 16 進数 2 桁がありません。', i, i + 1);
    for (let j = 0; j < run.length; ) {
      const bytesFrom = (n: number) => run.slice(j, j + n).map((r) => r.byte);
      let length = 0;
      for (let n = 1; n <= 4 && j + n <= run.length; n += 1) {
        if (scalarOf(bytesFrom(n)) !== null) {
          length = n;
          break;
        }
        if (!PREFIXES.has(bytesFrom(n).join(','))) break;
      }
      if (!length) {
        let fit = 0;
        while (fit < 3 && j + fit < run.length && PREFIXES.has(bytesFrom(fit + 1).join(','))) fit += 1;
        const start = run[j].at;
        const end = start + 3 * Math.max(fit, 1);
        return failure(`「${source.slice(start, end)}」は UTF-8 として読めません。`, start, end);
      }
      out += String.fromCodePoint(scalarOf(bytesFrom(length)) as number);
      j += length;
    }
    i = p;
  }
  return { ok: out };
}

// ---- ドライバー -------------------------------------------------------------

/** 戻り値か、投げたエラーの name・message・index・end。 */
function run(convert: () => string): Outcome | { thrown: string } {
  try {
    return { ok: convert() };
  } catch (error) {
    const e = error as { name?: unknown; message?: unknown; index?: unknown; end?: unknown };
    if (e?.name === 'PercentEncodingError' && error instanceof SyntaxError) {
      return { error: { name: String(e.name), message: String(e.message), index: Number(e.index), end: Number(e.end) } };
    }
    return { thrown: `${String(e?.name)}: ${String(e?.message)}` };
  }
}

const outcomeOf = (observations: ReadonlyArray<Observation>, checkpoint = 'outcome') =>
  observations.find((o) => o.checkpoint === checkpoint)?.value as Outcome | { thrown: string } | undefined;

const corruptOutcome = (change: (value: Outcome) => Outcome) => (trace: ReadonlyArray<Observation>) =>
  trace.map((o) => (o.checkpoint === 'outcome' ? { ...o, value: change(o.value as Outcome) } : o));

// ---- 法則 1〜3：エンコード --------------------------------------------------

type TextPlan = { text: string };

const ENCODE_LIMITS = 'テキストは部品 10 個まで。対になっていないサロゲートを含むテキストは法則「error range」で確かめる。';

const encodeHistories = (states: string[], constructed: { name: string; enters: string[]; build: (g: TextHistory) => TextHistory }[]) => ({
  arbitrary: fc.record({ tokens: pairedTokensArb }),
  runs: 150,
  fixedSeeds: [1],
  states,
  constructed,
});

const encodeCheck = (law: string) => (_plan: TextPlan, observations: ReadonlyArray<Observation>, expected: Outcome): Verdict =>
  differs('outcome', law, outcomeOf(observations), expected) ?? pass;

/** ASCII の文字のうち、モデルが残すものをテキストが含むか。 */
const containsAny = (text: string, chars: string) => [...text].some((c) => chars.includes(c));

oracleProperty({
  id: 'url-codec/encode-component',
  law: {
    statement:
      '対になっていないサロゲートを含まないどのテキストも、encode(text, "component") は RFC 3986 の非予約文字（A–Z a–z 0–9 - . _ ~）をそのまま残し、ほかの文字を UTF-8 のバイトごとに大文字の %XX にしたものになる。',
    authority: 'RFC 3986 §2.1（uppercase hexadecimal digits）、§2.3（unreserved）。Decision by hiz8 (GitHub hiz8), 2026-12-09: 法則 1 と設計 D（! \' ( ) * も変換する）。',
    limits: ENCODE_LIMITS,
  },
  histories: encodeHistories(['sub-delims encoded', 'astral character'], [
    { name: "encodeURIComponent's extras", enters: ['sub-delims encoded'], build: (g) => ({ tokens: [...g.tokens.slice(0, 5), ...[0x21, 0x27, 0x28, 0x29, 0x2a].map((ascii) => ({ ascii }))] }) },
    { name: 'emoji', enters: ['astral character'], build: (g) => ({ tokens: [{ char: 0x1f600 }, ...g.tokens.slice(0, 9)] }) },
  ]),
  resolve: (h): TextPlan => ({ text: textOf(h.tokens) }),
  model: ({ text }) => modelEncode(text, 'component'),
  reached: ({ text }) => [
    ...(containsAny(text, "!'()*") ? ['sub-delims encoded'] : []),
    ...([...text].some((c) => (c.codePointAt(0) as number) > 0xffff) ? ['astral character'] : []),
  ],
  driver: ({ text }, observe) => {
    observe('outcome', run(() => encode(text, 'component')));
  },
  check: encodeCheck('component encoding'),
  calibrations: [
    {
      name: 'encodeURIComponent as is',
      law: 'component encoding',
      history: { constructed: "encodeURIComponent's extras" },
      driver: ({ text }, observe) => observe('outcome', { ok: encodeURIComponent(text) }),
    },
    {
      name: 'lowercase hex',
      law: 'component encoding',
      history: { constructed: 'emoji' },
      corrupt: corruptOutcome((v) => ('ok' in v ? { ok: v.ok.toLowerCase() } : v)),
    },
  ],
  owns: ['src/lib/url-codec.js#encode'],
});

oracleProperty({
  id: 'url-codec/encode-uri',
  law: {
    statement:
      '対になっていないサロゲートを含まないどのテキストも、encode(text, "uri") は非予約文字と予約文字（: / ? # [ ] @ ! $ & \' ( ) * + , ; =）と、16 進数 2 桁が続く % を書かれたまま残し、それ以外の % を %25 に、ほかの文字を UTF-8 のバイトごとに大文字の %XX にしたものになる。',
    authority: 'RFC 3986 §2.1、§2.2（reserved）、§2.3、§2.4（既にエンコードされた % を二重にエンコードしない）。Decision by hiz8 (GitHub hiz8), 2026-12-09: 法則 2 と設計 C。',
    limits: ENCODE_LIMITS,
  },
  histories: encodeHistories(['existing escape kept', 'lone percent encoded', 'brackets kept'], [
    { name: 'existing escapes', enters: ['existing escape kept'], build: (g) => ({ tokens: [...g.tokens.slice(0, 8), { escape: 0x41, lower: false }, { encoded: 0xe9, lower: true }] }) },
    { name: 'percent without hex', enters: ['lone percent encoded'], build: (g) => ({ tokens: [{ stray: '%z9' }, ...g.tokens.slice(0, 8), { stray: '%' }] }) },
    { name: 'IPv6 host', enters: ['brackets kept'], build: (g) => ({ tokens: [...g.tokens.slice(0, 5), ...[...'[::1]'].map((c) => ({ ascii: c.charCodeAt(0) }))] }) },
  ]),
  resolve: (h): TextPlan => ({ text: textOf(h.tokens) }),
  model: ({ text }) => modelEncode(text, 'uri'),
  reached: ({ text }) => [
    ...(/%[0-9A-Fa-f]{2}/.test(text) ? ['existing escape kept'] : []),
    ...(/%(?![0-9A-Fa-f]{2})/.test(text) ? ['lone percent encoded'] : []),
    ...(containsAny(text, '[]') ? ['brackets kept'] : []),
  ],
  driver: ({ text }, observe) => {
    observe('outcome', run(() => encode(text, 'uri')));
  },
  check: encodeCheck('uri encoding'),
  calibrations: [
    {
      name: 'encodeURI as is',
      law: 'uri encoding',
      history: { constructed: 'existing escapes' },
      driver: ({ text }, observe) => observe('outcome', { ok: encodeURI(text) }),
    },
    {
      name: 'every percent kept',
      law: 'uri encoding',
      history: { constructed: 'percent without hex' },
      corrupt: corruptOutcome((v) => ('ok' in v ? { ok: v.ok.replaceAll('%25', '%') } : v)),
    },
  ],
  owns: ['src/lib/url-codec.js#encode'],
});

oracleProperty({
  id: 'url-codec/encode-form',
  law: {
    statement:
      '対になっていないサロゲートを含まないどのテキストも、encode(text, "form") は英数字と * - . _ をそのまま残し、空白を + に、ほかの文字を UTF-8 のバイトごとに大文字の %XX にしたものになる。',
    authority:
      'WHATWG URL Standard「application/x-www-form-urlencoded serializer」（the application/x-www-form-urlencoded percent-encode set contains all code points, except the ASCII alphanumeric, U+002A (*), U+002D (-), U+002E (.), and U+005F (_)、spaceAsPlus）。Decision by hiz8 (GitHub hiz8), 2026-12-09: 法則 3。',
    limits: `${ENCODE_LIMITS} 改行を CRLF にそろえる処理（フォーム送信の entry list の構築）は含まない。`,
  },
  histories: encodeHistories(['space to plus', 'tilde encoded'], [
    { name: 'spaces and plus', enters: ['space to plus'], build: (g) => ({ tokens: [{ ascii: 0x20 }, ...g.tokens.slice(0, 7), { ascii: 0x2b }, { ascii: 0x20 }] }) },
    { name: 'tilde and star', enters: ['tilde encoded'], build: (g) => ({ tokens: [...g.tokens.slice(0, 7), { ascii: 0x7e }, { ascii: 0x2a }, { ascii: 0x21 }] }) },
  ]),
  resolve: (h): TextPlan => ({ text: textOf(h.tokens) }),
  model: ({ text }) => modelEncode(text, 'form'),
  reached: ({ text }) => [...(text.includes(' ') ? ['space to plus'] : []), ...(text.includes('~') ? ['tilde encoded'] : [])],
  driver: ({ text }, observe) => {
    observe('outcome', run(() => encode(text, 'form')));
  },
  check: encodeCheck('form encoding'),
  calibrations: [
    {
      name: 'space as %20',
      law: 'form encoding',
      history: { constructed: 'spaces and plus' },
      driver: ({ text }, observe) => observe('outcome', { ok: encodeURIComponent(text) }),
    },
    {
      name: 'tilde kept',
      law: 'form encoding',
      history: { constructed: 'tilde and star' },
      corrupt: corruptOutcome((v) => ('ok' in v ? { ok: v.ok.replaceAll('%7E', '~') } : v)),
    },
  ],
  owns: ['src/lib/url-codec.js#encode'],
});

// ---- 法則 4：デコード -------------------------------------------------------

type DecodePlan = { text: string; format: Format };

oracleProperty({
  id: 'url-codec/decode',
  law: {
    statement:
      'どのテキストと形式についても、decode(text, format) は（form では先に + を空白にしてから）% の後にいつも 16 進数 2 桁があり、%XX の並びが整形式の UTF-8 であるときに限って成功し、%XX の並びをそれが表す文字に置き換え、ほかの文字（対になっていないサロゲートも）をそのまま残したものを返す。そうでなければ PercentEncodingError を投げる。',
    authority:
      'Unicode 第 3 章 D92（整形式の UTF-8 は、スカラー値の最短の符号の並び）、WHATWG URL Standard の application/x-www-form-urlencoded parser（+ を空白に）。Decision by hiz8 (GitHub hiz8), 2026-12-09: 法則 4 と設計 B（不正な % はエラー）。',
    limits: 'テキストは部品 10 個まで。エラーの範囲と文面は法則「error range」で確かめる。',
  },
  histories: {
    arbitrary: fc.record({ tokens: anyTokensArb, format: formatArb }),
    runs: 200,
    fixedSeeds: [1],
    states: ['decoded escapes', 'plus in form data', 'plus kept', 'rejected', 'lone surrogate kept'],
    constructed: [
      { name: 'Japanese', enters: ['decoded escapes'], build: (g): DecodeHistory => ({ ...g, tokens: [{ encoded: 0x65e5, lower: true }, { encoded: 0x1f600, lower: false }] }) },
      { name: 'form plus', enters: ['plus in form data'], build: (): DecodeHistory => ({ format: 'form', tokens: [{ ascii: 0x2b }, { escape: 0x2b, lower: false }, { encoded: 0x65e5, lower: false }] }) },
      { name: 'component plus', enters: ['plus kept'], build: (g): DecodeHistory => ({ format: 'component', tokens: [{ ascii: 0x2b }, { encoded: 0x2b, lower: false }] }) },
      { name: 'encoded surrogate', enters: ['rejected'], build: (g): DecodeHistory => ({ ...g, tokens: [{ lead: 0xed, cont: [0xa0, 0x80], lower: false }] }) },
      { name: 'overlong four bytes', enters: ['rejected'], build: (g): DecodeHistory => ({ ...g, tokens: [{ lead: 0xf0, cont: [0x8f, 0xbf, 0xbf], lower: false }] }) },
      { name: 'continuation without percent', enters: ['rejected'], build: (g): DecodeHistory => ({ ...g, tokens: [{ lead: 0xc2, cont: [], lower: false }, { bare: 0xa9 }] }) },
      { name: 'overlong three bytes', enters: ['rejected'], build: (g): DecodeHistory => ({ ...g, tokens: [{ lead: 0xe0, cont: [0x9f, 0xbf], lower: true }] }) },
      { name: 'literal lone surrogate', enters: ['lone surrogate kept'], build: (g): DecodeHistory => ({ ...g, tokens: [{ lone: 0xd800 }, { encoded: 0xe9, lower: false }] }) },
    ],
  },
  resolve: (h): DecodePlan => ({ text: textOf(h.tokens), format: h.format }),
  model: ({ text, format }) => modelDecode(text, format),
  reached: ({ text, format }, _trace, expected) => {
    const states: string[] = [];
    if ('ok' in expected) {
      if (/%[0-9A-Fa-f]{2}/.test(text)) states.push('decoded escapes');
      if (text.includes('+')) states.push(format === 'form' ? 'plus in form data' : 'plus kept');
      if (/[\uD800-\uDFFF]/.test(expected.ok) && !/[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(expected.ok)) states.push('lone surrogate kept');
    } else {
      states.push('rejected');
    }
    return states;
  },
  driver: ({ text, format }, observe) => {
    observe('outcome', run(() => decode(text, format)));
  },
  check: (_plan, observations, expected): Verdict => {
    const actual = outcomeOf(observations);
    if ('ok' in expected) return differs('outcome', 'decoding', actual, expected) ?? pass;
    if (!actual || !('error' in actual)) return violation('outcome', 'an undecodable text did not throw PercentEncodingError', 'decoding', { actual, expected });
    return pass;
  },
  calibrations: [
    {
      name: 'decodeURIComponent without the + rule',
      law: 'decoding',
      history: { constructed: 'form plus' },
      driver: ({ text }, observe) => observe('outcome', run(() => decodeURIComponent(text))),
    },
    {
      name: 'overlong accepted',
      law: 'decoding',
      history: { constructed: 'overlong three bytes' },
      corrupt: corruptOutcome(() => ({ ok: '߿' })),
    },
  ],
  owns: ['src/lib/url-codec.js#decode'],
});

// ---- 法則 5：エラーの範囲 ---------------------------------------------------

type ErrorPlan = { text: string; format: Format; direction: 'encode' | 'decode' };

const errorStates = ['stray percent', 'invalid lead byte', 'truncated sequence', 'bad continuation', 'lone surrogate', 'error after valid escapes'];

oracleProperty({
  id: 'url-codec/error-range',
  law: {
    statement:
      'どのテキストと形式についても、encode・decode が投げる PercentEncodingError は最初の不正箇所の範囲（index〜end）と決まった文面を持つ。16 進数 2 桁の続かない % はその 1 文字（「%」の後に 16 進数 2 桁がありません。）、読めないバイト列は先頭のバイトから、整形式の UTF-8 の先頭としてまだ続いている最後のバイトまで（先頭のバイトが既に読めなければその 1 つ。「…」は UTF-8 として読めません。）、エンコードでは最初の対になっていないサロゲート 1 文字（対になっていないサロゲート U+XXXX は UTF-8 にできません。）。',
    authority:
      'Unicode §3.9「U+FFFD Substitution of Maximal Subparts」（maximal subpart）。Decision by hiz8 (GitHub hiz8), 2026-12-09: 法則 5（最初の不正箇所、その範囲、文面）と設計 A（対になっていないサロゲートはエラー）。',
    limits: 'テキストは部品 10 個まで。エラーにならない入力の戻り値は法則 1〜4 で確かめる。',
  },
  histories: {
    arbitrary: fc.record({ tokens: anyTokensArb, format: formatArb, direction: fc.constantFrom('encode' as const, 'decode' as const) }),
    runs: 200,
    fixedSeeds: [1],
    states: errorStates,
    constructed: [
      { name: 'stray percent', enters: ['stray percent'], build: (g): ErrorHistory => ({ ...g, direction: 'decode', tokens: [{ ascii: 0x61 }, { stray: '%4' }, { ascii: 0x67 }] }) },
      { name: 'continuation first', enters: ['invalid lead byte'], build: (g): ErrorHistory => ({ ...g, direction: 'decode', tokens: [{ lead: 0x80, cont: [0x80], lower: false }] }) },
      { name: 'cut emoji', enters: ['truncated sequence'], build: (g): ErrorHistory => ({ ...g, direction: 'decode', tokens: [{ cut: 0x1f600, keep: 3, lower: true }, { ascii: 0x78 }] }) },
      { name: 'surrogate code', enters: ['bad continuation'], build: (g): ErrorHistory => ({ ...g, direction: 'decode', tokens: [{ lead: 0xed, cont: [0xa0, 0x80], lower: false }] }) },
      { name: 'lead then bare hex', enters: ['truncated sequence'], build: (g): ErrorHistory => ({ ...g, direction: 'decode', tokens: [{ cut: 0x3042, keep: 2, lower: false }, { bare: 0x82 }] }) },
      { name: 'beyond U+10FFFF', enters: ['bad continuation'], build: (g): ErrorHistory => ({ ...g, direction: 'decode', tokens: [{ lead: 0xf4, cont: [0x90, 0x80, 0x80], lower: false }] }) },
      { name: 'unpaired high surrogate', enters: ['lone surrogate'], build: (g): ErrorHistory => ({ ...g, direction: 'encode', tokens: [{ char: 0x1f600 }, { lone: 0xd83d }, { ascii: 0x61 }] }) },
      {
        name: 'two errors',
        enters: ['error after valid escapes', 'truncated sequence'],
        build: (g): ErrorHistory => ({ ...g, direction: 'decode', tokens: [{ encoded: 0x3042, lower: false }, { cut: 0x3042, keep: 2, lower: false }, { stray: '%' }] }),
      },
    ],
  },
  resolve: (h): ErrorPlan => ({ text: textOf(h.tokens), format: h.format, direction: h.direction }),
  model: ({ text, format, direction }) => (direction === 'encode' ? modelEncode(text, format) : modelDecode(text, format)),
  reached: ({ text, format, direction }, _trace, expected) => {
    if (!('error' in expected)) return [];
    const { message, index, end } = expected.error;
    if (direction === 'encode') return ['lone surrogate'];
    const source = format === 'form' ? text.replaceAll('+', ' ') : text;
    const states: string[] = [];
    if (message.startsWith('「%」')) states.push('stray percent');
    else if (end === index + 3 && !PREFIXES.has(String(Number.parseInt(source.slice(index + 1, index + 3), 16)))) states.push('invalid lead byte');
    else if (source[end] === '%' && isHex2(source.slice(end + 1, end + 3))) states.push('bad continuation');
    else states.push('truncated sequence');
    if (/%[0-9A-Fa-f]{2}/.test(source.slice(0, index))) states.push('error after valid escapes');
    return states;
  },
  driver: ({ text, format, direction }, observe) => {
    observe('outcome', run(() => (direction === 'encode' ? encode(text, format) : decode(text, format))));
  },
  check: (_plan, observations, expected): Verdict => {
    const actual = outcomeOf(observations);
    if (!('error' in expected)) {
      if (actual && 'ok' in actual) return pass;
      return violation('outcome', 'a convertible text threw', 'error range', { actual, expected: 'no error' });
    }
    return differs('outcome', 'error range', actual, expected) ?? pass;
  },
  calibrations: [
    {
      name: 'range through the bad byte',
      law: 'error range',
      history: { constructed: 'surrogate code' },
      corrupt: corruptOutcome((v) => ('error' in v ? { error: { ...v.error, end: v.error.end + 3 } } : v)),
    },
    {
      name: 'last error instead of the first',
      law: 'error range',
      history: { constructed: 'two errors' },
      corrupt: corruptOutcome((v) => ('error' in v ? failure('「%」の後に 16 進数 2 桁がありません。', v.error.end, v.error.end + 1) : v)),
    },
    {
      name: 'lone surrogate replaced with U+FFFD',
      law: 'error range',
      history: { constructed: 'unpaired high surrogate' },
      driver: ({ text, format }, observe) => observe('outcome', run(() => encode(text.replace(/[\uD800-\uDFFF](?![\uDC00-\uDFFF])/g, '�'), format))),
    },
  ],
  owns: ['src/lib/url-codec.js#encode', 'src/lib/url-codec.js#decode'],
});

// ---- 法則 6：往復 -----------------------------------------------------------

type RoundTripPlan = { text: string; format: 'component' | 'form' };

oracleProperty({
  id: 'url-codec/round-trip',
  law: {
    statement: 'サロゲートが対になったどのテキストも、component と form では decode(encode(text, format), format) が text に戻る。',
    authority: 'Decision by hiz8 (GitHub hiz8), 2026-12-09: 法則 6（エンコードとデコードは往復する。uri は既にある %XX を残すので含めない）。',
    limits: 'テキストは部品 10 個まで。uri は対象外。',
  },
  histories: {
    arbitrary: fc.record({ tokens: pairedTokensArb, format: fc.constantFrom('component' as const, 'form' as const) }),
    runs: 150,
    fixedSeeds: [1],
    states: ['percent and plus in text'],
    constructed: [
      { name: 'escape-like text', enters: ['percent and plus in text'], build: (g) => ({ ...g, tokens: [{ escape: 0x41, lower: false }, { ascii: 0x2b }, { ascii: 0x20 }, ...g.tokens.slice(0, 7)] }) },
    ],
  },
  resolve: (h): RoundTripPlan => ({ text: textOf(h.tokens), format: h.format }),
  model: ({ text }) => ({ ok: text }),
  reached: ({ text }) => (text.includes('%') && text.includes('+') ? ['percent and plus in text'] : []),
  driver: ({ text, format }, observe) => {
    observe('outcome', run(() => decode(encode(text, format), format)));
  },
  check: (_plan, observations, expected): Verdict => differs('outcome', 'round trip', outcomeOf(observations), expected) ?? pass,
  calibrations: [
    {
      name: 'plus decoded as space outside form data',
      law: 'round trip',
      history: { constructed: 'escape-like text' },
      driver: ({ text, format }, observe) => observe('outcome', run(() => decode(encode(text, format).replaceAll('%2B', '+'), 'form'))),
    },
  ],
  owns: ['src/lib/url-codec.js#encode', 'src/lib/url-codec.js#decode'],
});

// ---- 法則 7：形式 -----------------------------------------------------------

type FormatPlan = { text: string; format: string };

// component・uri・form 以外の形式：プロトタイプの名前、空文字列、大文字違い、空白つき、任意の文字列に ? を足したもの。
const unknownFormatArb = fc.oneof(
  fc.constantFrom('toString', '__proto__', 'constructor', 'hasOwnProperty', '', 'Component', 'URI', 'form '),
  fc.string({ maxLength: 8 }).map(
    (s) => `${s}?`,
    (v) => {
      if (typeof v !== 'string' || !v.endsWith('?')) throw new Error('not a generated format');
      return v.slice(0, -1);
    },
  ),
);

oracleProperty({
  id: 'url-codec/unknown-format',
  law: {
    statement: 'component・uri・form 以外のどの形式の文字列とどのテキストについても、encode と decode はどちらも RangeError を投げる。',
    authority: 'Decision by hiz8 (GitHub hiz8), 2026-12-09: 法則 7（未知の形式は RangeError）。',
    limits: '形式は文字列だけ（画面は select の値を渡す）。',
  },
  histories: {
    arbitrary: fc.record({ tokens: anyTokensArb, format: unknownFormatArb }),
    runs: 100,
    fixedSeeds: [1],
    states: ['prototype name', 'invalid text too'],
    constructed: [
      { name: 'toString', enters: ['prototype name'], build: (g) => ({ ...g, format: 'toString' }) },
      { name: 'stray percent with constructor', enters: ['prototype name', 'invalid text too'], build: (g) => ({ tokens: [{ stray: '%' }, { lone: 0xdc00 }], format: 'constructor' }) },
    ],
  },
  resolve: (h): FormatPlan => ({ text: textOf(h.tokens), format: h.format }),
  model: () => ({ thrown: 'RangeError' }),
  reached: ({ text, format }) => [
    ...(format in Object.prototype ? ['prototype name'] : []),
    ...('error' in modelDecode(text, 'component') && 'error' in modelEncode(text, 'component') ? ['invalid text too'] : []),
  ],
  driver: ({ text, format }, observe) => {
    for (const [name, convert] of [['encode', encode], ['decode', decode]] as const) {
      const outcome = run(() => convert(text, format as Format));
      observe(name, 'thrown' in outcome ? { thrown: outcome.thrown.split(':')[0] } : outcome);
    }
  },
  check: (_plan, observations, expected): Verdict =>
    differs('encode', 'unknown format', outcomeOf(observations, 'encode'), expected) ?? differs('decode', 'unknown format', outcomeOf(observations, 'decode'), expected) ?? pass,
  calibrations: [
    {
      name: 'unknown format treated as component',
      law: 'unknown format',
      history: { constructed: 'toString' },
      driver: ({ text }, observe) => {
        observe('encode', run(() => encode(text.replace(/[\uD800-\uDFFF]/g, ''), 'component')));
        observe('decode', { thrown: 'RangeError' });
      },
    },
  ],
  owns: ['src/lib/url-codec.js#encode', 'src/lib/url-codec.js#decode'],
});

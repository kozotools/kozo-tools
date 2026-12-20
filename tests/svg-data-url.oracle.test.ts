/*
この oracle は SVG の変換（`src/lib/svg-data-url.js`）が、入力した SVG のテキストを、前後の空白だけを除いて
そのまま読み戻せる Data URL にし、HTML の属性値や CSS の url("…") にそのまま書ける形で出すという約束を、
画面と同じ呼び方（svgToDataURL(text, encoding)、cssURL(dataURL)）の戻り値と、その Data URL を Fetch の
data: URL の読み方で読んだ結果で確かめる。

```ts
svgToDataURL('\n<svg>#1 100%</svg>\n', 'url') // → 'data:image/svg+xml,%3Csvg%3E%231 100%25%3C/svg%3E'
svgToDataURL(text, 'url' | 'base64') // → 読むと image/svg+xml、本文は前後の空白を除いた text の UTF-8
svgToDataURL(' \t\r\n', 'url') // → null：空白しかない
svgToDataURL('<svg/>', 'base64') // → 'data:image/svg+xml;base64,PHN2Zy8+'
cssURL(dataURL) // → 'url("' + dataURL + '")'
```

URL の中では # から後がフラグメントになり、改行とタブは URL を読むときに消え、% は次の 2 文字と組で 1 バイトに
読まれる。encodeURI で済ませると # が残って本文が # の手前で切れ、改行をそのまま残すと複数行の <style> の
// コメントが次の行まで続いてしまう。逆に符号化しすぎると、スペースや / が 3 文字ずつに増えて長くなる。
このツールは、そのまま残してよい文字（SAFE：英数字、スペース、-._~!$'()*+,;=:@/?）だけを残す。

仕組みは 3 つある。前後の XML の空白（スペース、タブ、CR、LF）を除くこと（XML 宣言の前に空白があると SVG と
して読めない）、本文を UTF-8 にすること（孤立したサロゲートは U+FFFD）、SAFE 以外の文字を UTF-8 の各バイトの
%XX（大文字の 16 進）にするか、本文全体を Base64 にすることである。

法則は 4 つ。
- 読み戻し：どの文字列と符号化（url / base64）についても、前後の空白を除いて何か残るなら、svgToDataURL の
  Data URL を Fetch の data: URL の読み方で読むと、MIME タイプは image/svg+xml、本文は前後の空白を除いた文字列の
  UTF-8 のバイト列（孤立したサロゲートは U+FFFD）。何も残らなければ null。
- URL エンコードの形：どの文字列についても、url の結果は 'data:image/svg+xml,' のあとに、前後の空白を除いた
  文字列の各文字を、SAFE ならそのまま、そうでなければその UTF-8 の各バイトを %XX（大文字）にして並べたもの。
  # % " & \ < > や改行・制御文字・ASCII 以外が生のまま残ることはなく、SAFE の文字が符号化されることもない。
- Base64 の形：どの文字列についても、base64 の結果は 'data:image/svg+xml;base64,' のあとに、本文の UTF-8 の
  バイト列を RFC 4648 の標準の文字（+ /）とパディング（=）で Base64 にしたもの。
- CSS の形：どの文字列と符号化についても、cssURL は svgToDataURL の Data URL を url("…") で囲んだもの。
  Data URL に " \ 改行は含まれないので、CSS の文字列としてそのまま読める。
根拠は Fetch Standard の「data: URL processor」と RFC 2397、RFC 4648、docs/tools.md の `src/lib/svg-data-url.js` の節。

oracle は、すべての ASCII 文字、XML の空白の連なり、ASCII 以外の文字（NBSP、かな、絵文字、孤立した
サロゲート）、SVG の断片、任意の文字列を並べて入力を作る。孤立したサロゲートが隣り合って正しいペアになる
入力もできる。モデルは本番のコードを使わず、文字ごとに TextEncoder で UTF-8 にして %XX を組み立て、Base64 は
Node の Buffer で作る。読み戻しは Node の fetch（undici が Fetch Standard の data: URL の読み方を実装している）で
読んだバイト列を比べる。

この oracle が確かめないこと：ブラウザがその SVG を画像として表示できるか（SVG として正しいかは調べない。画面の
プレビューと Playwright のテストで確かめる）。XML 宣言の encoding が UTF-8 以外の SVG（本文は常に UTF-8 で、
MIME タイプに charset を付けない）。
*/
import fc from 'fast-check';
import { differs, oracleProperty, pass, violation } from '@tanstack/oracles';
import type { Observation, Verdict } from '@tanstack/oracles';
import { cssURL, svgToDataURL } from '../src/lib/svg-data-url.js';

// ---- 生成する履歴 -----------------------------------------------------------

type Encoding = 'url' | 'base64';
/** 入力は部品を並べたもの。部品の境目で孤立したサロゲートがペアになることもある。 */
type Parts = string[];
type Run = { parts: Parts; encoding: Encoding };

const ASCII = Array.from({ length: 128 }, (_, code) => String.fromCharCode(code));
/** すべての ASCII 文字を 1 つずつ並べた部品。 */
const ALL_ASCII = ASCII.join('');
const SPECIAL = [
  ' ',
  '\t',
  '\n',
  '\r\n',
  ' \n\t\r ',
  '\u00A0',
  '\u3000',
  '\uFEFF',
  '\u2028',
  'あ',
  '😀',
  '\uD800',
  '\uDBFF',
  '\uDC00',
  '\uDFFF',
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">',
  "<path fill='#ff0000' d='M0 0h10v10z'/>",
  '<style>.a{fill:url(#g)}/* 100% */</style>',
  '<text>&amp; &lt;\\</text>',
  '</svg>',
  ALL_ASCII,
];

const partArb: fc.Arbitrary<string> = fc.oneof(
  { arbitrary: fc.constantFrom(...ASCII), weight: 3 },
  { arbitrary: fc.constantFrom(...SPECIAL), weight: 3 },
  { arbitrary: fc.string({ unit: 'binary', maxLength: 6 }), weight: 2 },
);
const partsArb: fc.Arbitrary<Parts> = fc.array(partArb, { maxLength: 32 });
/** 組み立てた履歴に入れる、生成した部品（組み立てた履歴も 32 個に収める）。 */
const some = (parts: Parts) => parts.slice(0, 24);
const runArb: fc.Arbitrary<Run> = fc.record({ parts: partsArb, encoding: fc.constantFrom<Encoding>('url', 'base64') });

// ---- モデル（本番コードを使わない） ---------------------------------------

/** 前後の XML の空白（S ::= (#x20 | #x9 | #xD | #xA)+、XML 1.0 §2.3）を除く。 */
const trimXML = (text: string) => text.replace(/^[ \t\r\n]+/, '').replace(/[ \t\r\n]+$/, '');

/** Data URL に入る本文の UTF-8 のバイト列（TextEncoder は孤立したサロゲートを U+FFFD にする）。null は空白だけ。 */
function bodyBytes(parts: Parts): Uint8Array | null {
  const body = trimXML(parts.join(''));
  return body ? new TextEncoder().encode(body) : null;
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** そのまま残す文字（docs/tools.md の src/lib/svg-data-url.js の節）。 */
const SAFE = new Set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 -._~!$'()*+,;=:@/?");

/** URL エンコードの結果：文字ごとに、SAFE ならそのまま、そうでなければ UTF-8 の各バイトを %XX（大文字）。 */
function urlForm(parts: Parts): string | null {
  const body = trimXML(parts.join(''));
  if (!body) return null;
  let out = 'data:image/svg+xml,';
  for (const ch of body) {
    if (SAFE.has(ch)) {
      out += ch;
    } else {
      for (const b of new TextEncoder().encode(ch)) out += `%${b.toString(16).toUpperCase().padStart(2, '0')}`;
    }
  }
  return out;
}

/** Base64 の結果（RFC 4648 の標準の文字とパディング。Node の Buffer で作る）。 */
function base64Form(parts: Parts): string | null {
  const bytes = bodyBytes(parts);
  return bytes ? `data:image/svg+xml;base64,${Buffer.from(bytes).toString('base64')}` : null;
}

const formOf = ({ parts, encoding }: Run) => (encoding === 'url' ? urlForm(parts) : base64Form(parts));

// ---- ドライバー -------------------------------------------------------------

type Read = { type: string | null; body: string } | null | { error: string };

/** Data URL を Fetch の data: URL の読み方で読む（Node の fetch）。 */
async function readBack(url: string | null): Promise<Read> {
  if (url === null) return null;
  try {
    const response = await fetch(url);
    return { type: response.headers.get('content-type'), body: hex(new Uint8Array(await response.arrayBuffer())) };
  } catch (error) {
    return { error: String(error) };
  }
}

function convert(parts: Parts, encoding: Encoding): string | null | { error: string } {
  try {
    return svgToDataURL(parts.join(''), encoding);
  } catch (error) {
    return { error: String(error) };
  }
}

const valueAt = (observations: ReadonlyArray<Observation>, checkpoint: string) => observations.find((o) => o.checkpoint === checkpoint)?.value;

// 履歴が入る状態（モデルと同じく、入力だけから決める）。
const joined = (parts: Parts) => parts.join('');
const isBlank = (parts: Parts) => trimXML(joined(parts)) === '';
const hasEdgeSpace = (parts: Parts) => !isBlank(parts) && trimXML(joined(parts)) !== joined(parts);
const hasLoneSurrogate = (parts: Parts) => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(trimXML(joined(parts)));
const hasAstral = (parts: Parts) => /[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(trimXML(joined(parts)));
const hasInnerSpace = (parts: Parts) => /[\t\r\n]/.test(trimXML(joined(parts)));
const hasCutters = (parts: Parts) => /[#%]/.test(trimXML(joined(parts)));

// ---- 法則 1：読み戻し ---------------------------------------------------------

oracleProperty({
  id: 'svg-data-url/reads-back',
  law: {
    statement:
      'どの文字列と符号化（url / base64）についても、前後の XML の空白を除いて何か残るなら、svgToDataURL の Data URL を Fetch の data: URL の読み方で読むと、MIME タイプは image/svg+xml、本文は前後の空白を除いた文字列の UTF-8 のバイト列（孤立したサロゲートは U+FFFD）になる。何も残らなければ null。',
    authority:
      'Fetch Standard「data: URL processor」と RFC 2397（data: URL）。docs/tools.md「src/lib/svg-data-url.js」の節（前後の XML の空白を除く、本文は UTF-8、孤立したサロゲートは U+FFFD）。',
    limits: '読み方は Node の fetch（undici）の data: URL の実装。ブラウザが画像として表示できるかは扱わない。',
  },
  histories: {
    arbitrary: runArb,
    runs: 100,
    fixedSeeds: [1],
    states: ['blank', 'surrounded by whitespace', 'lone surrogate', 'astral character', 'inner newline or tab', 'fragment or percent sign'],
    constructed: [
      { name: 'only whitespace', enters: ['blank'], build: (g): Run => ({ ...g, parts: [' \n\t\r ', '\r\n'] }) },
      { name: 'padded svg', enters: ['surrounded by whitespace'], build: (g): Run => ({ ...g, parts: ['\n', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">', ...some(g.parts), '</svg>', ' \n\t\r '] }) },
      { name: 'lone high surrogate', enters: ['lone surrogate'], build: (g): Run => ({ ...g, parts: ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">', '\uD800', 'a', ...some(g.parts)] }) },
      { name: 'emoji', enters: ['astral character'], build: (g): Run => ({ ...g, parts: ['😀', ...some(g.parts)] }) },
      { name: 'multiline style', enters: ['inner newline or tab', 'fragment or percent sign'], build: (g): Run => ({ ...g, parts: ['<style>.a{fill:url(#g)}/* 100% */</style>', '\n', '\t', 'x', ...some(g.parts)] }) },
      { name: 'fragment only', enters: ['fragment or percent sign'], build: (g): Run => ({ ...g, parts: ['a', '#', 'b', ...some(g.parts)] }) },
    ],
  },
  model: ({ parts }) => {
    const bytes = bodyBytes(parts);
    return bytes ? { type: 'image/svg+xml', body: hex(bytes) } : null;
  },
  reached: ({ parts }) => {
    const states: string[] = [];
    if (isBlank(parts)) states.push('blank');
    if (hasEdgeSpace(parts)) states.push('surrounded by whitespace');
    if (hasLoneSurrogate(parts)) states.push('lone surrogate');
    if (hasAstral(parts)) states.push('astral character');
    if (hasInnerSpace(parts)) states.push('inner newline or tab');
    if (hasCutters(parts)) states.push('fragment or percent sign');
    return states;
  },
  driver: async ({ parts, encoding }, observe) => {
    const url = convert(parts, encoding);
    if (url !== null && typeof url !== 'string') {
      observe('read', url);
      return;
    }
    observe('read', await readBack(url));
  },
  check: (_run, observations, expected): Verdict => differs('read', 'reads back', valueAt(observations, 'read'), expected, 'the Data URL does not read back as the trimmed SVG') ?? pass,
  calibrations: [
    {
      name: 'hash left as is',
      law: 'reads back',
      history: { constructed: 'fragment only' },
      driver: async ({ parts }, observe) => {
        const url = svgToDataURL(parts.join(''), 'url');
        observe('read', await readBack(url === null ? null : url.replaceAll('%23', '#')));
      },
    },
    {
      name: 'surrounding whitespace kept',
      law: 'reads back',
      history: { constructed: 'padded svg' },
      driver: async ({ parts }, observe) => {
        observe('read', await readBack(`data:image/svg+xml,${encodeURIComponent(parts.join(''))}`));
      },
    },
  ],
  owns: ['src/lib/svg-data-url.js#svgToDataURL'],
});

// ---- 法則 2：URL エンコードの形 ----------------------------------------------

oracleProperty({
  id: 'svg-data-url/url-form',
  law: {
    statement:
      "どの文字列についても、svgToDataURL(text, 'url') は 'data:image/svg+xml,' のあとに、前後の XML の空白を除いた文字列の各文字を、SAFE（英数字、スペース、-._~!$'()*+,;=:@/?）ならそのまま、そうでなければその UTF-8 の各バイトを %XX（大文字の 16 進）にして並べたもの（孤立したサロゲートは U+FFFD）。何も残らなければ null。",
    authority:
      'docs/tools.md「src/lib/svg-data-url.js」の節（HTML の属性値、CSS の url("…")、<style> の中にそのまま書けるよう、SAFE 以外を符号化する）。WHATWG URL Standard（タブと改行は読むときに除かれ、# はフラグメントを始める）。',
    limits: 'なし。',
  },
  histories: {
    arbitrary: partsArb,
    runs: 200,
    fixedSeeds: [1],
    states: ['blank', 'surrounded by whitespace', 'every ASCII character', 'lone surrogate', 'astral character'],
    constructed: [
      { name: 'only whitespace', enters: ['blank'], build: (): Parts => ['\t', ' \n\t\r '] },
      { name: 'padded', enters: ['surrounded by whitespace'], build: (g): Parts => [' ', 'x', ' ', ...some(g), 'y', '\r\n'] },
      { name: 'all ASCII', enters: ['every ASCII character'], build: (g): Parts => ['<', ALL_ASCII, ...some(g)] },
      { name: 'lone low surrogate', enters: ['lone surrogate'], build: (g): Parts => ['a', '\uDFFF', 'b', ...some(g)] },
      { name: 'surrogates that pair up', enters: ['astral character'], build: (g): Parts => ['a', '\uD800', '\uDC00', ...some(g)] },
    ],
  },
  model: (parts) => urlForm(parts),
  reached: (parts) => {
    const states: string[] = [];
    if (isBlank(parts)) states.push('blank');
    if (hasEdgeSpace(parts)) states.push('surrounded by whitespace');
    const body = trimXML(joined(parts));
    if (ASCII.every((ch) => body.includes(ch))) states.push('every ASCII character');
    if (hasLoneSurrogate(parts)) states.push('lone surrogate');
    if (hasAstral(parts)) states.push('astral character');
    return states;
  },
  driver: (parts, observe) => {
    observe('url', convert(parts, 'url'));
  },
  check: (_parts, observations, expected): Verdict => differs('url', 'url form', valueAt(observations, 'url'), expected, 'the URL-encoded Data URL differs') ?? pass,
  calibrations: [
    {
      name: 'space encoded as %20',
      law: 'url form',
      history: { constructed: 'padded' },
      driver: (parts, observe) => {
        observe('url', svgToDataURL(parts.join(''), 'url')?.replaceAll(' ', '%20') ?? null);
      },
    },
    {
      name: 'lowercase hex',
      law: 'url form',
      history: { constructed: 'all ASCII' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'url' && typeof o.value === 'string' ? { ...o, value: o.value.replace(/%[0-9A-F]{2}/g, (m) => m.toLowerCase()) } : o)),
    },
    {
      name: 'less-than sign left as is',
      law: 'url form',
      history: { constructed: 'all ASCII' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'url' && typeof o.value === 'string' ? { ...o, value: o.value.replaceAll('%3C', '<') } : o)),
    },
  ],
  owns: ['src/lib/svg-data-url.js#svgToDataURL'],
});

// ---- 法則 3：Base64 の形 ------------------------------------------------------

// 本文がちょうど 32768（0x8000）バイトの入力。Base64 にする前のバイナリ文字列は、引数の数の上限を超えないよう
// 32768 バイトずつ作るので、その区切りちょうどで終わる入力も生成する（文字数が少ないほど履歴の扱いが速いので、3 バイトの文字で作る）。
const BLOCK: Parts = ['あ'.repeat(10922) + 'ab'];
const base64PartsArb: fc.Arbitrary<Parts> = fc.oneof({ arbitrary: partsArb, weight: 49 }, { arbitrary: fc.constant(BLOCK), weight: 1 });

oracleProperty({
  id: 'svg-data-url/base64-form',
  law: {
    statement:
      "どの文字列についても、svgToDataURL(text, 'base64') は 'data:image/svg+xml;base64,' のあとに、前後の XML の空白を除いた文字列の UTF-8 のバイト列（孤立したサロゲートは U+FFFD）を RFC 4648 の標準の文字（+ /）とパディング（=）で Base64 にしたもの。何も残らなければ null。",
    authority: 'RFC 4648 §4（base64 の文字とパディング）と RFC 2397。docs/tools.md「src/lib/svg-data-url.js」の節。',
    limits: 'なし。',
  },
  histories: {
    arbitrary: base64PartsArb,
    runs: 200,
    fixedSeeds: [1],
    states: ['blank', 'no padding', 'one padding character', 'two padding characters', 'plus and slash'],
    constructed: [
      { name: 'only whitespace', enters: ['blank'], build: (): Parts => ['\n'] },
      { name: 'three bytes', enters: ['no padding'], build: (): Parts => ['<', 's', '>'] },
      { name: 'two bytes', enters: ['one padding character'], build: (): Parts => [' ', '<', '>', ' '] },
      { name: 'one byte', enters: ['two padding characters'], build: (): Parts => ['<'] },
      // 0xFB 0xFF は Base64 で +/ を含む（U+FFFF は EF BF BF → 77+/）。
      { name: 'high bytes', enters: ['plus and slash'], build: (g): Parts => ['\uFFFF', '>', '?', ...some(g)] },
      { name: 'one whole block', enters: ['one padding character'], build: (): Parts => BLOCK },
    ],
  },
  model: (parts) => base64Form(parts),
  reached: (parts) => {
    const states: string[] = [];
    const bytes = bodyBytes(parts);
    if (!bytes) {
      states.push('blank');
      return states;
    }
    states.push(['no padding', 'two padding characters', 'one padding character'][bytes.length % 3]);
    if (/[+/]/.test(Buffer.from(bytes).toString('base64'))) states.push('plus and slash');
    return states;
  },
  driver: (parts, observe) => {
    observe('base64', convert(parts, 'base64'));
  },
  check: (_parts, observations, expected): Verdict => differs('base64', 'base64 form', valueAt(observations, 'base64'), expected, 'the Base64 Data URL differs') ?? pass,
  calibrations: [
    {
      // Fetch の forgiving-base64 decode はパディングがなくても読むので、法則 1 では見つからない。
      name: 'padding dropped',
      law: 'base64 form',
      history: { constructed: 'one byte' },
      driver: (parts, observe) => {
        observe('base64', svgToDataURL(parts.join(''), 'base64')?.replace(/=+$/, '') ?? null);
      },
    },
    {
      name: 'URL-safe alphabet',
      law: 'base64 form',
      history: { constructed: 'high bytes' },
      driver: (parts, observe) => {
        const bytes = bodyBytes(parts);
        observe('base64', bytes ? `data:image/svg+xml;base64,${Buffer.from(bytes).toString('base64url')}` : null);
      },
    },
  ],
  // 本文の長さだけで決まる量の処理をする（区切りちょうどで空の断片を足すような余計な処理を拒む）。
  work: { ratio: 1 },
  owns: ['src/lib/svg-data-url.js#svgToDataURL'],
});

// ---- 法則 4：CSS の形 ---------------------------------------------------------

oracleProperty({
  id: 'svg-data-url/css-form',
  law: {
    statement: 'どの文字列と符号化についても、前後の空白を除いて何か残るなら、cssURL(svgToDataURL(text, encoding)) は url(" と ") でその Data URL を囲んだもので、Data URL には " \\ 改行が含まれない（CSS の文字列としてそのまま読める）。',
    authority: 'CSS Values and Units Level 4「url()」と CSS Syntax Level 3（文字列の中の " \\ 改行）。docs/tools.md「src/lib/svg-data-url.js」の節。',
    limits: '空白だけの入力は Data URL がない（null）ので、cssURL を呼ばない（画面と同じ）。',
  },
  histories: {
    arbitrary: runArb,
    runs: 100,
    fixedSeeds: [1],
    states: ['quotes and backslash in the SVG', 'base64'],
    constructed: [
      { name: 'quotes and backslash', enters: ['quotes and backslash in the SVG'], build: (g): Run => ({ ...g, encoding: 'url', parts: ['"', "'", '\\', '\n', ...some(g.parts)] }) },
      { name: 'base64 svg', enters: ['base64'], build: (g): Run => ({ ...g, encoding: 'base64', parts: ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">', '</svg>'] }) },
    ],
  },
  model: (run) => {
    const url = formOf(run);
    return url === null ? null : `url("${url}")`;
  },
  reached: (run) => {
    const states: string[] = [];
    if (/["\\]/.test(trimXML(joined(run.parts)))) states.push('quotes and backslash in the SVG');
    if (run.encoding === 'base64' && !isBlank(run.parts)) states.push('base64');
    return states;
  },
  driver: ({ parts, encoding }, observe) => {
    const url = convert(parts, encoding);
    if (url === null) {
      observe('css', null);
      return;
    }
    try {
      observe('css', typeof url === 'string' ? cssURL(url) : url);
    } catch (error) {
      observe('css', { error: String(error) });
    }
  },
  check: (_run, observations, expected): Verdict => {
    const css = valueAt(observations, 'css');
    if (typeof css === 'string' && /^url\("[^"\\\n]*"\)$/.test(css) === false) {
      return violation('css', 'the CSS url() is not one plain double-quoted string', 'css form', { actual: css, expected });
    }
    return differs('css', 'css form', css, expected) ?? pass;
  },
  calibrations: [
    {
      name: 'single quotes',
      law: 'css form',
      history: { constructed: 'quotes and backslash' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'css' && typeof o.value === 'string' ? { ...o, value: `url('${o.value.slice(5, -2)}')` } : o)),
    },
  ],
  owns: ['src/lib/svg-data-url.js#cssURL'],
});

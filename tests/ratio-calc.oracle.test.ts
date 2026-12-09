/*
この oracle は RATIO KOZO の計算（`js/ratio-calc.js`）が、入力欄の文字列を書かれたとおりの 10 進の長さとして
読み、その長さを黄金比と白銀比で伸ばし、縮め、分けた真の値を、選んだ桁数に正しく四捨五入して返すという
約束を、画面と同じ呼び方（parseLength → calculate）の戻り値で確かめる。

```ts
calculate(parseLength('100'), 2).golden // → { long: '161.80', short: '61.80', major: '61.80', minor: '38.20' }
calculate(parseLength('100'), 2).silver // → { long: '141.42', short: '70.71', major: '58.58', minor: '41.42' }
calculate(parseLength('1532705.58558'), 10).golden.long // → '2479969.7322152507'：真の値の四捨五入
parseLength('１２０．５') // → 120.5。parseLength('1e3') → { error: 'invalid' }
calculate(length, 11) // → RangeError
```

素朴に (Number(text) * φ).toFixed(d) と書くと、1532705.58558 × φ を 10 桁にした値は …2508 になる。
真の値は 2479969.73221525074… なので、正しくは …2507 である。入力の 0.1 が 2 進で正確に表せないことと、
積の丸めの誤差が、四捨五入の境目のそばで最後の桁を動かす。このツールは真の値を丸めるので、桁数を
入力の小数部以上にすれば、比で分けた大と小の和はいつも入力に等しい（片方が切り上がれば片方は切り捨てられる）。

仕組みは 3 つある。書かれた長さ（数字の列と小数点の位置から決まる 10 進の値）、比（黄金比 φ は x² = x + 1 の
正の解、白銀比は x² = 2 の正の解で 1 : √2。数学でいう 1 : (1 + √2) ではない）、丸め（真の値にいちばん近い、
小数点以下 d 桁の数。比が無理数なので、長さが 0 でなければ境目ちょうどにはならない）である。

法則は 3 つ。
- 正しい丸め：受け付けたどの長さ a と、0〜10 のどの桁数 d についても、calculate は golden と silver のそれぞれに
  long = a × r、short = a ÷ r、major = a × r / (1 + r)、minor = a / (1 + r) の真の値を小数点以下 d 桁に
  四捨五入した文字列を返す。小数部はちょうど d 桁（d = 0 なら小数点なし）、整数部は余分な 0 を付けず
  （1 未満は 0）、指数や桁区切りはない。
- 読み取り：どの文字列についても、parseLength は、全角の数字と全角の小数点（．）を半角にして前後の空白を
  除いたものが数字と小数点 1 つまでだけでできていて、数字が 1 つ以上あるとき、数字が 30 個以下なら
  書かれた 10 進の値の長さを、31 個以上なら 'too-long' を返す。空になれば 'empty'、それ以外は 'invalid'。
- 桁数の範囲：calculate は、桁数が 0〜10 の整数でなければ RangeError を投げ、整数なら値を返す。
根拠は Decision by hiz8 (GitHub hiz8), 2026-12-09 の 3 つ（上の 3 つの法則、白銀比を 1 : √2 とすること、
大と小はそれぞれを正しく丸めて和を合わせないこと）と、CLAUDE.md の `js/ratio-calc.js` の節。

oracle は数字の列（0 だけ、0 始まり、30 個まで）と小数点の位置、桁数を生成して画面と同じ順に呼ぶ。
モデルは本番の係数の表を使わない。比は上の 2 次式の正の解としてだけ扱い、「a × g(r) が有理数 c より
大きいか」を、g の逆関数で r と有理数との比較に直し、その比較を 2 次式の符号で正確に決める。check は
返った各文字列 v について、v − ½·10^−d < 真の値 < v + ½·10^−d を確かめる。四捨五入した値はこの条件で
ただ 1 つに決まるので、期待値をそのまま比べるのと同じ強さで、丸めの実装方法には依存しない。
読み取りは入力欄に書かれうる形（全角、前後の空白、符号、指数、桁区切り、2 つ目の小数点、ほかの数字、
31 個以上の数字、任意の文字列）を生成し、モデルは書かれた値を数字の列から直接求める。

この oracle が確かめないこと：parseLength が返す長さの表し方（12.50 を 1250 と 2 桁で表すか、125 と 1 桁で
表すか）。値だけを比べる。calculate に parseLength の結果でない長さを渡したとき。

gap check で残る変更はない（2026-12-09、npm run test:oracles）。
*/
import fc from 'fast-check';
import { differs, oracleProperty, pass, violation } from '@tanstack/oracles';
import type { Observation, Verdict } from '@tanstack/oracles';
import { calculate, parseLength } from '../js/ratio-calc.js';

// ---- 有理数と比（モデル。本番コードを使わない） ------------------------------

/** 有理数 n / d（d > 0）。 */
type Q = { n: bigint; d: bigint };
const q = (n: bigint, d = 1n): Q => (d < 0n ? { n: -n, d: -d } : { n, d });
const sub = (x: Q, y: Q) => q(x.n * y.d - y.n * x.d, x.d * y.d);
const div = (x: Q, y: Q) => q(x.n * y.d, x.d * y.n);
const ONE = q(1n);

type RatioName = 'golden' | 'silver';
type Kind = 'long' | 'short' | 'major' | 'minor';
const RATIO_NAMES: RatioName[] = ['golden', 'silver'];
const KIND_NAMES: Kind[] = ['long', 'short', 'major', 'minor'];

/**
 * r > z か。黄金比は x² = x + 1、白銀比は x² = 2 の正の解。z ≥ 0 なら、z が正の解より小さいことは
 * 2 次式の値が負であることと同じ（もう一つの解は負）。r は無理数なので z と等しくなることはない。
 */
function ratioAbove(ratio: RatioName, z: Q) {
  if (z.n < 0n) return true;
  return ratio === 'golden' ? z.n * z.n - z.n * z.d - z.d * z.d < 0n : z.n * z.n < 2n * z.d * z.d;
}

/** g(r) > y（y ≥ 0）か。g は long = r、short = 1 / r、major = r / (1 + r)、minor = 1 / (1 + r)。 */
function factorAbove(ratio: RatioName, kind: Kind, y: Q) {
  switch (kind) {
    case 'long':
      return ratioAbove(ratio, y);
    case 'short': // 1 / r > y ⇔ r < 1 / y
      return y.n === 0n || !ratioAbove(ratio, div(ONE, y));
    case 'major': // r / (1 + r) は 0〜1 で増える：> y ⇔ r > y / (1 − y)
      return y.n < y.d && ratioAbove(ratio, div(y, sub(ONE, y)));
    case 'minor': // 1 / (1 + r) > y ⇔ r < 1 / y − 1
      return y.n === 0n || !ratioAbove(ratio, sub(div(ONE, y), ONE));
  }
}

/** a × g(r) > c か（a ≥ 0）。 */
function valueAbove(ratio: RatioName, kind: Kind, a: Q, c: Q) {
  if (c.n < 0n) return true;
  if (a.n === 0n) return false;
  return factorAbove(ratio, kind, div(c, a));
}

// ---- 法則 1：正しい丸め ----------------------------------------------------------

const DIGIT = fc.constantFrom(...'0123456789');
/** 数字の列：短いもの、30 個までの長いもの、0 だけのもの。 */
const digitsArb = fc.oneof(
  { arbitrary: fc.string({ unit: DIGIT, minLength: 1, maxLength: 6 }), weight: 3 },
  { arbitrary: fc.string({ unit: DIGIT, minLength: 7, maxLength: 30 }), weight: 2 },
  { arbitrary: fc.constantFrom('0', '00', '000000', '1', '10', '5'), weight: 1 },
);

/** point は小数点の前にある数字の個数（数字の個数を超えれば末尾）。null なら小数点なし。 */
type Rounding = { digits: string; point: number | null; decimals: number };
const decimalsArb = fc.oneof({ arbitrary: fc.integer({ min: 0, max: 10 }), weight: 10 }, { arbitrary: fc.constant(-0), weight: 1 });
const roundingArb: fc.Arbitrary<Rounding> = fc.record({
  digits: digitsArb,
  point: fc.option(fc.integer({ min: 0, max: 30 }), { nil: null }),
  decimals: decimalsArb,
});

type RoundingPlan = { text: string; whole: string; fraction: string; decimals: number };
function resolveRounding({ digits, point, decimals }: Rounding): RoundingPlan {
  if (point === null) return { text: digits, whole: digits, fraction: '', decimals };
  const at = Math.min(point, digits.length);
  const whole = digits.slice(0, at);
  const fraction = digits.slice(at);
  return { text: `${whole}.${fraction}`, whole, fraction, decimals };
}

/** 書かれた長さ（数字の列と小数点の位置から決まる値）。 */
const writtenLength = (plan: { whole: string; fraction: string }): Q =>
  q(BigInt(plan.whole + plan.fraction), 10n ** BigInt(plan.fraction.length));

type Results = Record<RatioName, Record<Kind, string>>;
const resultOf = (observations: ReadonlyArray<Observation>) =>
  observations.find((o) => o.checkpoint === 'results')?.value as Results | { error: string } | undefined;

/** 浮動小数点数の積を toFixed で丸めた値（素朴な実装）。真の値の丸めと違う入力を数えるためだけに使う。 */
const FLOAT_FACTORS: Record<RatioName, Record<Kind, number>> = {
  golden: { long: (1 + Math.sqrt(5)) / 2, short: 2 / (1 + Math.sqrt(5)), major: 2 / (1 + Math.sqrt(5)), minor: 1 / (1 + (1 + Math.sqrt(5)) / 2) },
  silver: { long: Math.SQRT2, short: Math.SQRT1_2, major: Math.SQRT2 / (1 + Math.SQRT2), minor: 1 / (1 + Math.SQRT2) },
};

/** 文字列 v が、a × g(r) を小数点以下 d 桁に四捨五入した値か。違えば理由を返す。 */
function roundingError(ratio: RatioName, kind: Kind, a: Q, decimals: number, v: unknown): string | null {
  if (typeof v !== 'string') return 'not a string';
  const shape = decimals === 0 ? /^(?:0|[1-9][0-9]*)$/ : new RegExp(`^(?:0|[1-9][0-9]*)\\.[0-9]{${decimals}}$`);
  if (!shape.test(v)) return `not written with exactly ${decimals} decimals`;
  const unit = 10n ** BigInt(decimals);
  const shown = BigInt(v.replace('.', ''));
  // v − ½·10^−d < 真の値 < v + ½·10^−d
  if (!valueAbove(ratio, kind, a, q(2n * shown - 1n, 2n * unit))) return 'more than half a unit above the true value';
  if (valueAbove(ratio, kind, a, q(2n * shown + 1n, 2n * unit))) return 'more than half a unit below the true value';
  return null;
}

oracleProperty({
  id: 'ratio-calc/correct-rounding',
  law: {
    statement:
      '受け付けたどの長さ a（数字 30 個まで、小数点以下は何桁でも）と、0〜10 のどの桁数 d についても、calculate(parseLength(text), d) は golden（r = φ、x² = x + 1 の正の解）と silver（r = √2）のそれぞれに、long = a × r、short = a ÷ r、major = a × r / (1 + r)、minor = a / (1 + r) の真の値を小数点以下 d 桁に四捨五入した文字列を返す。小数部はちょうど d 桁（d = 0 なら小数点なし）、整数部は余分な 0 を付けず（1 未満は 0）、指数や桁区切りはない。',
    authority:
      'Decision by hiz8 (GitHub hiz8), 2026-12-09: 結果は真の値を小数点以下 d 桁に四捨五入したもの、白銀比は 1 : √2（大和比）、比で分けた大と小はそれぞれを正しく丸め、和を入力に合わせることはしない。CLAUDE.md「js/ratio-calc.js」の節。',
    limits: '長さは parseLength が受け付けた文字列からだけ作る。桁数 −0 は 0 と同じに扱う。',
  },
  histories: {
    arbitrary: roundingArb,
    runs: 150,
    fixedSeeds: [1],
    states: ['zero length', 'more decimals than shown', 'no decimals shown', 'ten decimals', 'thirty digits', 'floating point rounds wrong'],
    constructed: [
      { name: 'zero', enters: ['zero length'], build: (g): Rounding => ({ ...g, digits: '000', point: 1 }) },
      // 20947.2736782 を白銀比で 0 桁に分けると 12271 と 8677（和は 20948、入力を丸めると 20947）。
      { name: 'long fraction', enters: ['more decimals than shown', 'no decimals shown'], build: (): Rounding => ({ digits: '209472736782', point: 5, decimals: 0 }) },
      { name: 'one hundred', enters: [], build: (g): Rounding => ({ ...g, digits: '100', point: null }) },
      { name: 'whole numbers', enters: ['no decimals shown'], build: (g): Rounding => ({ ...g, decimals: 0 }) },
      { name: 'thirty digits', enters: ['thirty digits', 'ten decimals'], build: (g): Rounding => ({ ...g, digits: '123456789012345678901234567890', decimals: 10 }) },
      // (1532705.58558 × φ).toFixed(10) は …2508、真の値は 2479969.73221525074…
      { name: 'float gets the last digit wrong', enters: ['floating point rounds wrong', 'ten decimals'], build: (): Rounding => ({ digits: '153270558558', point: 7, decimals: 10 }) },
    ],
  },
  resolve: resolveRounding,
  model: (plan) => ({ length: writtenLength(plan), decimals: plan.decimals === 0 ? 0 : plan.decimals }),
  reached: (plan, _trace, expected) => {
    const states: string[] = [];
    if (expected.length.n === 0n) states.push('zero length');
    if (plan.fraction.length > expected.decimals) states.push('more decimals than shown');
    if (expected.decimals === 0) states.push('no decimals shown');
    if (expected.decimals === 10) states.push('ten decimals');
    if ((plan.whole + plan.fraction).length === 30) states.push('thirty digits');
    const naive = Number(plan.text);
    const floatWrong = RATIO_NAMES.some((ratio) =>
      KIND_NAMES.some((kind) => roundingError(ratio, kind, expected.length, expected.decimals, (naive * FLOAT_FACTORS[ratio][kind]).toFixed(expected.decimals)) !== null),
    );
    if (floatWrong) states.push('floating point rounds wrong');
    return states;
  },
  driver: ({ text, decimals }, observe) => {
    try {
      const length = parseLength(text);
      if ('error' in length) {
        observe('results', { error: `parseLength: ${length.error}` });
        return;
      }
      const results = calculate(length, decimals);
      observe('results', Object.fromEntries(Object.entries(results).map(([ratio, kinds]) => [ratio, { ...kinds }])));
    } catch (error) {
      observe('results', { error: String(error) });
    }
  },
  check: (_plan, observations, { length, decimals }): Verdict => {
    const results = resultOf(observations);
    if (!results || 'error' in results) return violation('results', 'the results could not be computed', 'correct rounding', { actual: results, expected: 'eight rounded values' });
    const shape = differs(
      'results',
      'correct rounding',
      Object.fromEntries(Object.entries(results).map(([ratio, kinds]) => [ratio, Object.keys(kinds).sort()])),
      Object.fromEntries(RATIO_NAMES.map((ratio) => [ratio, [...KIND_NAMES].sort()])),
      'the results are not golden and silver, each with long, short, major and minor',
    );
    if (shape) return shape;
    for (const ratio of RATIO_NAMES) {
      for (const kind of KIND_NAMES) {
        const shown = results[ratio][kind];
        const error = roundingError(ratio, kind, length, decimals, shown);
        if (error) return violation('results', `${ratio}.${kind} is ${error}`, 'correct rounding', { actual: shown, expected: `${kind} of ${length.n}/${length.d} by the ${ratio} ratio, to ${decimals} decimals` });
      }
    }
    return pass;
  },
  calibrations: [
    {
      name: 'floating point product',
      law: 'correct rounding',
      history: { constructed: 'float gets the last digit wrong' },
      driver: ({ text, decimals }, observe) => {
        const naive = Number(text);
        observe('results', Object.fromEntries(RATIO_NAMES.map((ratio) => [ratio, Object.fromEntries(KIND_NAMES.map((kind) => [kind, (naive * FLOAT_FACTORS[ratio][kind]).toFixed(decimals)]))])));
      },
    },
    {
      name: 'silver ratio taken as 1 + √2',
      law: 'correct rounding',
      history: { constructed: 'one hundred' },
      corrupt: (trace, plan) =>
        trace.map((o) => {
          if (o.checkpoint !== 'results') return o;
          const value = o.value as Results;
          const a = Number(plan.text);
          return { ...o, value: { ...value, silver: { ...value.silver, long: (a * (1 + Math.SQRT2)).toFixed(plan.decimals) } } };
        }),
    },
    {
      name: 'minor made to add up to the input',
      law: 'correct rounding',
      history: { constructed: 'long fraction' },
      corrupt: (trace, plan) =>
        trace.map((o) => {
          if (o.checkpoint !== 'results') return o;
          const value = o.value as Results;
          // 小さい方を「入力を丸めた値 − 大きい方」にすると、この入力では最後の桁が 1 ずれる。
          const d = plan.decimals;
          const units = (s: string) => BigInt(s.replace('.', ''));
          const [whole, fraction] = [plan.whole, plan.fraction];
          const exact = BigInt(whole + fraction) * 10n ** BigInt(d);
          const den = 10n ** BigInt(fraction.length);
          const rounded = (2n * exact + den) / (2n * den);
          const minor = (rounded - units(value.silver.major)).toString().padStart(d + 1, '0');
          const written = d ? `${minor.slice(0, -d)}.${minor.slice(-d)}` : minor;
          const alt = written === value.silver.minor ? value.golden.long : written;
          return { ...o, value: { ...value, silver: { ...value.silver, minor: alt } } };
        }),
    },
    {
      name: 'leading zeros',
      law: 'correct rounding',
      history: { constructed: 'zero' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'results' ? { ...o, value: { ...(o.value as Results), golden: { ...(o.value as Results).golden, short: `0${(o.value as Results).golden.short}` } } } : o)),
    },
  ],
  owns: ['js/ratio-calc.js#calculate'],
});

// ---- 法則 2：読み取り ------------------------------------------------------------

const FULL_DIGITS = '０１２３４５６７８９';
/** 前後に付ける空白（全角の空白、タブ、改行、ノーブレークスペースを含む）。 */
const SPACE = fc.constantFrom('', ' ', '  ', '\u3000', '\t', '\n', '\u00A0');
/** 書いた数に混ぜる、受け付けない文字。 */
const FOREIGN = fc.constantFrom('-', '+', 'e', 'E', ',', ' ', '.', '。', '٣', '①', '½', 'x', '\u3000', '−', '，');

type Spelling = {
  digits: string;
  point: number | null;
  widen: boolean[];
  widePoint: boolean;
  before: string;
  after: string;
  foreign: string | null;
  foreignAt: number;
  other: string | null;
};
const spellingArb: fc.Arbitrary<Spelling> = fc.record({
  digits: fc.oneof(
    { arbitrary: fc.string({ unit: DIGIT, minLength: 0, maxLength: 8 }), weight: 4 },
    { arbitrary: fc.string({ unit: DIGIT, minLength: 28, maxLength: 33 }), weight: 2 },
  ),
  point: fc.option(fc.integer({ min: 0, max: 33 }), { nil: null }),
  widen: fc.array(fc.boolean(), { maxLength: 33 }),
  widePoint: fc.boolean(),
  before: SPACE,
  after: SPACE,
  foreign: fc.option(FOREIGN, { nil: null, freq: 3 }),
  foreignAt: fc.nat(34),
  other: fc.option(fc.string({ unit: 'binary', maxLength: 6 }), { nil: null, freq: 4 }),
});

/** 数字の列を、小数点の位置、全角にする文字、混ぜる文字、前後の空白を付けて書く。other があればそれだけを書く。 */
function spell(s: Spelling): string {
  if (s.other !== null) return s.other;
  const chars = [...s.digits].map((c, i) => (s.widen[i] ? FULL_DIGITS[Number(c)] : c));
  if (s.point !== null) chars.splice(Math.min(s.point, chars.length), 0, s.widePoint ? '．' : '.');
  if (s.foreign !== null) chars.splice(Math.min(s.foreignAt, chars.length), 0, s.foreign);
  return s.before + chars.join('') + s.after;
}

type ParseExpected = { error: 'empty' | 'invalid' | 'too-long' } | { value: Q };

/**
 * 読み取りのモデル：全角の数字と全角の小数点を半角に直し、前後の空白（ECMAScript の空白と改行）を除き、
 * 残りが数字と小数点 1 つまでだけで、数字が 1〜30 個なら書かれた値。
 */
function readModel(text: string): ParseExpected {
  const ascii = [...text].map((c) => (FULL_DIGITS.includes(c) ? String(FULL_DIGITS.indexOf(c)) : c === '．' ? '.' : c)).join('');
  const core = ascii.replace(/^\s+|\s+$/g, '');
  if (core === '') return { error: 'empty' };
  const chars = [...core];
  const points = chars.filter((c) => c === '.').length;
  const digits = chars.filter((c) => c >= '0' && c <= '9');
  if (points > 1 || digits.length + points !== chars.length || digits.length === 0) return { error: 'invalid' };
  if (digits.length > 30) return { error: 'too-long' };
  const at = core.indexOf('.');
  const fraction = at === -1 ? '' : core.slice(at + 1);
  return { value: q(BigInt(digits.join('')), 10n ** BigInt(fraction.length)) };
}

const outcomeOf = (observations: ReadonlyArray<Observation>) =>
  observations.find((o) => o.checkpoint === 'parsed')?.value as { error: string } | { digits: string; scale: number } | undefined;

oracleProperty({
  id: 'ratio-calc/read-length',
  law: {
    statement:
      'どの文字列についても、parseLength は、全角の数字と全角の小数点（．）を半角にして前後の空白を除いたものが数字と小数点 1 つまでだけでできていて数字が 1 つ以上あるとき、数字が 30 個以下なら書かれた 10 進の値の長さ（digits × 10^−scale）を、31 個以上なら { error: "too-long" } を返す。空になれば { error: "empty" }、それ以外（符号、指数、桁区切り、2 つ目の小数点、ほかの文字）は { error: "invalid" }。',
    authority:
      'Decision by hiz8 (GitHub hiz8), 2026-12-09: 読み取りの規則（全角の数字と小数点を半角とみなし、前後の空白を除き、数字 1〜30 個と小数点 1 つまで。空白だけは empty、31 個以上は too-long、ほかは invalid）。CLAUDE.md「js/ratio-calc.js」の節と、parseLength の JSDoc。',
    limits: '返す長さは値だけを比べ、その表し方（12.50 を 1250 と 2 桁で表すか、125 と 1 桁で表すか）は比べない。',
  },
  histories: {
    arbitrary: spellingArb,
    runs: 300,
    fixedSeeds: [1],
    states: ['accepted', 'full-width', 'surrounding spaces', 'empty', 'too long', 'invalid character', 'only a point', 'two points'],
    measured: ['any string'],
    constructed: [
      { name: 'full-width 120.5', enters: ['accepted', 'full-width', 'surrounding spaces'], build: (g): Spelling => ({ ...g, digits: '1205', point: 3, widen: [true, true, true, true], widePoint: true, before: '\u3000', after: ' ', foreign: null, other: null }) },
      { name: 'spaces only', enters: ['empty', 'surrounding spaces'], build: (g): Spelling => ({ ...g, digits: '', point: null, before: '\u3000', after: '\t', foreign: null, other: null }) },
      { name: 'thirty-one digits', enters: ['too long'], build: (g): Spelling => ({ ...g, digits: '1234567890123456789012345678901', point: null, foreign: null, other: null }) },
      { name: 'exponent', enters: ['invalid character'], build: (g): Spelling => ({ ...g, digits: '13', point: null, foreign: 'e', foreignAt: 1, other: null }) },
      { name: 'a point alone', enters: ['only a point'], build: (g): Spelling => ({ ...g, digits: '', point: 0, foreign: null, other: null }) },
      { name: 'two points', enters: ['two points'], build: (g): Spelling => ({ ...g, digits: '123', point: 1, foreign: '.', foreignAt: 3, other: null }) },
      { name: 'thirty digits and a point', enters: ['accepted'], build: (g): Spelling => ({ ...g, digits: '123456789012345678901234567890', point: 29, foreign: null, other: null }) },
    ],
  },
  resolve: (s: Spelling) => ({ s, text: spell(s) }),
  model: ({ text }) => readModel(text),
  reached: ({ s, text }, _trace, expected) => {
    const states: string[] = [];
    if ('value' in expected) states.push('accepted');
    if ('error' in expected && expected.error === 'empty') states.push('empty');
    if ('error' in expected && expected.error === 'too-long') states.push('too long');
    if (s.other !== null) states.push('any string');
    if (s.other === null && 'value' in expected && (s.widen.slice(0, s.digits.length).some(Boolean) || (s.point !== null && s.widePoint))) states.push('full-width');
    if (s.other === null && (s.before || s.after)) states.push('surrounding spaces');
    if (s.other === null && s.foreign !== null && s.foreign !== '.' && 'error' in expected && expected.error === 'invalid') states.push('invalid character');
    if (/^\s*[.．]\s*$/.test(text)) states.push('only a point');
    if ((text.match(/[.．]/g) ?? []).length >= 2) states.push('two points');
    return states;
  },
  driver: ({ text }, observe) => {
    try {
      const parsed = parseLength(text);
      observe('parsed', 'error' in parsed ? { error: parsed.error } : { digits: String(parsed.digits), scale: parsed.scale });
    } catch (error) {
      observe('parsed', { error: `threw ${String(error)}` });
    }
  },
  check: (_plan, observations, expected): Verdict => {
    const parsed = outcomeOf(observations);
    if ('error' in expected) return differs('parsed', 'read length', parsed, expected) ?? pass;
    if (!parsed || 'error' in parsed || !/^[0-9]+$/.test(parsed.digits) || !Number.isInteger(parsed.scale) || parsed.scale < 0) {
      return violation('parsed', 'an accepted length was not read as digits and a scale', 'read length', { actual: parsed, expected: `${expected.value.n}/${expected.value.d}` });
    }
    // digits / 10^scale = n / d
    const same = BigInt(parsed.digits) * expected.value.d === expected.value.n * 10n ** BigInt(parsed.scale);
    return same ? pass : violation('parsed', 'the length differs from the written value', 'read length', { actual: parsed, expected: `${expected.value.n}/${expected.value.d}` });
  },
  calibrations: [
    {
      name: 'full-width digits refused',
      law: 'read length',
      history: { constructed: 'full-width 120.5' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'parsed' ? { ...o, value: { error: 'invalid' } } : o)),
    },
    {
      name: 'decimal point dropped',
      law: 'read length',
      history: { constructed: 'thirty digits and a point' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'parsed' ? { ...o, value: { ...(o.value as object), scale: 0 } } : o)),
    },
    {
      name: 'exponent accepted',
      law: 'read length',
      history: { constructed: 'exponent' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'parsed' ? { ...o, value: { digits: '1000', scale: 0 } } : o)),
    },
  ],
  owns: ['js/ratio-calc.js#parseLength'],
});

// ---- 法則 3：桁数の範囲 ------------------------------------------------------------

type DecimalsHistory = { digits: string; decimals: number };
oracleProperty({
  id: 'ratio-calc/decimals-range',
  law: {
    statement: 'どの長さについても、calculate(length, d) は、d が 0〜10 の整数でなければ RangeError を投げ、0〜10 の整数（−0 を含む）なら値を返す。',
    authority: 'Decision by hiz8 (GitHub hiz8), 2026-12-09: 桁数が 0〜10 の整数でなければ RangeError。calculate の JSDoc（0〜MAX_DECIMALS の整数）。',
    limits: '返す値は法則「correct rounding」が確かめる。ここでは返すか投げるかだけを見る。',
  },
  histories: {
    arbitrary: fc.record({
      digits: fc.string({ unit: DIGIT, minLength: 1, maxLength: 8 }),
      decimals: fc.oneof(
        fc.integer({ min: -3, max: 14 }),
        fc.constantFrom(-1, 0, -0, 10, 11, 0.5, 9.999, 10.0000001, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.MAX_SAFE_INTEGER, -Number.MIN_VALUE),
        fc.double({ min: -2, max: 12 }),
      ),
    }),
    runs: 200,
    fixedSeeds: [1],
    states: ['just above the range', 'just below the range', 'not an integer', 'at the ends'],
    constructed: [
      { name: 'eleven', enters: ['just above the range'], build: (g): DecimalsHistory => ({ ...g, decimals: 11 }) },
      { name: 'minus one', enters: ['just below the range'], build: (g): DecimalsHistory => ({ ...g, decimals: -1 }) },
      { name: 'half', enters: ['not an integer'], build: (g): DecimalsHistory => ({ ...g, decimals: 0.5 }) },
      { name: 'ten', enters: ['at the ends'], build: (g): DecimalsHistory => ({ ...g, decimals: 10 }) },
      { name: 'zero', enters: ['at the ends'], build: (g): DecimalsHistory => ({ ...g, decimals: 0 }) },
    ],
  },
  model: ({ decimals }) => (Number.isInteger(decimals) && decimals >= 0 && decimals <= 10 ? 'returns' : 'RangeError'),
  reached: ({ decimals }) => {
    const states: string[] = [];
    if (decimals > 10 && decimals <= 11) states.push('just above the range');
    if (decimals < 0 && decimals >= -1) states.push('just below the range');
    if (Number.isFinite(decimals) && !Number.isInteger(decimals)) states.push('not an integer');
    if (decimals === 0 || decimals === 10) states.push('at the ends');
    return states;
  },
  driver: ({ digits, decimals }, observe) => {
    try {
      calculate({ digits: BigInt(digits), scale: 0 }, decimals);
      observe('outcome', 'returns');
    } catch (error) {
      observe('outcome', (error as Error).name);
    }
  },
  check: (_h, observations, expected): Verdict => differs('outcome', 'decimals range', observations.find((o) => o.checkpoint === 'outcome')?.value, expected) ?? pass,
  calibrations: [
    {
      name: 'eleven decimals accepted',
      law: 'decimals range',
      history: { constructed: 'eleven' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'outcome' ? { ...o, value: 'returns' } : o)),
    },
  ],
  // 範囲外の桁数は計算を始める前に断る。BigInt の負のべき乗が投げる RangeError に頼って先へ進む変更は、
  // 同じ観測のまま仕事が増えるので、仕事の上限で退ける。
  work: { ratio: 1.5 },
  owns: ['js/ratio-calc.js#calculate'],
});

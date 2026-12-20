/*
この oracle は Contrast の計算（`src/lib/contrast-ratio.js`）が、ブラウザの書き出した 2 色から
「画面に描かれる色どうしの WCAG 2.x のコントラスト比」を求め、それを切り捨てて表示し、表示と食い違わない
判定を出すという約束を、画面と同じ呼び方（parseSRGB → toRGB8 → contrastRatio → formatRatio / evaluate /
summarize、toHex）の戻り値で確かめる。

```ts
parseSRGB('color(srgb 0.5 none 1 / 0.25)') // → { r: 0.5, g: 0, b: 1, alpha: 0.25 }：none は 0
toHex(toRGB8(fg, bg)) // → 8 ビットにそろえた前景とアルファで背景に重ねた色（描かれるとおり）
formatRatio(contrastRatio(front, back)) // → '4.49:1'：比 4.4929… は小数第 2 位で切り捨て
evaluate(ratio)['text-aa'] // → 表示した比が 4.5 以上のときだけ true
summarize(r1) === summarize(r2) // → 判定の組が同じときだけ同じ文
```

比は四捨五入すると 4.495 が 4.50:1 になり、AA に届いたように見えてしまう。このツールは比を切り捨てて
表示し、判定を表示と同じ側に置く。#747474 相当の灰色 116 と黒 0 の比は 4.4929… で「4.49:1、AA 不適合」、
灰色 117 と 2 なら 4.5030… で「4.50:1、AA 適合」になる。半透明の前景は、50% を 0.5 と書き出すエンジンと
0.501961 と書き出すエンジンがあるので、アルファも 8 ビットに丸めてから重ねる。

仕組みは 3 つある。描かれる色（範囲外の値は 0〜1 に収め、8 ビットに丸め、前景は 8 ビットのアルファで
背景に重ねる）、比（WCAG 2.x の相対輝度、0.04045 のしきい値）、表示と判定（小数第 2 位で切り捨て、
各基準は表示した比が必要な比以上なら適合）である。

法則は 5 つ。
- 描かれる色：ブラウザが書き出したどの前景と不透明な背景についても、背景は各成分を 0〜1 に収めて
  8 ビットに丸めた色、前景は round(前景8 × a8 + 背景8 × (1 − a8))（a8 は 8 ビットに丸めたアルファ）で、
  それぞれ toHex で小文字の #rrggbb になる。半透明の注記はアルファを 8 ビットに丸めて 255 未満のとき、
  範囲外の注記はどれかの成分を 8 ビットに丸めた値（round(成分 × 255)）が 0〜255 を外れたときに出る
  （1 + 0.5/255 は 256 に丸まるので範囲外、−0.5/255 は 0 に丸まるので範囲内）。
- 比：その 2 色の比は WCAG 2.x の (明るい方の相対輝度 + 0.05) / (暗い方 + 0.05) で、順序によらない。
- 表示と判定：表示は「比を小数第 2 位で切り捨てた値:1」、各基準（通常の文字 AA 4.5・AAA 7、大きな文字
  AA 3・AAA 4.5、UI 部品 AA 3）の判定は、表示した値がその比以上のときだけ適合。
- 読み取り：color(srgb r g b) と color(srgb r g b / a)、rgb(r, g, b) と rgba(r, g, b, a) は、書かれた数を
  そのまま（rgb() は 255 で割って）読み、none は 0、アルファは 0〜1 に収める。ほかの書き方は null。
- まとめの文：2 つの比のまとめの文は、判定の組が同じときに限って同じ。
根拠は docs/tools.md の `src/lib/contrast-ratio.js` の節と、WCAG 2.x の相対輝度とコントラスト比の定義。

oracle は前景・背景の各成分（8 ビットの格子の値、任意の実数、none、半段の境界）とアルファ、書き方
（color(srgb) か rgb()）を生成し、文字列にしてから画面と同じ順に呼ぶ。モデルは docs/tools.md の規則と
WCAG の式で、色・比・表示の範囲を本番コードを使わずに求める。表示は「その値以下で、0.01 未満の差」と
いう関係で確かめるので、切り捨ての実装方法には依存しない。

この oracle が確かめないこと：まとめの文の文面そのもの（判定の組と 1 対 1 であることだけ）。CSS の色の書式の
解釈（src/scripts/contrast.js がブラウザに任せている部分）。判定の境界ちょうどの比は、法則「display and verdicts」を
比を直接与えて確かめる（contrast-ratio/display-and-verdicts-any-ratio）。

gap check で残る変更はない（2026-12-08、npm run test:oracles）。
*/
import fc from 'fast-check';
import { differs, oracleProperty, pass, violation } from '@tanstack/oracles';
import type { Observation, Verdict } from '@tanstack/oracles';
import { contrastRatio, evaluate, formatRatio, isOpaque, isOutOfGamut, parseSRGB, summarize, toHex, toRGB8 } from '../src/lib/contrast-ratio.js';

// ---- 生成する履歴 -----------------------------------------------------------

/** 色の 1 成分：8 ビットの格子、任意の実数、none、半段の境界のどれか。 */
type Channel = { grid: number } | { any: number } | { none: true } | { edge: number };
type Color = { r: Channel; g: Channel; b: Channel; alpha: Channel; legacy: boolean };
type Pair = { fg: Color; bg: Color };

// 8 ビットの半段の境界と、そのすぐ内側・外側。
const EDGES = [-0.5 / 255, 1 + 0.5 / 255, -0.6 / 255, 1 + 0.6 / 255, -0.4 / 255, 1 + 0.4 / 255, 0.04045, 0.5 / 255];

const channelArb: fc.Arbitrary<Channel> = fc.oneof(
  { arbitrary: fc.record({ grid: fc.integer({ min: 0, max: 255 }) }), weight: 4 },
  { arbitrary: fc.record({ any: fc.double({ min: -0.3, max: 1.3, noNaN: true }) }), weight: 2 },
  { arbitrary: fc.record({ none: fc.constant(true as const) }), weight: 1 },
  { arbitrary: fc.record({ edge: fc.constantFrom(...EDGES) }), weight: 1 },
);
const alphaArb: fc.Arbitrary<Channel> = fc.oneof(
  fc.record({ grid: fc.constant(255) }),
  fc.record({ grid: fc.integer({ min: 0, max: 255 }) }),
  fc.record({ any: fc.double({ min: 0, max: 1, noNaN: true }) }),
  fc.record({ none: fc.constant(true as const) }),
);
// 背景は不透明（画面が不透明でない背景を受け付けない）。0.999 は 8 ビットに丸めると 255。
const opaqueAlphaArb: fc.Arbitrary<Channel> = fc.oneof(fc.record({ grid: fc.constant(255) }), fc.record({ any: fc.constantFrom(1, 0.999) }));

const colorArb = (alpha: fc.Arbitrary<Channel>): fc.Arbitrary<Color> =>
  fc.record({ r: channelArb, g: channelArb, b: channelArb, alpha, legacy: fc.boolean() });
const pairArb: fc.Arbitrary<Pair> = fc.record({ fg: colorArb(alphaArb), bg: colorArb(opaqueAlphaArb) });

const valueOf = (c: Channel) => ('grid' in c ? c.grid / 255 : 'any' in c ? c.any : 'edge' in c ? c.edge : 0);
const gray = (n: number, legacy = false): Color => ({ r: { grid: n }, g: { grid: n }, b: { grid: n }, alpha: { grid: 255 }, legacy });

/** rgb() / rgba() で書くか。ブラウザも 8 ビットの格子の色だけをその形で書き出す。 */
const usesLegacy = (c: Color) => c.legacy && [c.r, c.g, c.b].every((p) => 'grid' in p) && !('none' in c.alpha);

/** ブラウザの書き出し方で文字列にする。 */
function serialize(c: Color) {
  const parts = [c.r, c.g, c.b];
  const write = (ch: Channel) => ('none' in ch ? 'none' : String(valueOf(ch)));
  const alpha = valueOf(c.alpha);
  if (usesLegacy(c)) {
    const [r, g, b] = parts.map((p) => String((p as { grid: number }).grid));
    return alpha === 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const rgb = parts.map(write).join(' ');
  return alpha === 1 && !('none' in c.alpha) ? `color(srgb ${rgb})` : `color(srgb ${rgb} / ${write(c.alpha)})`;
}

// ---- モデル（本番コードを使わない） ---------------------------------------

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const to8 = (v: number) => Math.round(clamp01(v) * 255);

/** 描かれる色（docs/tools.md：clamps out-of-gamut values and rounds to 8 bits / composited with 8-bit channels and an 8-bit alpha）。 */
function paint({ fg, bg }: Pair) {
  const a8 = Math.round(clamp01(valueOf(fg.alpha)) * 255) / 255;
  const back = [bg.r, bg.g, bg.b].map((c) => to8(valueOf(c)));
  const front = [fg.r, fg.g, fg.b].map((c, i) => Math.round(to8(valueOf(c)) * a8 + back[i] * (1 - a8)));
  return { front, back };
}

const hexOf = (rgb: number[]) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/** WCAG 2.x の相対輝度とコントラスト比。 */
function wcagRatio(x: number[], y: number[]) {
  const luminance = (rgb: number[]) => {
    const [r, g, b] = rgb.map((v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const lx = luminance(x);
  const ly = luminance(y);
  return (Math.max(lx, ly) + 0.05) / (Math.min(lx, ly) + 0.05);
}

const CRITERIA_RATIOS: Record<string, number> = { 'text-aa': 4.5, 'text-aaa': 7, 'large-aa': 3, 'large-aaa': 4.5, 'ui-aa': 3 };

// ---- ドライバー（画面と同じ順に呼ぶ） -------------------------------------

type Shown = {
  front: string;
  back: string;
  translucentNote: boolean;
  gamutNote: boolean;
  ratio: number;
  reversed: number;
  formatted: string;
  passes: Record<string, boolean>;
  summary: string;
};

function show(pair: Pair): Shown | { error: string } {
  try {
    const fg = parseSRGB(serialize(pair.fg));
    const bg = parseSRGB(serialize(pair.bg));
    if (!fg || !bg) return { error: 'parseSRGB returned null' };
    const back = toRGB8(bg);
    const front = toRGB8(fg, bg);
    const ratio: number = contrastRatio(front, back);
    return {
      front: toHex(front),
      back: toHex(back),
      translucentNote: !isOpaque(fg),
      gamutNote: isOutOfGamut(fg) || isOutOfGamut(bg),
      ratio,
      reversed: contrastRatio(back, front),
      formatted: formatRatio(ratio),
      passes: { ...evaluate(ratio) },
      summary: summarize(ratio),
    };
  } catch (error) {
    return { error: String(error) };
  }
}

const shownOf = (observations: ReadonlyArray<Observation>) => observations.find((o) => o.checkpoint === 'shown')?.value as Shown | { error: string } | undefined;

// 範囲外の規則（Decision by hiz8, 2026-12-08）：8 ビットに丸めた値が 0〜255 に収まらない成分がある。
const roundsOutside = (c: Color) => [c.r, c.g, c.b].some((ch) => {
  const n = Math.round(valueOf(ch) * 255);
  return n < 0 || n > 255;
});

const SHOWN_HISTORIES = {
  arbitrary: pairArb,
  runs: 200,
  fixedSeeds: [1],
};

// ---- 法則 1：描かれる色 -----------------------------------------------------

oracleProperty({
  id: 'contrast-ratio/painted-colors',
  law: {
    statement:
      'ブラウザが書き出したどの前景と不透明な背景についても、背景は各成分を 0〜1 に収めて 8 ビットに丸めた色、前景は成分ごとに round(前景8 × a8 + 背景8 × (1 − a8))（a8 はアルファを 8 ビットに丸めたもの）で、どちらも toHex で小文字の #rrggbb になる。半透明の注記は a8 < 1 のとき、範囲外の注記はどれかの成分を 8 ビットに丸めた値 round(成分 × 255) が 0〜255 を外れたときに限って出る。',
    authority:
      'docs/tools.md「src/lib/contrast-ratio.js」の節（clamps out-of-gamut values and rounds to 8 bits / composited over the background with 8-bit channels and an 8-bit alpha (as painted)）と、src/lib/contrast-ratio.js の isOutOfGamut の JSDoc（8 ビットに丸めると変わらない程度の誤差は範囲内）。Decision by hiz8 (GitHub hiz8), 2026-12-08: 8 ビットに丸めた値が 0〜255 を外れたら範囲外（1 + 0.5/255 は範囲外、−0.5/255 は範囲内）。',
    limits: '背景のアルファは 1 と 0.999（8 ビットで 255）だけ。不透明でない背景は画面が受け付けない。',
  },
  histories: {
    ...SHOWN_HISTORIES,
    states: ['translucent foreground', 'out of gamut', 'exactly half a step outside'],
    constructed: [
      { name: 'half-transparent', enters: ['translucent foreground'], build: (g): Pair => ({ ...g, fg: { ...g.fg, alpha: { any: 0.5 } } }) },
      { name: 'beyond white', enters: ['out of gamut'], build: (g): Pair => ({ ...g, fg: { ...g.fg, r: { any: 1.2 } } }) },
      { name: 'half step above white', enters: ['out of gamut', 'exactly half a step outside'], build: (g): Pair => ({ ...g, bg: { ...g.bg, g: { edge: 1 + 0.5 / 255 } } }) },
      {
        name: 'half step below black',
        enters: ['exactly half a step outside'],
        build: (g): Pair => ({ fg: { ...g.fg, r: { edge: -0.5 / 255 }, g: { grid: 0 }, b: { grid: 0 } }, bg: { ...g.bg, r: { grid: 255 }, g: { grid: 255 }, b: { grid: 255 } } }),
      },
    ],
  },
  model: (pair) => {
    const { front, back } = paint(pair);
    return {
      front: hexOf(front),
      back: hexOf(back),
      translucentNote: Math.round(clamp01(valueOf(pair.fg.alpha)) * 255) < 255,
      gamutNote: roundsOutside(pair.fg) || roundsOutside(pair.bg),
    };
  },
  reached: (pair, _trace, expected) => {
    const states: string[] = [];
    if (expected.translucentNote) states.push('translucent foreground');
    if (expected.gamutNote) states.push('out of gamut');
    if ([pair.fg, pair.bg].some((c) => [c.r, c.g, c.b].some((ch) => 'edge' in ch && (ch.edge === -0.5 / 255 || ch.edge === 1 + 0.5 / 255)))) states.push('exactly half a step outside');
    return states;
  },
  driver: (pair, observe) => {
    observe('shown', show(pair));
  },
  check: (_pair, observations, expected): Verdict => {
    const shown = shownOf(observations);
    if (!shown || 'error' in shown) return violation('shown', 'the result could not be computed', 'painted colors', { actual: shown, expected });
    return differs('shown', 'painted colors', { front: shown.front, back: shown.back, translucentNote: shown.translucentNote, gamutNote: shown.gamutNote }, expected) ?? pass;
  },
  calibrations: [
    {
      name: 'composited with the unrounded alpha',
      law: 'painted colors',
      history: { constructed: 'half-transparent' },
      corrupt: (trace, pair) =>
        trace.map((o) => {
          if (o.checkpoint !== 'shown') return o;
          const back = [pair.bg.r, pair.bg.g, pair.bg.b].map((c) => to8(valueOf(c)));
          // 0.5 をそのまま使うと、128/255 で重ねたときと 1 段階ずれる成分が出る。黒を白に重ねた場合で確かめる。
          const front = [pair.fg.r, pair.fg.g, pair.fg.b].map((c, i) => Math.round(to8(valueOf(c)) * 0.5 + back[i] * 0.5));
          const shown = o.value as Shown;
          const alt = hexOf(front) === shown.front ? hexOf(front.map((v) => (v + 1) % 256)) : hexOf(front);
          return { ...o, value: { ...shown, front: alt } };
        }),
    },
    {
      name: 'half a step above white counted as in range',
      law: 'painted colors',
      history: { constructed: 'half step above white' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'shown' ? { ...o, value: { ...(o.value as Shown), gamutNote: false } } : o)),
    },
  ],
  owns: ['src/lib/contrast-ratio.js#parseSRGB', 'src/lib/contrast-ratio.js#toRGB8', 'src/lib/contrast-ratio.js#toHex', 'src/lib/contrast-ratio.js#isOpaque', 'src/lib/contrast-ratio.js#isOutOfGamut'],
});

// ---- 法則 2：比 ---------------------------------------------------------------

oracleProperty({
  id: 'contrast-ratio/wcag-ratio',
  law: {
    statement:
      '描かれる 2 色のどの組についても、contrastRatio は WCAG 2.x の (明るい方の相対輝度 + 0.05) / (暗い方の相対輝度 + 0.05) で（相対輝度は 0.04045 のしきい値で線形化した成分の 0.2126・0.7152・0.0722 の重み付き和）、引数の順序によらない。',
    authority: 'WCAG 2.x の「relative luminance」と「contrast ratio」の定義。docs/tools.md「src/lib/contrast-ratio.js」の節（Relative luminance uses the 0.04045 threshold）。',
    limits: '浮動小数点の誤差として、相対誤差 1e-12 までの違いは許す。',
  },
  histories: {
    ...SHOWN_HISTORIES,
    states: ['same color', 'black and white', 'near the linear threshold'],
    constructed: [
      { name: 'same gray', enters: ['same color'], build: (g): Pair => ({ fg: gray(118), bg: { ...gray(118), legacy: g.bg.legacy } }) },
      { name: 'black on white', enters: ['black and white'], build: (g): Pair => ({ fg: { ...gray(0), legacy: g.fg.legacy }, bg: gray(255) }) },
      // 0.04045 × 255 = 10.31…：成分 10 は線形部分、11 はべき乗の部分。
      { name: 'threshold grays', enters: ['near the linear threshold'], build: (g): Pair => ({ fg: { ...gray(10), legacy: g.fg.legacy }, bg: gray(11) }) },
    ],
  },
  model: (pair) => {
    const { front, back } = paint(pair);
    return { ratio: wcagRatio(front, back), front, back };
  },
  reached: (_pair, _trace, expected) => {
    const states: string[] = [];
    if (hexOf(expected.front) === hexOf(expected.back)) states.push('same color');
    if (Math.abs(expected.ratio - 21) < 1e-9) states.push('black and white');
    if ([...expected.front, ...expected.back].some((v) => v === 10 || v === 11)) states.push('near the linear threshold');
    return states;
  },
  driver: (pair, observe) => {
    observe('shown', show(pair));
  },
  check: (_pair, observations, expected): Verdict => {
    const shown = shownOf(observations);
    if (!shown || 'error' in shown) return violation('shown', 'the result could not be computed', 'wcag ratio', { actual: shown, expected: expected.ratio });
    const close = (x: number) => Math.abs(x - expected.ratio) <= 1e-12 * expected.ratio;
    if (!close(shown.ratio)) return violation('shown', 'the ratio differs from the WCAG 2.x formula', 'wcag ratio', { actual: shown.ratio, expected: expected.ratio });
    if (!close(shown.reversed)) return violation('shown', 'the ratio depends on the argument order', 'wcag ratio', { actual: shown.reversed, expected: expected.ratio });
    return pass;
  },
  calibrations: [
    {
      name: 'luminance without linearization',
      law: 'wcag ratio',
      history: { constructed: 'threshold grays' },
      driver: (pair, observe) => {
        const { front, back } = paint(pair);
        const l = (rgb: number[]) => (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
        const ratio = (Math.max(l(front), l(back)) + 0.05) / (Math.min(l(front), l(back)) + 0.05);
        observe('shown', { ...(show(pair) as Shown), ratio, reversed: ratio });
      },
    },
  ],
  owns: ['src/lib/contrast-ratio.js#contrastRatio'],
});

// ---- 法則 3：表示と判定 -------------------------------------------------------

/** 表示と判定の check：比を小数第 2 位で切り捨てた表示（境界の 1e-9 以内は上の値でもよい）と、表示に従う判定。 */
function judgeShown(formatted: string, passes: Record<string, boolean>, ratio: number): Verdict {
  const match = /^(\d+)\.(\d\d):1$/.exec(formatted);
  if (!match) return violation('shown', 'the ratio is not shown as d.dd:1', 'display and verdicts', { actual: formatted, expected: 'd.dd:1' });
  const hundredths = Number(match[1]) * 100 + Number(match[2]);
  const scaled = ratio * 100;
  if (hundredths !== Math.floor(scaled) && hundredths !== Math.floor(scaled + 1e-7)) {
    return violation('shown', 'the shown ratio is not the ratio truncated to two decimals', 'display and verdicts', { actual: formatted, expected: `floor(${ratio} × 100) / 100` });
  }
  const expectedPasses = Object.fromEntries(Object.entries(CRITERIA_RATIOS).map(([id, required]) => [id, hundredths >= Math.round(required * 100)]));
  return differs('shown', 'display and verdicts', passes, expectedPasses, 'a verdict disagrees with the shown ratio') ?? pass;
}

/** 灰色 117 と 2 は 4.5030…（4.50:1）、116 と 0 は 4.4929…（4.49:1）。7 と 3 の両側も同じように選んだ組。 */
const THRESHOLD_PAIRS: Record<string, [number, number]> = { '4.50': [117, 2], '4.49': [116, 0], '7.00': [161, 22], '6.99': [154, 11], '3.00': [90, 2], '2.99': [89, 0] };

oracleProperty({
  id: 'contrast-ratio/display-and-verdicts',
  law: {
    statement:
      'どの比についても、formatRatio は「比を小数第 2 位で切り捨てた値（小数 2 桁）:1」を返し、evaluate の各基準（text-aa 4.5、text-aaa 7、large-aa 3、large-aaa 4.5、ui-aa 3）は、表示した値がその比以上のときに限って適合（true）になる。',
    authority:
      'docs/tools.md「src/lib/contrast-ratio.js」の節（The ratio is shown truncated to two decimals (4.499 → 4.49:1), never rounded up into a pass / Criteria: text AA 4.5 / AAA 7, large text AA 3 / AAA 4.5, UI components and graphics AA 3）。',
    limits: '切り捨ての境界のすぐ下（1e-9 以内）は、浮動小数点の誤差を吸収するため上の値として扱うことが許される。',
  },
  histories: {
    ...SHOWN_HISTORIES,
    states: ['shown just at 4.50', 'shown just below 4.50', 'shown just at 7.00', 'shown just below 7.00', 'shown just at 3.00', 'shown just below 3.00'],
    constructed: (
      [
        ['4.50', 'shown just at 4.50'],
        ['4.49', 'shown just below 4.50'],
        ['7.00', 'shown just at 7.00'],
        ['6.99', 'shown just below 7.00'],
        ['3.00', 'shown just at 3.00'],
        ['2.99', 'shown just below 3.00'],
      ] as const
    ).map(([shown, state]) => {
      const [light, dark] = THRESHOLD_PAIRS[shown];
      return { name: `shown ${shown}`, enters: [state], build: (g: Pair): Pair => ({ fg: { ...gray(light), legacy: g.fg.legacy }, bg: gray(dark) }) };
    }),
  },
  model: (pair) => {
    const { front, back } = paint(pair);
    return wcagRatio(front, back);
  },
  reached: (_pair, _trace, ratio) => {
    const states: string[] = [];
    for (const [at, below] of [['4.50', '4.49'], ['7.00', '6.99'], ['3.00', '2.99']]) {
      const shown = Math.floor(ratio * 100 + 1e-7) / 100;
      if (shown.toFixed(2) === at) states.push(`shown just at ${at}`);
      if (shown.toFixed(2) === below) states.push(`shown just below ${at}`);
    }
    return states;
  },
  driver: (pair, observe) => {
    observe('shown', show(pair));
  },
  check: (_pair, observations, ratio): Verdict => {
    const shown = shownOf(observations);
    if (!shown || 'error' in shown) return violation('shown', 'the result could not be computed', 'display and verdicts', { actual: shown, expected: ratio });
    return judgeShown(shown.formatted, shown.passes, ratio);
  },
  calibrations: [
    {
      name: 'rounded up into a pass',
      law: 'display and verdicts',
      history: { constructed: 'shown 4.49' },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === 'shown' ? { ...o, value: { ...(o.value as Shown), formatted: `${(Math.ceil((o.value as Shown).ratio * 100) / 100).toFixed(2)}:1` } } : o)),
    },
    {
      name: 'passes AA on the unshown ratio',
      law: 'display and verdicts',
      difference: 'disagrees',
      history: { constructed: 'shown 4.49' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'shown' ? { ...o, value: { ...(o.value as Shown), passes: { ...(o.value as Shown).passes, 'text-aa': true, 'large-aaa': true } } } : o)),
    },
  ],
  owns: ['src/lib/contrast-ratio.js#formatRatio', 'src/lib/contrast-ratio.js#evaluate'],
});

// 同じ法則を、比を直接与えて確かめる（formatRatio と evaluate は公開関数で、8 ビットの色の組からは作れない比も受け取る）。
type RatioHistory = { base: number; delta: number };
const THRESHOLDS = [3, 4.5, 7];

oracleProperty({
  id: 'contrast-ratio/display-and-verdicts-any-ratio',
  law: {
    statement:
      'どの比（1 以上 21 以下と、しきい値のごく近く）についても、formatRatio は「比を小数第 2 位で切り捨てた値（小数 2 桁）:1」を返し、evaluate の各基準（text-aa 4.5、text-aaa 7、large-aa 3、large-aaa 4.5、ui-aa 3）は、表示した値がその比以上のときに限って適合（true）になる。',
    authority:
      'docs/tools.md「src/lib/contrast-ratio.js」の節（The ratio is shown truncated to two decimals (4.499 → 4.49:1), never rounded up into a pass / Criteria: text AA 4.5 / AAA 7, large text AA 3 / AAA 4.5, UI components and graphics AA 3）と、tests/unit/contrast-ratio.test.mjs（evaluate(4.5 - 1e-12) のような値）。',
    limits: '切り捨ての境界のすぐ下（1e-9 以内）は、浮動小数点の誤差を吸収するため上の値として扱うことが許される。',
  },
  histories: {
    arbitrary: fc.record({
      base: fc.oneof(fc.double({ min: 1, max: 21, noNaN: true }), fc.constantFrom(1, 3, 4.5, 7, 21, 2.99, 4.49, 6.99, 4.51)),
      delta: fc.constantFrom(0, -1e-6, -1e-9, -1e-12, 1e-12, 1e-9, 1e-6),
    }),
    runs: 300,
    fixedSeeds: [1],
    states: ['exactly at a threshold', 'within 1e-9 below a threshold', 'just past the tolerance below a threshold'],
    constructed: [
      { name: 'at 4.5', enters: ['exactly at a threshold'], build: (): RatioHistory => ({ base: 4.5, delta: 0 }) },
      { name: '1e-9 below 4.5', enters: ['within 1e-9 below a threshold'], build: (): RatioHistory => ({ base: 4.5, delta: -1e-9 }) },
      { name: '1e-9 below 7', enters: ['within 1e-9 below a threshold'], build: (): RatioHistory => ({ base: 7, delta: -1e-9 }) },
      { name: '1e-9 below 3', enters: ['within 1e-9 below a threshold'], build: (): RatioHistory => ({ base: 3, delta: -1e-9 }) },
      { name: '1e-6 below 4.5', enters: ['just past the tolerance below a threshold'], build: (): RatioHistory => ({ base: 4.5, delta: -1e-6 }) },
    ],
  },
  resolve: ({ base, delta }: RatioHistory) => base + delta,
  model: (ratio) => ratio,
  reached: (ratio) => {
    const states: string[] = [];
    if (THRESHOLDS.includes(ratio)) states.push('exactly at a threshold');
    if (THRESHOLDS.some((t) => ratio < t && t - ratio <= 1.0000001e-9)) states.push('within 1e-9 below a threshold');
    if (THRESHOLDS.some((t) => t - ratio > 1e-8 && t - ratio < 1e-5)) states.push('just past the tolerance below a threshold');
    return states;
  },
  driver: (ratio, observe) => {
    try {
      observe('shown', { formatted: formatRatio(ratio), passes: evaluate(ratio) });
    } catch (error) {
      observe('shown', { error: String(error) });
    }
  },
  check: (_ratio, observations, ratio): Verdict => {
    const shown = observations.find((o) => o.checkpoint === 'shown')?.value as { formatted: string; passes: Record<string, boolean>; error?: string } | undefined;
    if (!shown || shown.error !== undefined) return violation('shown', 'the result could not be computed', 'display and verdicts', { actual: shown, expected: ratio });
    return judgeShown(shown.formatted, shown.passes, ratio);
  },
  calibrations: [
    {
      name: 'shows 4.50 but fails AA',
      law: 'display and verdicts',
      difference: 'disagrees',
      history: { constructed: '1e-9 below 4.5' },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== 'shown') return o;
          const v = o.value as { formatted: string; passes: Record<string, boolean> };
          return { ...o, value: { ...v, passes: { ...v.passes, 'text-aa': false, 'large-aaa': false } } };
        }),
    },
  ],
  owns: ['src/lib/contrast-ratio.js#formatRatio', 'src/lib/contrast-ratio.js#evaluate'],
});

// ---- 法則 4：読み取り ---------------------------------------------------------

type ParseHistory = { color: Color; spelling: 'as is' | 'upper' | 'spaced' | 'other format'; other: string };
const OTHER_FORMATS = ['color(display-p3 1 0 0)', 'rgb(255 255 255)', 'hsl(0 0% 0%)', 'color(srgb 1 1)', 'color(srgb 1 1 1 / 50%)', 'red', '', 'color(srgb 1 1 1) x', 'rgb(1, 2)'];

oracleProperty({
  id: 'contrast-ratio/parse-serialization',
  law: {
    statement:
      'color(srgb r g b)、color(srgb r g b / a)、rgb(r, g, b)、rgba(r, g, b, a) のどの書き出し（大文字小文字と、区切りの前後の空白は問わない）についても、parseSRGB は書かれた数をそのまま（rgb() と rgba() の r, g, b は 255 で割って）返し、none は 0、アルファは 0〜1 に収め、アルファがなければ 1 とする。それ以外の書き方には null を返す。',
    authority: 'docs/tools.md「src/lib/contrast-ratio.js」の節（Reads the browser\'s sRGB serialization (color(srgb r g b / a), or legacy rgb()/rgba(); a missing none component counts as 0)）と、parseSRGB の JSDoc。',
    limits: 'ほかの書き方は代表的なものだけを試す（ブラウザは color-mix(in srgb, …) の結果を上の書き方でしか書き出さない）。',
  },
  histories: {
    arbitrary: fc.record({
      color: colorArb(alphaArb),
      spelling: fc.constantFrom('as is' as const, 'upper' as const, 'spaced' as const, 'other format' as const),
      other: fc.constantFrom(...OTHER_FORMATS),
    }),
    runs: 200,
    fixedSeeds: [1],
    states: ['none component', 'legacy rgba', 'not a serialization'],
    constructed: [
      { name: 'none green', enters: ['none component'], build: (g): ParseHistory => ({ ...g, spelling: 'as is', color: { ...g.color, legacy: false, g: { none: true } } }) },
      {
        name: 'rgba',
        enters: ['legacy rgba'],
        build: (g): ParseHistory => ({ ...g, spelling: 'as is', color: { r: { grid: 1 }, g: { grid: 2 }, b: { grid: 3 }, alpha: { any: 0.5 }, legacy: true } }),
      },
      { name: 'display-p3', enters: ['not a serialization'], build: (g): ParseHistory => ({ ...g, spelling: 'other format', other: 'color(display-p3 1 0 0)' }) },
    ],
  },
  resolve: (h: ParseHistory) => {
    const base = serialize(h.color);
    const text =
      h.spelling === 'upper'
        ? base.toUpperCase()
        : h.spelling === 'spaced'
          ? ` ${base.replace('(', '( ').replace(/\)$/, ' )').replaceAll(', ', ' , ').replace(' / ', '/')} `
          : h.spelling === 'other format'
            ? h.other
            : base;
    return { h, text };
  },
  model: ({ h }) => {
    if (h.spelling === 'other format') return null;
    const c = h.color;
    // 書かれた数（String で書いたもの。-0 は "0" と書かれる）を読む。rgb() / rgba() は 0〜255 で書かれるので 255 で割る。
    const written = (ch: Channel) => Number(String(valueOf(ch)));
    const read = (ch: Channel) => ('none' in ch ? 0 : 'grid' in ch && usesLegacy(c) ? ch.grid / 255 : written(ch));
    return { r: read(c.r), g: read(c.g), b: read(c.b), alpha: 'none' in c.alpha ? 0 : clamp01(written(c.alpha)) };
  },
  reached: ({ h, text }) => {
    const states: string[] = [];
    if (h.spelling !== 'other format' && /none/i.test(text)) states.push('none component');
    if (h.spelling !== 'other format' && /^\s*rgba\(/i.test(text)) states.push('legacy rgba');
    if (h.spelling === 'other format') states.push('not a serialization');
    return states;
  },
  driver: ({ text }, observe) => {
    try {
      const color = parseSRGB(text);
      observe('parsed', color === null ? null : { r: color.r, g: color.g, b: color.b, alpha: color.alpha });
    } catch (error) {
      observe('parsed', { error: String(error) });
    }
  },
  check: (_plan, observations, expected): Verdict =>
    differs('parsed', 'parse serialization', observations.find((o) => o.checkpoint === 'parsed')?.value, expected) ?? pass,
  calibrations: [
    {
      name: 'none read as NaN',
      law: 'parse serialization',
      history: { constructed: 'none green' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'parsed' ? { ...o, value: { ...(o.value as object), g: Number.NaN } } : o)),
    },
  ],
  owns: ['src/lib/contrast-ratio.js#parseSRGB'],
});

// ---- 法則 5：まとめの文 -------------------------------------------------------

oracleProperty({
  id: 'contrast-ratio/summary-follows-verdicts',
  law: {
    statement: 'どの 2 つの比についても、summarize は空でない文を返し、その文が同じになるのは evaluate の判定の組が同じときに限る。',
    authority: 'Decision by hiz8 (GitHub hiz8), 2026-12-08: まとめの文は判定の組が同じときに限って同じ文になる（判定の違いは文の違いとして読み手に伝わる）。src/lib/contrast-ratio.js の summarize の JSDoc（判定のまとめの一文）と、docs/tools.md の基準の一覧。',
    limits: '文面そのものは確かめない（レビューで変わりうる）。',
  },
  histories: {
    arbitrary: fc.record({ first: pairArb, second: pairArb }),
    runs: 200,
    fixedSeeds: [1],
    states: ['same verdicts', 'different verdicts'],
    constructed: [
      { name: 'both pass everything', enters: ['same verdicts'], build: () => ({ first: { fg: gray(0), bg: gray(255) }, second: { fg: gray(255), bg: gray(0) } }) },
      { name: 'either side of AA', enters: ['different verdicts'], build: () => ({ first: { fg: gray(117), bg: gray(2) }, second: { fg: gray(116), bg: gray(0) } }) },
    ],
  },
  model: ({ first, second }) => {
    const verdicts = (pair: Pair) => {
      const { front, back } = paint(pair);
      const hundredths = Math.floor(wcagRatio(front, back) * 100 + 1e-7);
      return Object.values(CRITERIA_RATIOS).map((required) => hundredths >= Math.round(required * 100)).join();
    };
    return { sameVerdicts: verdicts(first) === verdicts(second) };
  },
  reached: (_plan, _trace, expected) => [expected.sameVerdicts ? 'same verdicts' : 'different verdicts'],
  driver: ({ first, second }, observe) => {
    const a = show(first);
    const b = show(second);
    observe('summaries', { first: 'error' in a ? a.error : a.summary, second: 'error' in b ? b.error : b.summary });
  },
  check: (_plan, observations, expected): Verdict => {
    const s = observations.find((o) => o.checkpoint === 'summaries')?.value as { first: unknown; second: unknown };
    if (![s.first, s.second].every((t) => typeof t === 'string' && t.length > 0)) {
      return violation('summaries', 'a summary is not a non-empty sentence', 'summary follows verdicts', { actual: s, expected: 'two non-empty strings' });
    }
    return differs('summaries', 'summary follows verdicts', s.first === s.second, expected.sameVerdicts, 'the summaries are the same exactly when the verdicts are not, or the reverse') ?? pass;
  },
  calibrations: [
    {
      name: 'one summary for every result',
      law: 'summary follows verdicts',
      history: { constructed: 'either side of AA' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'summaries' ? { ...o, value: { first: 'x', second: 'x' } } : o)),
    },
  ],
  owns: ['src/lib/contrast-ratio.js#summarize'],
});

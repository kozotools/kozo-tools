// WCAG 2.x のコントラスト比の計算と判定（DOM を使わない。tests/unit/contrast-ratio.test.mjs で Node の Vitest から単体テストする）。
//
// 色の書式の解釈はブラウザに任せる（src/scripts/contrast.js）。ここでは、ブラウザが sRGB に変換して書き出した
// `color(srgb r g b / a)` または `rgb()` / `rgba()` を読み、8 ビットの sRGB にそろえてから計算する。

/**
 * @typedef {{ r: number, g: number, b: number, alpha: number }} SRGBColor
 *   sRGB の色。r, g, b は 0〜1（範囲外の色では 0 未満や 1 超もある）、alpha は 0〜1。
 * @typedef {{ r: number, g: number, b: number }} RGB8 8 ビットの sRGB（0〜255 の整数）。
 */

/**
 * 判定する達成基準。ratio はその基準に必要な最小のコントラスト比。
 * 対象（通常の文字 / 大きな文字 / UI 部品・図形）、レベル、達成基準の番号は src/pages/contrast.astro の表と注記に書く。
 * text: 1.4.3 AA / 1.4.6 AAA、large: 1.4.3 AA / 1.4.6 AAA、ui: 1.4.11 AA。
 */
export const CRITERIA = [
    { id: 'text-aa', ratio: 4.5 },
    { id: 'text-aaa', ratio: 7 },
    { id: 'large-aa', ratio: 3 },
    { id: 'large-aaa', ratio: 4.5 },
    { id: 'ui-aa', ratio: 3 },
];

// 8 ビットの色から求めた比は、基準ちょうどの値でも浮動小数点の誤差でわずかに下回ることがある。
// それを不適合にしないための許容幅（8 ビットの色どうしで生じる比の差より十分小さい）。
const EPSILON = 1e-9;

// 欠けた成分（none）は、CSS が変換や描画のときにするのと同じく 0 として扱う。
const NUMBER = String.raw`[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|none`;
const SRGB_FUNCTION = new RegExp(
    String.raw`^color\(\s*srgb\s+(${NUMBER})\s+(${NUMBER})\s+(${NUMBER})\s*(?:/\s*(${NUMBER})\s*)?\)$`,
    'i',
);
const RGB_FUNCTION = new RegExp(
    String.raw`^rgba?\(\s*(${NUMBER})\s*,\s*(${NUMBER})\s*,\s*(${NUMBER})\s*(?:,\s*(${NUMBER})\s*)?\)$`,
    'i',
);

/**
 * ブラウザが書き出した sRGB の色（算出値）を読む。読めない書式なら null。
 * @param {string} text `color(srgb 0.46 0.46 0.46)`、`color(srgb 0 0 0 / 0.5)`、`rgb(118, 118, 118)`、`rgba(0, 0, 0, 0.5)`
 * @returns {SRGBColor | null}
 */
export function parseSRGB(text) {
    const value = text.trim();
    const srgb = SRGB_FUNCTION.exec(value);
    const legacy = srgb ? null : RGB_FUNCTION.exec(value);
    const match = srgb ?? legacy;
    if (!match) return null;
    const scale = srgb ? 1 : 255;
    const [r, g, b] = match.slice(1, 4).map((n) => toNumber(n) / scale);
    return { r, g, b, alpha: match[4] === undefined ? 1 : clamp(toNumber(match[4])) };
}

/** @param {string} text 数値または none */
function toNumber(text) {
    return text.toLowerCase() === 'none' ? 0 : Number(text);
}

/** @param {number} value */
function clamp(value) {
    return Math.min(1, Math.max(0, value));
}

/**
 * sRGB の範囲外の色か（範囲内に収めて計算する）。8 ビットに丸めた値が 0〜255 に収まる誤差は範囲内とみなす
 * （1 + 0.5/255 は 256 に丸まるので範囲外、−0.5/255 は 0 に丸まるので範囲内）。
 * @param {SRGBColor} color
 */
export function isOutOfGamut(color) {
    return [color.r, color.g, color.b].some((v) => {
        const value = Math.round(v * 255);
        return value < 0 || value > 255;
    });
}

/**
 * 不透明として扱える色か（アルファを 8 ビットに丸めて 255）。
 * @param {SRGBColor} color
 */
export function isOpaque(color) {
    return Math.round(color.alpha * 255) === 255;
}

/**
 * 前景色を背景色に重ねた、8 ビットの色。前景が不透明ならその色そのもの。
 * 範囲外の値は 0〜1 に収める。背景色のアルファは見ない（不透明であることを呼び出し側で確かめる）。
 * @param {SRGBColor} foreground
 * @param {SRGBColor} [background]
 * @returns {RGB8}
 */
export function toRGB8(foreground, background) {
    // 画面に描かれるのと同じく、8 ビットにそろえた色とアルファで重ねる
    // （アルファを丸めないと、50% を 0.5 と書き出すか 128/255 と書き出すかで結果が 1 段階ずれる）。
    const alpha = background ? Math.round(clamp(foreground.alpha) * 255) / 255 : 1;
    const to8 = (value) => Math.round(clamp(value) * 255);
    const channel = (key) => {
        const front = to8(foreground[key]);
        const back = background ? to8(background[key]) : 0;
        return Math.round(front * alpha + back * (1 - alpha));
    };
    return { r: channel('r'), g: channel('g'), b: channel('b') };
}

/**
 * @param {RGB8} color
 * @returns {string} `#rrggbb`
 */
export function toHex({ r, g, b }) {
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * WCAG 2.x の相対輝度。
 * @param {RGB8} color
 * @returns {number} 0（黒）〜 1（白）
 */
export function relativeLuminance({ r, g, b }) {
    // しきい値 0.04045 は 8 ビットで 10.31…（0.04045 × 255）なので、8 ビットの値では 10 以下と同じ。
    const linear = (value) => {
        const c = value / 255;
        return value <= 10 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/**
 * 2 色のコントラスト比（順序は問わない）。
 * @param {RGB8} a
 * @param {RGB8} b
 * @returns {number} 1 〜 21
 */
export function contrastRatio(a, b) {
    const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
    return (light + 0.05) / (dark + 0.05);
}

/**
 * 表示用の比。小数第 2 位までで切り捨てる（4.499 を 4.50 と表示して、適合に見せない）。
 * @param {number} ratio
 * @returns {string} 例: `4.54:1`
 */
export function formatRatio(ratio) {
    return `${(Math.floor(ratio * 100 + EPSILON * 100) / 100).toFixed(2)}:1`;
}

/**
 * 各達成基準を満たすか。
 * @param {number} ratio
 * @returns {Record<string, boolean>} CRITERIA の id → 適合なら true
 */
export function evaluate(ratio) {
    return Object.fromEntries(CRITERIA.map(({ id, ratio: required }) => [id, ratio + EPSILON >= required]));
}

/**
 * 判定のまとめの一文。
 * @param {number} ratio
 */
export function summarize(ratio) {
    const passes = evaluate(ratio);
    if (passes['text-aaa']) return 'すべての基準に適合します。';
    if (passes['text-aa']) return '通常の文字は AA に適合します。AAA に適合するのは大きな文字だけです。';
    if (passes['large-aa']) return '大きな文字と UI 部品・図形だけが AA に適合します。通常の文字は不適合です。';
    return 'どの基準にも適合しません。';
}

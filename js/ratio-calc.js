// RATIO KOZO の計算（DOM を使わない）。黄金比・白銀比で長さを伸ばし、縮め、分ける。
//
// 結果は真の値（無理数）を指定の桁で四捨五入したもの。浮動小数点数で計算すると、入力の 0.1 が
// 正確に表せず、四捨五入の境目のすぐそばで桁を誤るため、入力を 10 進の整数と桁数として読み、
// BigInt の整数平方根で丸める。比はどれも (p + q√s) / t の形の無理数なので、0 より大きい入力の
// 結果が四捨五入の境目ちょうどになることはない。

/** 入力できる数字の最大の個数（整数部と小数部の合計）。 */
export const MAX_DIGITS = 30;
/** 結果の小数点以下の最大の桁数。 */
export const MAX_DECIMALS = 10;

// 各比の値を [p, q, t]（(p + q√s) / t）で表す。r が比のとき、
// long = r（短辺から長辺）、short = 1 / r（長辺から短辺）、
// major = r / (1 + r)、minor = 1 / (1 + r)（全体を r : 1 に分けた大きい方と小さい方）。
const RATIOS = {
    // 黄金比 φ = (1 + √5) / 2。1 / φ = φ − 1、φ / (1 + φ) = 1 / φ、1 / (1 + φ) = 1 / φ² = 2 − φ。
    golden: { s: 5n, long: [1n, 1n, 2n], short: [-1n, 1n, 2n], major: [-1n, 1n, 2n], minor: [3n, -1n, 2n] },
    // 白銀比（大和比）√2。1 / √2 = √2 / 2、√2 / (1 + √2) = 2 − √2、1 / (1 + √2) = √2 − 1。
    silver: { s: 2n, long: [0n, 1n, 1n], short: [0n, 1n, 2n], major: [2n, -1n, 1n], minor: [-1n, 1n, 1n] },
};

/** 結果の種類。 */
export const KINDS = /** @type {const} */ (['long', 'short', 'major', 'minor']);

/**
 * @typedef {{ digits: bigint, scale: number }} Length 長さ digits × 10^−scale
 * @typedef {Record<typeof KINDS[number], string>} Results
 */

/**
 * 入力欄の文字列を長さとして読む。前後の空白を除き、全角の数字と小数点は半角とみなす。
 * 受け付けるのは数字と小数点 1 つまで（`12`、`12.5`、`.5`、`5.`）。符号、指数、桁区切りは受け付けない。
 * @param {string} text
 * @returns {Length | { error: 'empty' | 'invalid' | 'too-long' }}
 */
export function parseLength(text) {
    const value = text.replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).trim();
    if (!value) return { error: 'empty' };
    const match = /^([0-9]*)(?:\.([0-9]*))?$/.exec(value);
    const whole = match?.[1] ?? '';
    const fraction = match?.[2] ?? '';
    const digits = whole + fraction;
    if (!digits) return { error: 'invalid' };
    if (digits.length > MAX_DIGITS) return { error: 'too-long' };
    return { digits: BigInt(digits), scale: fraction.length };
}

/**
 * ⌊√n⌋（n ≥ 0）。
 * @param {bigint} n
 */
function isqrt(n) {
    if (!n) return n;
    // 2^⌈bits / 2⌉ ≥ √n から始めるニュートン法は、単調に減って ⌊√n⌋ で止まる。
    let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
    for (let y = (x + n / x) >> 1n; y < x; y = (x + n / x) >> 1n) x = y;
    return x;
}

/**
 * 長さ × (p + q√s) / t を小数点以下 decimals 桁に四捨五入した文字列。
 * @param {Length} length
 * @param {bigint} s
 * @param {bigint[]} factor [p, q, t]
 * @param {number} decimals
 */
function scaled({ digits, scale }, s, [p, q, t], decimals) {
    // x = n (p + q√s) / d（n = digits × 10^decimals、d = t × 10^scale）として ⌊x + 1/2⌋ を求める。
    // ⌊x + 1/2⌋ = ⌊(a + b√s) / 2d⌋（a = 2np + d、b = 2nq）= ⌊(a + ⌊b√s⌋) / 2d⌋。
    const n = digits * 10n ** BigInt(decimals);
    const d = t * 10n ** BigInt(scale);
    const b = 2n * n * q;
    // ⌊b√s⌋。b√s は b ≠ 0 なら整数にならない（s は平方数でない）ので、負のときは −⌈|b|√s⌉ = −(⌊√(b²s − 1)⌋ + 1)。
    const floor = b < 0n ? -1n - isqrt(b * b * s - 1n) : isqrt(b * b * s);
    const units = ((2n * n * p + d + floor) / (2n * d)).toString().padStart(decimals + 1, '0');
    return decimals ? `${units.slice(0, -decimals)}.${units.slice(-decimals)}` : units;
}

/**
 * 長さを黄金比・白銀比で伸ばし、縮め、分ける。
 * @param {Length} length parseLength の結果
 * @param {number} decimals 小数点以下の桁数（0〜MAX_DECIMALS の整数）
 * @returns {{ golden: Results, silver: Results }}
 */
export function calculate(length, decimals) {
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_DECIMALS) {
        throw new RangeError(`decimals must be an integer from 0 to ${MAX_DECIMALS}`);
    }
    const results = /** @type {{ golden: Results, silver: Results }} */ ({});
    for (const [name, ratio] of Object.entries(RATIOS)) {
        results[name] = Object.fromEntries(KINDS.map((kind) => [kind, scaled(length, ratio.s, ratio[kind], decimals)]));
    }
    return results;
}

// パスワードの生成（DOM を使わないモジュール。Node の単体テストからも読み込む）。
//
// - 乱数は crypto.getRandomValues（暗号論的擬似乱数）だけを使う。Math.random は使わない。
// - 文字は棄却サンプリングで選ぶ。32 ビットの乱数を n で割った余りをそのまま使うと、2^32 が n で
//   割り切れないときに前の方の文字がわずかに出やすくなるため、割り切れる範囲を超えた値は捨てて引き直す。
// - 「選んだ種類をそれぞれ 1 文字以上含める」は、条件を満たすまでパスワード全体を引き直す。
//   決まった位置に各種類を 1 文字ずつ置いてから混ぜる方法と違い、条件を満たすパスワードのどれもが同じ確率で出る。

/** 文字の種類。記号は ASCII の記号 32 文字（空白を除く）。 */
export const CHARSETS = Object.freeze({
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    lower: 'abcdefghijklmnopqrstuvwxyz',
    digits: '0123456789',
    symbols: '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~',
});

/** 「紛らわしい文字を除く」で除く英数字。記号は使う記号の欄で指定する。 */
export const AMBIGUOUS = '0Oo1lI';

export const MIN_LENGTH = 4;
export const MAX_LENGTH = 128;

const RANGE = 2 ** 32;

/** @param {Uint32Array} array */
function defaultFill(array) {
    return globalThis.crypto.getRandomValues(array);
}

/**
 * 0 以上 n 未満の整数を、偏りなく選ぶ。
 * @param {number} n 1 以上 2^32 以下
 * @param {(array: Uint32Array) => void} [fill] 乱数で埋める関数（テスト用に差し替えられる）
 * @returns {number}
 */
export function randomIndex(n, fill = defaultFill) {
    if (!Number.isInteger(n) || n < 1 || n > RANGE) {
        throw new RangeError(`n は 1 以上 2^32 以下の整数にしてください: ${n}`);
    }
    // limit 以上の値を捨てると、残る 0〜limit-1 には 0〜n-1 の余りがちょうど同じ回数ずつ現れる。
    const limit = RANGE - (RANGE % n);
    const buffer = new Uint32Array(1);
    for (;;) {
        fill(buffer);
        if (buffer[0] < limit) return buffer[0] % n;
    }
}

/**
 * 記号の欄の内容から、使う記号を取り出す（重複は 1 つにまとめる）。
 * ASCII の記号以外の文字があれば invalid にその文字を入れて返す。
 * @param {string} text
 * @returns {{ symbols: string[], invalid: string[] }}
 */
export function parseSymbols(text) {
    const symbols = new Set();
    const invalid = new Set();
    for (const char of text) {
        (CHARSETS.symbols.includes(char) ? symbols : invalid).add(char);
    }
    return { symbols: [...symbols], invalid: [...invalid] };
}

/**
 * 選んだ設定から、使う文字の種類ごとの一覧を作る。空になった種類は含めない。
 * @param {{ upper?: boolean, lower?: boolean, digits?: boolean, symbols?: string | null, excludeAmbiguous?: boolean }} options
 *   symbols: 使う記号（null や空文字列なら記号を使わない）
 * @returns {string[][]} 種類ごとの文字の配列（種類どうしで文字は重ならない）
 */
export function buildCharsets({ upper, lower, digits, symbols, excludeAmbiguous }) {
    const pick = (chars) => [...chars].filter((char) => !(excludeAmbiguous && AMBIGUOUS.includes(char)));
    const sets = [];
    if (upper) sets.push(pick(CHARSETS.upper));
    if (lower) sets.push(pick(CHARSETS.lower));
    if (digits) sets.push(pick(CHARSETS.digits));
    if (symbols) sets.push(parseSymbols(symbols).symbols);
    return sets.filter((set) => set.length > 0);
}

/**
 * パスワードを 1 つ作る。
 * @param {string[][]} sets buildCharsets の結果
 * @param {number} length
 * @param {{ requireEach?: boolean, fill?: (array: Uint32Array) => void }} [options]
 *   requireEach: どの種類も 1 文字以上含める
 * @returns {string}
 */
export function generatePassword(sets, length, { requireEach = false, fill = defaultFill } = {}) {
    if (!Number.isInteger(length) || length < 1) {
        throw new RangeError(`長さは 1 以上の整数にしてください: ${length}`);
    }
    if (requireEach && length < sets.length) {
        throw new RangeError(`長さは文字の種類の数（${sets.length}）以上にしてください`);
    }
    // 使う文字がない（sets が空）ときは、randomIndex(0) が RangeError を投げる。
    const alphabet = sets.flat();
    for (;;) {
        const chars = Array.from({ length }, () => alphabet[randomIndex(alphabet.length, fill)]);
        if (!requireEach || sets.every((set) => chars.some((char) => set.includes(char)))) {
            return chars.join('');
        }
    }
}

/**
 * 作りうるパスワードの数（どれも同じ確率で出る）。
 * requireEach のときは包除原理で、どれかの種類を含まないものを除いて数える。
 * @param {string[][]} sets
 * @param {number} length
 * @param {boolean} [requireEach]
 * @returns {bigint}
 */
export function countPasswords(sets, length, requireEach = false) {
    const sizes = sets.map((set) => BigInt(set.length));
    const total = sizes.reduce((sum, size) => sum + size, 0n);
    const n = BigInt(length);
    if (!requireEach) return total ** n;
    let count = 0n;
    // 除く種類の組み合わせ（ビットで表す）ごとに、残りの文字だけで作れる数を足し引きする。
    for (let mask = 0; mask < 1 << sizes.length; mask += 1) {
        let rest = total;
        let removed = 0;
        sizes.forEach((size, i) => {
            if (mask & (1 << i)) {
                rest -= size;
                removed += 1;
            }
        });
        const term = rest ** n;
        count += removed % 2 ? -term : term;
    }
    return count;
}

/**
 * 正の BigInt の 2 を底とする対数。
 * @param {bigint} value
 * @returns {number}
 */
function log2BigInt(value) {
    const bits = value.toString(2).length;
    const shift = Math.max(0, bits - 53);
    const log = shift + Math.log2(Number(value >> BigInt(shift)));
    // 2^bits のすぐ下の数（各種類を含むときに多い）は、浮動小数点で bits に丸まることがある。
    // 実際の log2 は bits 未満なので、切り捨てて bits にならないよう、bits のすぐ下の値にする。
    return log < bits ? log : bits - 2 ** (Math.ceil(Math.log2(bits)) - 53);
}

/**
 * パスワードの強さ（エントロピー、ビット）。作りうるパスワードの数の log2。
 * @param {string[][]} sets
 * @param {number} length
 * @param {boolean} [requireEach]
 * @returns {number}
 */
export function entropyBits(sets, length, requireEach = false) {
    const count = countPasswords(sets, length, requireEach);
    return count > 0n ? log2BigInt(count) : 0;
}

/** 強さの目安（ビット数の下限と名前）。強い順。 */
export const STRENGTHS = Object.freeze([
    { min: 128, label: 'とても強い' },
    { min: 80, label: '強い' },
    { min: 50, label: '普通' },
    { min: 0, label: '弱い' },
]);

/**
 * @param {number} bits
 * @returns {string}
 */
export function strengthLabel(bits) {
    return STRENGTHS.find(({ min }) => bits >= min).label;
}

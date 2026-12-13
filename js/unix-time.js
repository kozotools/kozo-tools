// Timestamp の変換（DOM を使わない）。Unix タイムスタンプと日時を相互に変換する。
//
// - 時刻は 1970-01-01T00:00:00Z からのナノ秒（BigInt）で正確に扱う。浮動小数点数は使わないので、
//   小数のタイムスタンプ（1700000000.123456）も、桁を失わずに日時との間を行き来する。
// - 受け付けるのは 0001〜9999 年の日時（表示するタイムゾーンでの年）と、ナノ秒までの精度。
// - 暦は先発グレゴリオ暦。うるう秒は数えない（Unix 時間の定義どおり）。
// - タイムゾーンは offsetAt(エポックからのミリ秒) → UTC との差（ミリ秒）で表す。
//   夏時間の切り替わりで同じ時刻が 2 回ある日時は早いほう、存在しない日時は切り替わる前の差で読む
//   （ECMAScript の Date や Temporal の 'compatible' と同じ）。

/** 扱える年の範囲。 */
export const MIN_YEAR = 1;
export const MAX_YEAR = 9999;

/** 単位ごとの、ナノ秒での小数点以下の桁数。 */
const UNIT_DIGITS = { s: 9, ms: 6 };
/** 単位。 */
export const UNITS = /** @type {const} */ (['s', 'ms']);

const NS_PER_MS = 1_000_000n;
const MS_PER_DAY = 86_400_000;
// 0001〜9999 年の時刻はどのタイムゾーンでも |ns| < 10^21（約 31,700 年）。これを超える数は年を求めるまでもなく範囲外。
const NS_LIMIT = 10n ** 21n;

/**
 * @typedef {{ offsetAt: (epochMs: number) => number }} Zone
 * @typedef {'empty' | 'invalid' | 'precision' | 'range'} TimestampError
 * @typedef {'empty' | 'invalid' | 'date' | 'precision' | 'range'} DateTimeError
 */

/** UTC。 */
export const UTC = /** @type {Zone} */ ({ offsetAt: () => 0 });

/** この環境（ブラウザなら端末）のタイムゾーン。 */
export const LOCAL = /** @type {Zone} */ ({
    offsetAt(epochMs) {
        const local = new Date(epochMs);
        return (
            utcMs(
                local.getFullYear(),
                local.getMonth() + 1,
                local.getDate(),
                local.getHours(),
                local.getMinutes(),
                local.getSeconds(),
                local.getMilliseconds(),
            ) - epochMs
        );
    },
});

/**
 * 日時の各部分を UTC として読んだエポックからのミリ秒。Date.UTC と違い、0〜99 年を 1900 年代にしない。
 * 範囲外の値（13 月、32 日など）は繰り上がる。
 */
function utcMs(year, month, day, hour, minute, second, ms) {
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    date.setUTCHours(hour, minute, second, ms);
    return date.getTime();
}

/** ⌊a / b⌋（b > 0）。 */
const floorDiv = (a, b) => (a % b < 0n ? a / b - 1n : a / b);

/** 全角の数字・記号を半角に、マイナス記号（U+2212）を - にして、前後の空白を除く。 */
const normalize = (text) => text.normalize('NFKC').replace(/\u2212/g, '-').trim();

/**
 * タイムスタンプの文字列を読む。符号（- または +）、数字、小数点 1 つまで（`1700000000`、`-1.5`、`.5`）。
 * 全角の数字と記号も受け付け、前後の空白は無視する。指数と桁区切りは受け付けない。
 * @param {string} text
 * @param {typeof UNITS[number]} unit
 * @returns {{ ns: bigint } | { error: TimestampError }}
 */
export function parseTimestamp(text, unit) {
    const digits = UNIT_DIGITS[unit];
    if (digits === undefined) throw new RangeError(`unknown unit: ${unit}`);
    const value = normalize(text);
    if (!value) return { error: 'empty' };
    const match = /^([+-]?)([0-9]*)(?:\.([0-9]*))?$/.exec(value);
    if (!match || !(match[2] || match[3])) return { error: 'invalid' };
    const whole = match[2].replace(/^0+/, '');
    const fraction = (match[3] ?? '').replace(/0+$/, '');
    if (fraction.length > digits) return { error: 'precision' };
    if (whole.length > 21 + digits) return { error: 'range' };
    // 小数点以下を digits 桁にそろえると、ちょうどナノ秒の数になる。
    const ns = BigInt(`${match[1] === '-' ? '-' : ''}${whole || '0'}${fraction.padEnd(digits, '0')}`);
    return ns <= -NS_LIMIT || ns >= NS_LIMIT ? { error: 'range' } : { ns };
}

/** 単位を見分ける、整数部の桁数の上限（先頭の 0 は数えない）。11 桁までは秒、14 桁まではミリ秒。 */
export const SECONDS_MAX_DIGITS = 11;
export const MILLISECONDS_MAX_DIGITS = 14;

/**
 * タイムスタンプの単位を、整数部の桁数から見分ける（秒は 5138 年まで 11 桁、ミリ秒は 1973〜5138 年が 12〜14 桁）。
 * 数として読めない文字列は null（単位を決めず、parseTimestamp にエラーを任せる）。15 桁以上は 'unknown'。
 * @param {string} text
 * @returns {typeof UNITS[number] | 'unknown' | null}
 */
export function detectUnit(text) {
    const match = /^[+-]?([0-9]*)(?:\.[0-9]*)?$/.exec(normalize(text));
    if (!match) return null;
    const digits = match[1].replace(/^0+/, '').length;
    if (digits <= SECONDS_MAX_DIGITS) return 's';
    return digits <= MILLISECONDS_MAX_DIGITS ? 'ms' : 'unknown';
}

/**
 * 時刻をタイムスタンプの文字列にする。小数点以下は必要な桁だけ書く（末尾の 0 は書かない）。
 * @param {bigint} ns
 * @param {typeof UNITS[number]} unit
 */
export function formatTimestamp(ns, unit) {
    const digits = UNIT_DIGITS[unit];
    if (digits === undefined) throw new RangeError(`unknown unit: ${unit}`);
    const scale = 10n ** BigInt(digits);
    // ナノ秒は、単位の小数点以下 digits 桁でちょうど表せる。
    const abs = ns < 0n ? -ns : ns;
    const fraction = (abs % scale).toString().padStart(digits, '0').replace(/0+$/, '');
    return `${ns < 0n ? '-' : ''}${abs / scale}${fraction ? `.${fraction}` : ''}`;
}

/**
 * いまの時刻（エポックからのミリ秒）を、その単位の整数に切り捨てたタイムスタンプの文字列。
 * @param {number} epochMs
 * @param {typeof UNITS[number]} unit
 */
export function nowTimestamp(epochMs, unit) {
    const ms = BigInt(Math.floor(epochMs));
    return formatTimestamp(unit === 's' ? floorDiv(ms, 1000n) * 1000n * NS_PER_MS : ms * NS_PER_MS, unit);
}

const pad = (n, width = 2) => String(n).padStart(width, '0');

/**
 * 時刻を、そのタイムゾーンの日時の文字列（`2026-12-11 15:30:00`、秒の小数は必要な桁だけ）にする。
 * @param {bigint} ns
 * @param {Zone} zone
 * @returns {{ text: string } | { error: 'range' }}
 */
export function formatDateTime(ns, zone) {
    if (ns <= -NS_LIMIT || ns >= NS_LIMIT) return { error: 'range' };
    const epochMs = Number(floorDiv(ns, NS_PER_MS));
    const wallMs = epochMs + zone.offsetAt(epochMs);
    const date = new Date(wallMs);
    const year = date.getUTCFullYear();
    if (!(year >= MIN_YEAR && year <= MAX_YEAR)) return { error: 'range' };
    // オフセットはミリ秒単位なので、ミリ秒より細かい部分は UTC の時刻と同じ。
    const nanos = BigInt(date.getUTCMilliseconds()) * NS_PER_MS + (ns - BigInt(epochMs) * NS_PER_MS);
    const fraction = nanos.toString().padStart(9, '0').replace(/0+$/, '');
    return {
        text:
            `${pad(year, 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ` +
            `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}` +
            (fraction ? `.${fraction}` : ''),
    };
}

// 日付は 2026-12-11、2026/12/11、2026年12月11日。時刻は T か空白のあとに 15:30、15:30:00、15:30:00.123（, も可）。
// 最後に UTC との差（Z、UTC、GMT、+09:00、+0900、+09）を書ける。書いたときはタイムゾーンの選択より優先する。
const DATE_TIME =
    /^([0-9]{4})(?:([-/])([0-9]{1,2})\2([0-9]{1,2})|年([0-9]{1,2})月([0-9]{1,2})日)(?:(?:[Tt]|\s+)([0-9]{1,2}):([0-9]{2})(?::([0-9]{2})(?:[.,]([0-9]+))?)?)?\s*(?:([Zz]|UTC|GMT)|([+-])([0-9]{2})(?::?([0-9]{2}))?)?$/;

/**
 * 日時の文字列を読む。全角の数字と記号も受け付け、前後の空白は無視する。時刻を省くと 0 時。
 * @param {string} text
 * @returns {{ wallNs: bigint, offsetNs: bigint | null } | { error: DateTimeError }}
 *   wallNs: 日時の各部分を UTC として読んだ時刻。offsetNs: 書かれていた UTC との差（なければ null）。
 */
export function parseDateTime(text) {
    const value = normalize(text);
    if (!value) return { error: 'empty' };
    const m = DATE_TIME.exec(value);
    if (!m) return { error: 'invalid' };
    const [year, month, day, hour, minute, second] = [m[1], m[3] ?? m[5], m[4] ?? m[6], m[7], m[8], m[9]].map(
        (part) => Number(part ?? 0),
    );
    const fraction = (m[10] ?? '').replace(/0+$/, '');
    const offsetHours = Number(m[13] ?? 0);
    const offsetMinutes = Number(m[14] ?? 0);
    if (offsetHours > 23 || offsetMinutes > 59) return { error: 'invalid' };
    if (hour > 23 || minute > 59 || second > 59) return { error: 'date' };
    if (year < MIN_YEAR) return { error: 'range' };
    if (fraction.length > 9) return { error: 'precision' };
    const wallMs = utcMs(year, month, day, hour, minute, second, 0);
    const date = new Date(wallMs);
    // 13 月や 2 月 30 日は繰り上がるので、読み直して同じ日付かを確かめる。
    if (date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return { error: 'date' };
    const wallNs = BigInt(wallMs) * NS_PER_MS + BigInt(fraction.padEnd(9, '0'));
    let offsetNs = null;
    if (m[11]) offsetNs = 0n;
    if (m[12]) offsetNs = BigInt((m[12] === '-' ? -1 : 1) * (offsetHours * 60 + offsetMinutes) * 60_000) * NS_PER_MS;
    return { wallNs, offsetNs };
}

/**
 * タイムゾーンでの日時（エポックからのミリ秒で表した壁時計の時刻）が、実際にはどのミリ秒かを求める。
 * 前後 1 日の UTC との差を候補にし、合うものの早いほう、なければ（夏時間で飛ばされた時刻）切り替わる前の差を使う。
 * @param {number} wallMs
 * @param {Zone} zone
 */
function resolve(wallMs, zone) {
    const before = zone.offsetAt(wallMs - MS_PER_DAY);
    const after = zone.offsetAt(wallMs + MS_PER_DAY);
    const fits = [wallMs - before, wallMs - after].filter((ms) => zone.offsetAt(ms) === wallMs - ms);
    return fits.length ? Math.min(...fits) : wallMs - before;
}

/**
 * 日時の文字列をタイムスタンプの文字列にする。
 * @param {string} text
 * @param {typeof UNITS[number]} unit
 * @param {Zone} zone UTC との差が書かれていないときに使うタイムゾーン
 * @returns {{ text: string } | { error: DateTimeError }}
 */
export function dateTimeToTimestamp(text, unit, zone) {
    const parsed = parseDateTime(text);
    if ('error' in parsed) return parsed;
    const { wallNs, offsetNs } = parsed;
    let ns;
    if (offsetNs === null) {
        const wallMs = floorDiv(wallNs, NS_PER_MS);
        ns = wallNs + (BigInt(resolve(Number(wallMs), zone)) - wallMs) * NS_PER_MS;
    } else {
        ns = wallNs - offsetNs;
    }
    return { text: formatTimestamp(ns, unit) };
}

/**
 * タイムスタンプの文字列を、そのタイムゾーンの日時の文字列にする。
 * @param {string} text
 * @param {typeof UNITS[number]} unit
 * @param {Zone} zone
 * @returns {{ text: string } | { error: TimestampError }}
 */
export function timestampToDateTime(text, unit, zone) {
    const parsed = parseTimestamp(text, unit);
    return 'error' in parsed ? parsed : formatDateTime(parsed.ns, zone);
}

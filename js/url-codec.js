// URL のパーセントエンコード・デコード（DOM を使わないモジュール。Node の単体テストからも読み込む）。
//
// - 文字は UTF-8 のバイト列にしてから %XX（16 進数は大文字）にする。
// - 形式ごとに、そのまま残す文字が違う。
//   - component: URL の一部（クエリの値、パスの要素など）。RFC 3986 の非予約文字（A–Z a–z 0–9 - . _ ~）だけを残す。
//   - uri: URL 全体。非予約文字と予約文字（: / ? # [ ] @ ! $ & ' ( ) * + , ; =）に加えて、
//     すでにある %XX（% と 16 進数 2 桁）を書かれたまま残す。それ以外の % は %25 にする。
//   - form: application/x-www-form-urlencoded（WHATWG URL Standard）。英数字と * - . _ だけを残し、空白は + にする。
// - デコードは %XX をすべて戻す。form では先に + を空白にする。%XX のバイト列は正しい UTF-8 でなければならない。
// - 変換できない入力は PercentEncodingError（index〜end がその範囲、UTF-16 のコード単位）にする。
//   エンコード: 対になっていないサロゲート。デコード: 16 進数 2 桁の続かない %、UTF-8 として読めないバイト列。
// - 速さのため、変換そのものは encodeURIComponent / encodeURI / decodeURIComponent に任せる。
//   それらが URIError を投げる入力は、先にここで見つけて位置つきのエラーにする。

/** 変換できない入力。index〜end（end は含まない）が、入力の中のその範囲。 */
export class PercentEncodingError extends SyntaxError {
    /**
     * @param {string} message
     * @param {number} index
     * @param {number} end
     */
    constructor(message, index, end) {
        super(message);
        this.name = 'PercentEncodingError';
        this.index = index;
        this.end = end;
    }
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** ASCII の 1 文字を %XX にする。 */
const escapeAscii = (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`;

/**
 * 形式ごとの、組み込みのエンコードと、その結果の手直し。
 * encodeURIComponent は ! ' ( ) * を、encodeURI はさらに ; , / ? : @ & = + $ # を残し、[ ] % を変換する。
 */
const ENCODERS = {
    component: { encode: encodeURIComponent, fix: /[!'()*]/g, replace: escapeAscii },
    uri: {
        encode: encodeURI,
        // %25 は入力の % から来る。その直後に 16 進数 2 桁が続けば、入力にあった %XX なので戻す。
        fix: /%25(?=[0-9A-Fa-f]{2})|%5B|%5D/g,
        replace: (match) => decodeURIComponent(match),
    },
    form: { encode: encodeURIComponent, fix: /[!'()~]|%20/g, replace: (match) => (match === '%20' ? '+' : escapeAscii(match)) },
};

/**
 * @param {string} format
 * @returns {(typeof ENCODERS)[keyof typeof ENCODERS]}
 */
function encoderFor(format) {
    if (!Object.hasOwn(ENCODERS, format)) throw new RangeError('形式は component / uri / form のどれかにしてください。');
    return ENCODERS[format];
}

/**
 * パーセントエンコードする。
 * @param {string} text
 * @param {string} format 'component' / 'uri' / 'form' のどれか
 * @returns {string}
 */
export function encode(text, format) {
    const { encode: encodeBuiltin, fix, replace } = encoderFor(format);
    const index = text.search(LONE_SURROGATE);
    if (index !== -1) {
        const code = text.charCodeAt(index).toString(16).toUpperCase();
        throw new PercentEncodingError(`対になっていないサロゲート U+${code} は UTF-8 にできません。`, index, index + 1);
    }
    return encodeBuiltin(text).replace(fix, replace);
}

const ESCAPE = /%[0-9A-Fa-f]{2}/y;

/**
 * text の i 文字目からの %XX が表すバイト。%XX でなければ -1。
 * @param {string} text
 * @param {number} i
 */
function byteAt(text, i) {
    ESCAPE.lastIndex = i;
    return ESCAPE.test(text) ? Number.parseInt(text.slice(i + 1, i + 3), 16) : -1;
}

/**
 * UTF-8 の先頭バイト（の上限）ごとの、続くバイト数と、2 バイト目に許される範囲（Unicode 第 3 章 表 3-7）。
 * 3 バイト目以降は常に 80–BF。読めない先頭バイト（80–C1、F5–FF）は、どの 2 バイト目も許さない空の範囲にして、
 * 先頭バイトだけを範囲とするエラーにする。
 * @type {ReadonlyArray<readonly [last: number, count: number, min: number, max: number]>}
 */
const LEADS = [
    [0x7f, 0, 0, 0],
    [0xc1, 1, 1, 0],
    [0xdf, 1, 0x80, 0xbf],
    [0xe0, 2, 0xa0, 0xbf],
    [0xec, 2, 0x80, 0xbf],
    [0xed, 2, 0x80, 0x9f],
    [0xef, 2, 0x80, 0xbf],
    [0xf0, 3, 0x90, 0xbf],
    [0xf3, 3, 0x80, 0xbf],
    [0xf4, 3, 0x80, 0x8f],
    [0xff, 1, 1, 0],
];

/**
 * デコードできない箇所があれば、最初のものを PercentEncodingError にして投げる。
 * 読めないバイト列は、先頭バイトから、正しく続いた最後のバイトまでを範囲にする。
 * @param {string} text
 */
function assertDecodable(text) {
    let end = 0;
    for (let i = text.indexOf('%'); i !== -1; i = text.indexOf('%', end)) {
        const lead = byteAt(text, i);
        if (lead === -1) throw new PercentEncodingError('「%」の後に 16 進数 2 桁がありません。', i, i + 1);
        const [, count, min, max] = LEADS.find(([last]) => lead <= last);
        end = i + 3;
        for (let k = 0; k < count; k += 1, end += 3) {
            const byte = byteAt(text, end);
            if (k === 0 ? byte < min || byte > max : byte < 0x80 || byte > 0xbf) {
                throw new PercentEncodingError(`「${text.slice(i, end)}」は UTF-8 として読めません。`, i, end);
            }
        }
    }
}

/**
 * パーセントエンコードを戻す。
 * @param {string} text
 * @param {string} format 'component' / 'uri' / 'form' のどれか。form では + を空白にする。
 * @returns {string}
 */
export function decode(text, format) {
    encoderFor(format);
    const source = format === 'form' ? text.replaceAll('+', ' ') : text;
    assertDecodable(source);
    return decodeURIComponent(source);
}

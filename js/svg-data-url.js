// SVG KOZO の計算部分（DOM を使わない）。SVG のテキストを Data URL にする。
//
// - 前後の XML の空白（スペース、タブ、CR、LF）は取り除く。XML 宣言の前に空白があると SVG として読めないため。
// - 本文は UTF-8。孤立したサロゲートは U+FFFD にする（TextEncoder と同じ）。
// - URL エンコードは、HTML の属性値（"…"）、CSS の url("…")、HTML の <style> の中にそのまま書けるよう、
//   SAFE の文字（英数字、スペース、-._~!$'()*+,;=:@/?）以外を %XX（大文字の 16 進）にする。
//   %（エスケープ）、#（フラグメント）、"（区切り）、&（文字参照）、\（CSS のエスケープ）、<>（</style> など）、
//   改行・タブ・制御文字（URL の解析で消える）、ASCII 以外（文書の文字コードによらないよう）はすべて符号化する。
// - Base64 は RFC 4648 の標準の文字（+ /）とパディング（=）。

export const MIME_TYPE = 'image/svg+xml';

// SAFE 以外の文字の連なり。encodeURIComponent がそのまま残す文字（英数字と -_.!~*'()）はすべて SAFE なので、
// 連なりを encodeURIComponent に渡せば全体が %XX になる。サロゲートペアは 2 つとも SAFE 以外なので分かれない。
const UNSAFE = /[^A-Za-z0-9 \-._~!$'()*+,;=:@/?]+/g;

/** XML の空白（S ::= (#x20 | #x9 | #xD | #xA)+）か。 */
function isXMLSpace(code) {
    return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

/**
 * 前後の XML の空白を取り除く。正規表現の /\s+$/ は長い空白の連なりで遅くなるため、両端から数える。
 * @param {string} text
 * @returns {string}
 */
function trimXMLSpace(text) {
    let start = 0;
    let end = text.length;
    while (start < end && isXMLSpace(text.charCodeAt(start))) start++;
    while (end > start && isXMLSpace(text.charCodeAt(end - 1))) end--;
    return text.slice(start, end);
}

/**
 * UTF-8 のバイト列を Base64 にする。btoa に渡すバイナリ文字列は、引数の数の上限を超えないよう分けて作る。
 * @param {Uint8Array} bytes
 * @returns {string}
 */
function toBase64(bytes) {
    const CHUNK = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += CHUNK) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    }
    return btoa(binary);
}

/**
 * SVG のテキストを Data URL にする。前後の空白を除くと何も残らないときは null。
 * @param {string} svg
 * @param {'url' | 'base64'} encoding
 * @returns {string | null}
 */
export function svgToDataURL(svg, encoding) {
    const body = trimXMLSpace(svg).toWellFormed();
    if (!body) return null;
    if (encoding === 'base64') {
        return `data:${MIME_TYPE};base64,${toBase64(new TextEncoder().encode(body))}`;
    }
    return `data:${MIME_TYPE},${body.replace(UNSAFE, encodeURIComponent)}`;
}

/**
 * Data URL を CSS の url("…") にする。svgToDataURL の結果は " \ 改行を含まないので、そのまま囲める。
 * @param {string} dataURL
 * @returns {string}
 */
export function cssURL(dataURL) {
    return `url("${dataURL}")`;
}

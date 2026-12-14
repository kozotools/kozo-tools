// 配信するヘッダー（CSP など）の定義。dist/_headers はここから作る（integrations/offline.mjs）。
//
// GitHub Pages の頃は CSP をページの <meta> に書いていたが、今は HTTP ヘッダーで送る。
// そのため frame-ancestors も効く。

/**
 * ページ用の CSP。変わるのは img-src だけ。
 * @param {string} imgSrc
 * @returns {string}
 */
export function pageCSP(imgSrc = "'self'") {
    return [
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self'",
        `img-src ${imgSrc}`,
        "worker-src 'self'",
        "connect-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
        "require-trusted-types-for 'script'",
        'trusted-types kozo-sw',
    ].join('; ');
}

/** sw.js の CSP。SW はプリキャッシュのために同じオリジンから取得する。 */
export const SW_CSP = "default-src 'none'; connect-src 'self'";

/**
 * ページ用の CSP の代わりに付ける CSP（パス → CSP）。
 * /svg はプレビューの <img> に変換結果の Data URL を表示するため、data: の画像を許す。
 * @type {Readonly<Record<string, string>>}
 */
export const CSP_OVERRIDES = Object.freeze({ '/svg': pageCSP("'self' data:") });

/** すべてのパスに付けるヘッダー。 */
export const COMMON_HEADERS = Object.freeze({
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
});

/** ハッシュ付きのファイル（/_astro/*）の Cache-Control。 */
export const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable';

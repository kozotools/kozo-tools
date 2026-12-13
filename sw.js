// Kozo Tools の Service Worker（オフライン対応）。
//
// - インストール時に、実行時に使うファイル一式をまとめてプリキャッシュする（1 つでも失敗すれば入れ替えない）。
// - 以降はキャッシュだけから返す（キャッシュ優先）。1 回の表示で古い版と新しい版のファイルが混ざらない。
// - 更新は Service Worker の版ごとに一式で行う。CACHE_NAME は実行時のファイルの内容のハッシュで、
//   ファイルを変えたら `npm run update-sw` で書き換える（テストが不一致を検出する）。
//   sw.js が変わるとブラウザが新しい版をインストールし、待たずに入れ替わる。
// - ファイルを増減させたときは、PRECACHE_URLS も更新する。ツールのページを増やしたときは PAGES も更新する。
// - キャッシュで答えるのは、この版のページ（PAGES）とその読み込むファイルだけ。この版が知らないページには
//   ネットワークから返し、新しいページに古いファイルが混ざらないようにする。
//
// 入力内容は URL に載らないため、キャッシュのキーに入ることはない。

const CACHE_NAME = 'kozo-tools-app-b3e1e8ab4c2b';
// このサイトの版ごとのキャッシュ名。同じオリジン（kozotools.github.io）の他サイトのキャッシュと区別する。
const OWN_CACHE = /^kozo-tools-app-[0-9a-f]{12}$/;
const PRECACHE_URLS = [
    './',
    './index.html',
    './qr.html',
    './diff.html',
    './json.html',
    './contrast.html',
    './password.html',
    './url.html',
    './svg.html',
    './ratio.html',
    './timestamp.html',
    './css/site.css',
    './js/announce.js',
    './js/auto-height.js',
    './js/contrast-ratio.js',
    './js/contrast.js',
    './js/copy-button.js',
    './js/field-feedback.js',
    './js/json-format.js',
    './js/home.js',
    './js/json.js',
    './js/live-update.js',
    './js/password-gen.js',
    './js/password.js',
    './js/svg-data-url.js',
    './js/svg.js',
    './js/ratio-calc.js',
    './js/qr.js',
    './js/ratio.js',
    './js/segmented.js',
    './js/sw-register.js',
    './js/diff.js',
    './js/text-diff.js',
    './js/timestamp.js',
    './js/unix-time.js',
    './js/url-codec.js',
    './js/url.js',
    './js/vendor/lean-qr.js',
];
// キャッシュしたページで応答するナビゲーション: パス → キャッシュのキー（相対 URL）。
// GitHub Pages は拡張子なしの URL（json）でも json.html を返すため、それも含める。
const PAGES = [
    ['./', './'],
    ['./index.html', './'],
    ['./index', './'],
    ['./qr.html', './qr.html'],
    ['./qr', './qr.html'],
    ['./json.html', './json.html'],
    ['./json', './json.html'],
    ['./contrast.html', './contrast.html'],
    ['./contrast', './contrast.html'],
    ['./password.html', './password.html'],
    ['./password', './password.html'],
    ['./diff.html', './diff.html'],
    ['./diff', './diff.html'],
    ['./url.html', './url.html'],
    ['./url', './url.html'],
    ['./svg.html', './svg.html'],
    ['./svg', './svg.html'],
    ['./ratio.html', './ratio.html'],
    ['./ratio', './ratio.html'],
    ['./timestamp.html', './timestamp.html'],
    ['./timestamp', './timestamp.html'],
];

// パス名 → キャッシュのキー（絶対 URL）。
const PRECACHED = new Map(
    PRECACHE_URLS.map((path) => {
        const url = new URL(path, self.location);
        return [url.pathname, url.href];
    }),
);
// ナビゲーションのパス名 → キャッシュのキー（絶対 URL）。クエリは無視する。
const PAGE_KEYS = new Map(
    PAGES.map(([path, key]) => [new URL(path, self.location).pathname, new URL(key, self.location).href]),
);

self.addEventListener('install', (event) => {
    event.waitUntil(
        (async () => {
            const cache = await caches.open(CACHE_NAME);
            // HTTP キャッシュの古い版が混ざらないよう、サーバーから取り直す。
            await cache.addAll(PRECACHE_URLS.map((path) => new Request(path, { cache: 'reload' })));
            // 表示中のページは読み込み済みのファイルだけで動くため、待たずに入れ替えてよい。
            await self.skipWaiting();
        })(),
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            const keys = await caches.keys();
            await Promise.all(
                keys.filter((key) => OWN_CACHE.test(key) && key !== CACHE_NAME).map((key) => caches.delete(key)),
            );
            await self.clients.claim();
        })(),
    );
});

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;

    if (request.mode === 'navigate') {
        // スコープ内の他のページ（docs/ など）は横取りしない。
        const page = PAGE_KEYS.get(url.pathname);
        if (page) {
            event.respondWith(cacheFirst(page));
        }
        return;
    }

    const key = PRECACHED.get(url.pathname);
    if (key) {
        event.respondWith(fromCacheForOwnPages(event.clientId, key, request));
    }
});

/**
 * この版のページ（PAGES）からの読み込みだけをキャッシュで答え、それ以外のページにはネットワークから返す。
 * この版が知らないページ（後の版で増えたツールなど）が、新しい HTML に古い CSS / JS を混ぜて表示しないようにする。
 * @param {string} clientId
 * @param {string} key キャッシュのキー（絶対 URL）
 * @param {Request} request
 * @returns {Promise<Response>}
 */
async function fromCacheForOwnPages(clientId, key, request) {
    const client = clientId ? await self.clients.get(clientId) : undefined;
    if (client && PAGE_KEYS.has(new URL(client.url).pathname)) {
        return cacheFirst(key);
    }
    return fetch(request);
}

/**
 * この版のキャッシュから返す。万一キャッシュにない場合だけネットワークから取得する。
 * @param {string} key キャッシュのキー（絶対 URL）
 * @returns {Promise<Response>}
 */
async function cacheFirst(key) {
    const cached = await caches.match(key, { cacheName: CACHE_NAME });
    return cached ?? fetch(key);
}

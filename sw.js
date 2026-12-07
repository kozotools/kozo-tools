// Kozo Tools の Service Worker（オフライン対応）。
//
// - インストール時に、実行時に使うファイル一式をまとめてプリキャッシュする（1 つでも失敗すれば入れ替えない）。
// - 以降はキャッシュだけから返す（キャッシュ優先）。1 回の表示で古い版と新しい版のファイルが混ざらない。
// - 更新は Service Worker の版ごとに一式で行う。CACHE_NAME は実行時のファイルの内容のハッシュで、
//   ファイルを変えたら `npm run update-sw` で書き換える（テストが不一致を検出する）。
//   sw.js が変わるとブラウザが新しい版をインストールし、待たずに入れ替わる。
// - ファイルを増減させたときは、PRECACHE_URLS も更新する。
//
// 入力内容は URL に載らないため、キャッシュのキーに入ることはない。

const CACHE_NAME = 'kozo-tools-app-f15082e1d596';
// このサイトの版ごとのキャッシュ名。同じオリジン（kozotools.github.io）の他サイトのキャッシュと区別する。
const OWN_CACHE = /^kozo-tools-app-[0-9a-f]{12}$/;
const PRECACHE_URLS = [
    './',
    './index.html',
    './css/main.css',
    './js/main.js',
    './js/sw-register.js',
    './js/vendor/lean-qr.js',
];

const APP_URL = new URL('./', self.location).href;
// パス名 → キャッシュのキー（絶対 URL）。
const PRECACHED = new Map(
    PRECACHE_URLS.map((path) => {
        const url = new URL(path, self.location);
        return [url.pathname, url.href];
    }),
);
// キャッシュしたアプリで応答するナビゲーション（クエリは無視する）。
const APP_PATHS = new Set([new URL('./', self.location).pathname, new URL('./index.html', self.location).pathname]);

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
        // スコープ内の他のページ（docs/ や将来のツール）は横取りしない。
        if (APP_PATHS.has(url.pathname)) {
            event.respondWith(cacheFirst(APP_URL));
        }
        return;
    }

    const key = PRECACHED.get(url.pathname);
    if (key) {
        event.respondWith(cacheFirst(key));
    }
});

/**
 * この版のキャッシュから返す。万一キャッシュにない場合だけネットワークから取得する。
 * @param {string} key キャッシュのキー（絶対 URL）
 * @returns {Promise<Response>}
 */
async function cacheFirst(key) {
    const cached = await caches.match(key, { cacheName: CACHE_NAME });
    return cached ?? fetch(key);
}

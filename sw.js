// Kozo Tools の Service Worker（オフライン対応）。
//
// - インストール時に、実行時に使うファイル一式をプリキャッシュする。
// - 以降はキャッシュから即座に返し、裏でネットワークから取り直して更新する
//   （stale-while-revalidate）。ファイルの中身を変えるだけなら、このファイルの変更は不要。
// - ファイルを増減させたときは、PRECACHE_URLS と CACHE_NAME の両方を更新する。
//
// 入力内容は URL に載らないため、キャッシュのキーに入ることはない。

const CACHE_PREFIX = 'kozo-tools-';
const CACHE_NAME = 'kozo-tools-v1';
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
        caches
            .open(CACHE_NAME)
            .then((cache) => cache.addAll(PRECACHE_URLS.map((path) => new Request(path, { cache: 'reload' })))),
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            // 同じオリジン（kozotools.github.io）の他サイトのキャッシュには触れない。
            const keys = await caches.keys();
            await Promise.all(
                keys
                    .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
                    .map((key) => caches.delete(key)),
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
            event.respondWith(staleWhileRevalidate(event, APP_URL));
        }
        return;
    }

    const key = PRECACHED.get(url.pathname);
    if (key) {
        event.respondWith(staleWhileRevalidate(event, key));
    }
});

/**
 * キャッシュがあれば即座に返し、裏でネットワークから取り直してキャッシュを更新する。
 * @param {FetchEvent} event
 * @param {string} key キャッシュのキー（絶対 URL）
 * @returns {Promise<Response>}
 */
function staleWhileRevalidate(event, key) {
    const update = (async () => {
        const response = await fetch(key, { cache: 'no-cache' });
        if (response.ok) {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(key, response.clone());
        }
        return response;
    })();
    event.waitUntil(update.catch(() => undefined));

    return (async () => {
        const cached = await caches.match(key, { cacheName: CACHE_NAME });
        return cached ?? update;
    })();
}

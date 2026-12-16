// Kozo Tools の Service Worker（オフライン対応）。/sw.js として配信する。
//
// CACHE_NAME、PRECACHE_URLS、PAGES の値は、ビルドの最後に integrations/offline.mjs が dist の中身から
// 埋める（src/service-worker.js では空の置き場所、dist/sw.js では埋めた値）。
// classic script として登録されるので、import / export は使わない。
//
// - インストール時に、dist の配信するファイル一式をまとめてプリキャッシュする（1 つでも失敗すれば入れ替えない）。
// - 以降はキャッシュだけから返す（キャッシュ優先）。1 回の表示で古い版と新しい版のファイルが混ざらない。
// - CACHE_NAME はプリキャッシュするファイルと _headers の中身のハッシュ。どれかが変われば sw.js が変わり、
//   ブラウザが新しい版をインストールして、待たずに入れ替わる。
// - ページが読み込むファイルはすべてハッシュ付き（/_astro/）なので、新しい版のページが古い版のキャッシュの
//   ファイルを使うことはない。プリキャッシュしたパスには、どのページからの読み込みでもキャッシュから答える。
//
// 入力内容は URL に載らないため、キャッシュのキーに入ることはない。

const CACHE_NAME = '__CACHE_NAME__';
// このサイトの版ごとのキャッシュ名。消すのはこの形のキャッシュだけ。
const OWN_CACHE = /^kozo-tools-app-[0-9a-f]{12}$/;
// プリキャッシュする URL（ルートからのパス）。ページは配信される形（/、/qr）で並ぶ。
const PRECACHE_URLS = /*__PRECACHE_URLS__*/ [];
// キャッシュから答えるナビゲーションのパス名（/、/qr など）。
const PAGES = /*__PAGES__*/ [];

const PRECACHED = new Set(PRECACHE_URLS);
const PAGE_PATHS = new Set(PAGES);

self.addEventListener('install', (event) => {
    event.waitUntil(
        (async () => {
            const cache = await caches.open(CACHE_NAME);
            // HTTP キャッシュの古い版が混ざらないよう、サーバーから取り直す。転送されない正規の URL で取得する
            // （転送された応答をナビゲーションに使うとエラーになる）。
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
        // クエリは無視する。PAGES にないパス（/nope など）は横取りしない。
        if (PAGE_PATHS.has(url.pathname)) {
            event.respondWith(cacheFirst(url.pathname));
            return;
        }
        // オンラインでサーバーが行う転送（/qr.html、/qr/ → /qr）を、オフラインでも同じにする。
        const canonical = canonicalPath(url.pathname);
        if (canonical !== url.pathname && PAGE_PATHS.has(canonical)) {
            event.respondWith(Response.redirect(new URL(canonical + url.search, url).href, 307));
        }
        return;
    }

    if (PRECACHED.has(url.pathname)) {
        event.respondWith(cacheFirst(url.pathname));
    }
});

/**
 * ナビゲーションのパス名の正規の形（/index.html、/index → /、/<x>/、/<x>.html → /<x>）。
 * @param {string} pathname
 * @returns {string}
 */
function canonicalPath(pathname) {
    if (pathname === '/index.html' || pathname === '/index') return '/';
    if (pathname.length > 1 && pathname.endsWith('/')) return pathname.slice(0, -1);
    if (pathname.endsWith('.html')) return pathname.slice(0, -'.html'.length);
    return pathname;
}

/**
 * この版のキャッシュから返す。万一キャッシュにない場合だけネットワークから取得する。
 * @param {string} path プリキャッシュした URL（ルートからのパス）
 * @returns {Promise<Response>}
 */
async function cacheFirst(path) {
    const key = new URL(path, self.location).href;
    const cached = await caches.match(key, { cacheName: CACHE_NAME });
    return cached ?? fetch(key);
}

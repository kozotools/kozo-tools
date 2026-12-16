// Kozo Tools は https://kozo.hiz.workers.dev/ へ移転した。
//
// この Service Worker は、旧サイトのキャッシュを消し、自分の登録を解除して、開いているページを読み込み直す。
// 以前の Service Worker はページをキャッシュから返すため、これがないと、再訪した人に移転の案内が届かない。
// リクエストには応答しない（すべてネットワークから返る）。
// 旧サイトの公開を終えるまで、このファイルは公開したままにする。

// このサイトのキャッシュ名（版ごとの名前と、最初の版の名前）。
// 同じオリジン（kozotools.github.io）の他サイトのキャッシュは消さない。
const OWN_CACHE = /^kozo-tools-app-[0-9a-f]{12}$/;
const FIRST_CACHE = 'kozo-tools-v1';

self.addEventListener('install', () => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            const keys = await caches.keys();
            await Promise.all(
                keys.filter((key) => OWN_CACHE.test(key) || key === FIRST_CACHE).map((key) => caches.delete(key)),
            );
            await self.registration.unregister();
            const clients = await self.clients.matchAll({ type: 'window' });
            // 読み込み直せないページがあっても、有効化を失敗させず、ほかのページは読み込み直す。
            await Promise.allSettled(clients.map(async (client) => client.navigate(client.url)));
        })(),
    );
});

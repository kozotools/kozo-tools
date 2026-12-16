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

// どの手順も、失敗したら飛ばして次へ進む（1 つの失敗で残りを止めず、有効化も失敗させない）。
self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            // 開いているページは、登録を解除する前に調べる
            // （登録を解除したあとのページの扱いがブラウザによって違っても、一覧が変わらない）。
            const clients = await self.clients.matchAll({ type: 'window' }).catch(() => []);
            const keys = await caches.keys().catch(() => []);
            const own = keys.filter((key) => OWN_CACHE.test(key) || key === FIRST_CACHE);
            await Promise.allSettled(own.map(async (key) => caches.delete(key)));
            // 読み込み直したページがこの Service Worker に制御されないよう、登録の解除を先に行う。
            await self.registration.unregister().catch(() => {});
            // 読み込み直しは始めるだけで、終わるのを待たない。登録が残っていると、読み込み直しは
            // この有効化が終わるのを待つため、ここで待つと互いに待ち合って止まる。
            Promise.allSettled(clients.map(async (client) => client.navigate(client.url)));
        })(),
    );
});

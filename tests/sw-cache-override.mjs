// e2e テスト専用の Worker（tests/wrangler.test.jsonc）。/sw.js だけがここを通る。
//
// Cookie の kozo-test-sw-cache にキャッシュ名があれば、配信する sw.js の CACHE_NAME をその値に書き換えて、
// 次の版のデプロイを再現する（ブラウザの SW の更新確認は Playwright のルーティングを通らない）。
// それ以外は静的ファイルの応答をそのまま返す。

const COOKIE = 'kozo-test-sw-cache';
const OWN_CACHE = /^kozo-tools-app-[0-9a-f]{12}$/;

/** @param {Request} request */
function overrideName(request) {
  const value = (request.headers.get('cookie') ?? '')
    .split(';')
    .map((part) => part.trim().split('='))
    .find(([name]) => name === COOKIE)?.[1];
  return value && OWN_CACHE.test(value) ? value : null;
}

export default {
  /**
   * @param {Request} request
   * @param {{ ASSETS: { fetch: (request: Request) => Promise<Response> } }} env
   */
  async fetch(request, env) {
    const name = overrideName(request);
    if (!name || new URL(request.url).pathname !== '/sw.js') return env.ASSETS.fetch(request);
    // ブラウザの更新確認は元の sw.js の ETag で問い合わせるので、条件を外して本文を取る（304 では書き換えられない）。
    const unconditional = new Request(request);
    unconditional.headers.delete('if-none-match');
    unconditional.headers.delete('if-modified-since');
    const res = await env.ASSETS.fetch(unconditional);
    const body = (await res.text()).replace(/^const CACHE_NAME = '[^']+';$/m, `const CACHE_NAME = '${name}';`);
    // _headers の CSP などのヘッダーは、そのまま引き継ぐ。ETag は元の本文のものなので外す。
    const response = new Response(body, res);
    response.headers.delete('etag');
    return response;
  },
};

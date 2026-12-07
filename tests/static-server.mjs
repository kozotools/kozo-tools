// 開発・テスト用の静的サーバー。
// GitHub Pages と同じく、リポジトリのルートを /kozo-tools/ 配下で配信する。
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PREFIX = '/kozo-tools/';
const PORT = Number(process.env.PORT ?? 4173);
const HOST = process.env.HOST ?? '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

// テスト専用: この Cookie があると、配信する sw.js の CACHE_NAME を差し替える
// （Service Worker の更新を再現するため。ブラウザの更新チェックは Playwright のルーティングを通らない）。
const SW_OVERRIDE_COOKIE = 'kozo-test-sw-cache';
const OWN_CACHE = /^kozo-tools-app-[0-9a-f]{12}$/;

function swCacheOverride(req) {
  const cookie = (req.headers.cookie ?? '')
    .split(';')
    .map((part) => part.trim().split('='))
    .find(([name]) => name === SW_OVERRIDE_COOKIE);
  return cookie && OWN_CACHE.test(cookie[1]) ? cookie[1] : null;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', ...headers });
  res.end(body);
}

async function resolveFile(pathname) {
  const relative = decodeURIComponent(pathname.slice(PREFIX.length));
  const target = resolve(join(ROOT, relative));
  if (target !== ROOT && !target.startsWith(ROOT + sep)) return null;
  try {
    const info = await stat(target);
    if (info.isDirectory()) {
      const index = join(target, 'index.html');
      return (await stat(index)).isFile() ? index : null;
    }
    return info.isFile() ? target : null;
  } catch {
    return null;
  }
}

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, `http://${req.headers.host}`);
  if (pathname === '/' || pathname === '/kozo-tools') {
    return send(res, 301, '', { location: PREFIX });
  }
  if (!pathname.startsWith(PREFIX)) return send(res, 404, 'Not Found');
  const file = await resolveFile(pathname);
  if (!file) return send(res, 404, 'Not Found');
  let body = await readFile(file);
  const override = file === join(ROOT, 'sw.js') ? swCacheOverride(req) : null;
  if (override) {
    body = body.toString('utf8').replace(/const CACHE_NAME = '[^']+';/, `const CACHE_NAME = '${override}';`);
  }
  res.writeHead(200, {
    'content-type': MIME[extname(file)] ?? 'application/octet-stream',
    'cache-control': 'no-cache',
  });
  res.end(body);
});

server.listen(PORT, HOST, () => {
  console.log(`Kozo Tools: http://${HOST}:${PORT}${PREFIX}`);
});

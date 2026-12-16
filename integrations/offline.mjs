// ビルドの最後に dist/_headers と dist/sw.js を作る Astro インテグレーション。
//
// 生成の中身は純粋な関数として export し、単体テスト（tests/unit/offline-build.test.mjs）と
// ビルド結果のテスト（tests/build/offline.test.mjs）から使う。
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMMON_HEADERS, CSP_OVERRIDES, SW_CSP, pageCSP } from '../src/site-policy.js';

const TEMPLATE = new URL('../src/service-worker.js', import.meta.url);

/**
 * 配信するライセンス文面（dist/licenses/ に置く。プリキャッシュには入れない）。
 * `from` はこのリポジトリの node_modules からの相対パス、`to` は dist/licenses/ からの相対パス。
 */
export const LICENSE_COPIES = [{ from: 'lean-qr/LICENSE', to: 'lean-qr.txt' }];

/** プリキャッシュしないファイル（dist 相対）。 */
const EXCLUDED = new Set(['sw.js', '_headers', '_redirects', '404.html']);

/** @param {string} file dist 相対のパス */
const isPrecached = (file) => !EXCLUDED.has(file) && !file.startsWith('licenses/');

/**
 * ファイルが配信される URL（index.html → /、<x>.html → /<x>、その他 → /<path>）。
 * @param {string} file dist 相対のパス
 */
const servedURL = (file) =>
  file === 'index.html' ? '/' : file.endsWith('.html') ? `/${file.slice(0, -'.html'.length)}` : `/${file}`;

/**
 * Cloudflare の _headers の書式で、配信するヘッダーを書く。
 * Cache-Control は付けない（Cloudflare の既定値で毎回確かめ直す）。規則はパスで当たるため、/_astro/* に長い
 * キャッシュを付けると、存在しないファイルの 404 も長く残りうる（decision by hiz8, 2026-12-16）。
 * @returns {string}
 */
export function renderHeaders() {
  const block = (path, lines) => `${path}\n${lines.map((line) => `  ${line}\n`).join('')}`;
  return [
    block('/*', [
      `Content-Security-Policy: ${pageCSP()}`,
      ...Object.entries(COMMON_HEADERS).map(([name, value]) => `${name}: ${value}`),
    ]),
    block('/sw.js', ['! Content-Security-Policy', `Content-Security-Policy: ${SW_CSP}`]),
    ...Object.entries(CSP_OVERRIDES).map(([path, csp]) =>
      block(path, ['! Content-Security-Policy', `Content-Security-Policy: ${csp}`]),
    ),
  ].join('\n');
}

/**
 * dist のファイルから、プリキャッシュする URL とキャッシュから答えるページを作る。
 * @param {string[]} files dist 相対のパス（`/` 区切り）
 * @returns {{ urls: string[], pages: string[] }}
 */
export function precacheList(files) {
  const precached = files.filter(isPrecached);
  return {
    urls: precached.map(servedURL).sort(),
    pages: precached.filter((file) => file.endsWith('.html')).map(servedURL).sort(),
  };
}

/**
 * プリキャッシュするファイルと _headers の中身から、キャッシュ名を決める。
 * @param {Array<{ path: string, content: Uint8Array }>} files プリキャッシュするファイル（パスは dist 相対）
 * @param {string} headers dist/_headers の中身
 * @returns {string}
 */
export function cacheName(files, headers) {
  const hash = createHash('sha256');
  for (const { path, content } of files.toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    hash.update(`${path}\0`);
    hash.update(content);
    hash.update('\0');
  }
  hash.update('_headers\0');
  hash.update(headers);
  return `kozo-tools-app-${hash.digest('hex').slice(0, 12)}`;
}

/**
 * SW の雛形の 3 つの置き場所を埋める。
 * @param {string} template src/service-worker.js の中身
 * @param {{ cacheName: string, urls: string[], pages: string[] }} values
 * @returns {string}
 */
export function renderServiceWorker(template, { cacheName: name, urls, pages }) {
  if (!/^kozo-tools-app-[0-9a-f]{12}$/.test(name)) throw new Error(`キャッシュ名の形が違います: ${name}`);
  const fill = (source, placeholder, value) => {
    const parts = source.split(placeholder);
    if (parts.length !== 2) throw new Error(`雛形に ${placeholder} がちょうど 1 つあるはずです`);
    return parts.join(value);
  };
  let result = fill(template, "const CACHE_NAME = '__CACHE_NAME__';", `const CACHE_NAME = '${name}';`);
  result = fill(result, '/*__PRECACHE_URLS__*/ []', JSON.stringify(urls));
  return fill(result, '/*__PAGES__*/ []', JSON.stringify(pages));
}

/**
 * @returns {import('astro').AstroIntegration}
 */
export default function offline() {
  return {
    name: 'kozo-offline',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        const dist = fileURLToPath(dir);
        await mkdir(join(dist, 'licenses'), { recursive: true });
        for (const { from, to } of LICENSE_COPIES) {
          await copyFile(fileURLToPath(new URL(`../node_modules/${from}`, import.meta.url)), join(dist, 'licenses', to));
        }

        const headers = renderHeaders();
        await writeFile(join(dist, '_headers'), headers);

        const entries = await readdir(dist, { recursive: true, withFileTypes: true });
        const files = entries
          .filter((entry) => entry.isFile())
          .map((entry) => relative(dist, join(entry.parentPath, entry.name)).split(sep).join('/'))
          .sort();
        const { urls, pages } = precacheList(files);
        const contents = await Promise.all(
          files.filter(isPrecached).map(async (path) => ({ path, content: await readFile(join(dist, path)) })),
        );
        const template = await readFile(TEMPLATE, 'utf8');
        const name = cacheName(contents, headers);
        await writeFile(join(dist, 'sw.js'), renderServiceWorker(template, { cacheName: name, urls, pages }));
      },
    },
  };
}

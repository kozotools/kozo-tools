// ビルドの最後に作る dist/sw.js と dist/_headers が、dist の中身と一致することを確かめる。
import { describe, expect, it } from 'vitest';
import { cacheName, precacheList, renderHeaders } from '../../integrations/offline.mjs';
import { TOOLS } from '../../src/tools.js';
import { distFiles, pageReferences, readDist, readDistBytes } from './helpers.mjs';

const PAGE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types kozo-sw";
const SVG_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types kozo-sw";

const files = await distFiles();
const sw = await readDist('sw.js');
const headers = await readDist('_headers');

/** sw.js の `const NAME = <JSON>;` の行の値。 */
function constant(name) {
  const match = sw.match(new RegExp(`^const ${name} = (.*);$`, 'm'));
  expect(match, name).not.toBeNull();
  return JSON.parse(match[1]);
}

/** dist/_headers の、パスが `path` のブロック（末尾の改行なし）。 */
function headerBlocks(path) {
  return headers
    .split('\n\n')
    .map((block) => block.trimEnd())
    .filter((block) => block.startsWith(`${path}\n`));
}

describe('offline build output', () => {
  it('sw.js lists exactly the precachable files and pages', () => {
    expect({ urls: constant('PRECACHE_URLS'), pages: constant('PAGES') }).toEqual(precacheList(files));
    expect(constant('PAGES')).toContain('/');
    expect(constant('PRECACHE_URLS')).not.toContain('/404');
  });

  it('sw.js precaches every /_astro/ file and everything a page references', async () => {
    const urls = new Set(constant('PRECACHE_URLS'));
    const astro = files.filter((file) => file.startsWith('_astro/'));
    expect(astro.length).toBeGreaterThan(0);
    for (const file of astro) expect(urls.has(`/${file}`), file).toBe(true);
    for (const page of files.filter((file) => file.endsWith('.html'))) {
      const references = pageReferences(await readDist(page));
      expect(references.length, page).toBeGreaterThan(0);
      for (const { url } of references) expect(urls.has(url), `${page}: ${url}`).toBe(true);
    }
  });

  it('sw.js precaches and answers every page, and never sw.js, _headers, 404 or the licenses', () => {
    const urls = constant('PRECACHE_URLS');
    const pages = constant('PAGES');
    for (const url of ['/', ...TOOLS.map((tool) => `/${tool.slug}`)]) {
      expect(urls, url).toContain(url);
      expect(pages, url).toContain(url);
    }
    const unwanted = (url) =>
      ['/sw.js', '/_headers', '/404', '/404.html'].includes(url) || url.startsWith('/licenses/');
    expect(urls.filter(unwanted)).toEqual([]);
    expect(pages.filter(unwanted)).toEqual([]);
  });

  it('cache name is the hash of the precached files and _headers', async () => {
    const precached = files.filter(
      (file) => !['sw.js', '_headers', '_redirects', '404.html'].includes(file) && !file.startsWith('licenses/'),
    );
    const contents = await Promise.all(
      precached.map(async (path) => ({ path, content: new Uint8Array(await readDistBytes(path)) })),
    );
    const name = sw.match(/^const CACHE_NAME = '(kozo-tools-app-[0-9a-f]{12})';$/m)?.[1];
    expect(name).toBe(cacheName(contents, headers));
  });

  it('_headers matches the expected policy', () => {
    expect(headers).toBe(renderHeaders());
    expect(headers).toContain(`/*\n  Content-Security-Policy: ${PAGE_CSP}\n`);
    expect(headerBlocks('/sw.js')).toEqual([
      "/sw.js\n  ! Content-Security-Policy\n  Content-Security-Policy: default-src 'none'; connect-src 'self'",
    ]);
    expect(headerBlocks('/svg')).toEqual([`/svg\n  ! Content-Security-Policy\n  Content-Security-Policy: ${SVG_CSP}`]);
    // /_astro/* に長いキャッシュを付けない（ない版のファイルの 404 にも当たるため。Decision by hiz8, 2026-12-16）。
    expect(headers).not.toMatch(/cache-control/i);
    expect(headers).not.toMatch(/immutable/i);
  });
});

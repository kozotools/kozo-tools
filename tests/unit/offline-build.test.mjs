// ビルドの最後に _headers と sw.js を作る関数（integrations/offline.mjs）の単体テスト。
import { describe, expect, it } from 'vitest';
import { cacheName, precacheList, renderHeaders, renderServiceWorker } from '../../integrations/offline.mjs';

const PAGE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types kozo-sw";
const SVG_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types kozo-sw";
const SW_CSP = "default-src 'none'; connect-src 'self'";

/** _headers をパスごとのブロック（ヘッダーの行は前後の空白を除く）に分ける。 */
function blocks(text) {
  const result = new Map();
  let lines;
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    if (/^\s/.test(line)) {
      lines.push(line.trim());
    } else {
      lines = [];
      result.set(line, lines);
    }
  }
  return result;
}

describe('renderHeaders', () => {
  const headers = blocks(renderHeaders());

  it('lists the paths in order', () => {
    expect([...headers.keys()]).toEqual(['/*', '/sw.js', '/svg']);
  });

  it('gives every path the page CSP and the common headers', () => {
    expect(headers.get('/*')).toEqual([
      `Content-Security-Policy: ${PAGE_CSP}`,
      'Referrer-Policy: no-referrer',
      'X-Content-Type-Options: nosniff',
    ]);
  });

  it('replaces the CSP of /sw.js', () => {
    expect(headers.get('/sw.js')).toEqual(['! Content-Security-Policy', `Content-Security-Policy: ${SW_CSP}`]);
  });

  it('replaces the CSP of /svg with one that allows data: images', () => {
    expect(headers.get('/svg')).toEqual(['! Content-Security-Policy', `Content-Security-Policy: ${SVG_CSP}`]);
  });

  it('sets no Cache-Control, so hashed files and their 404s are revalidated (decision by hiz8, 2026-12-16)', () => {
    expect([...headers.keys()].filter((path) => path.startsWith('/_astro/'))).toEqual([]);
    expect(renderHeaders()).not.toMatch(/cache-control/i);
  });
});

describe('precacheList', () => {
  it('lists served URLs and pages, without the SW, headers, licenses or 404 page', () => {
    expect(
      precacheList([
        '404.html',
        '_astro/a.12345678.js',
        '_headers',
        'index.html',
        'licenses/lean-qr.txt',
        'qr.html',
        'sw.js',
      ]),
    ).toEqual({ urls: ['/', '/_astro/a.12345678.js', '/qr'], pages: ['/', '/qr'] });
  });

  it('drops _redirects and sorts both lists', () => {
    expect(precacheList(['qr.html', '_redirects', 'json.html', '_astro/b.ABCDEFGH.css', 'index.html'])).toEqual({
      urls: ['/', '/_astro/b.ABCDEFGH.css', '/json', '/qr'],
      pages: ['/', '/json', '/qr'],
    });
  });
});

describe('cacheName', () => {
  const bytes = (text) => new TextEncoder().encode(text);
  const files = [
    { path: 'index.html', content: bytes('<p>top</p>') },
    { path: '_astro/x.ABCDEFGH.js', content: bytes('console.log(1);') },
  ];
  const headers = '/*\n  X-Content-Type-Options: nosniff\n';

  it('has the own cache name form', () => {
    expect(cacheName(files, headers)).toMatch(/^kozo-tools-app-[0-9a-f]{12}$/);
  });

  it('is the same for the same input', () => {
    const copy = files.map(({ path, content }) => ({ path, content: content.slice() }));
    expect(cacheName(copy, headers)).toBe(cacheName(files, headers));
  });

  it('does not depend on the order the files are given in', () => {
    expect(cacheName([...files].reverse(), headers)).toBe(cacheName(files, headers));
  });

  it('changes when one byte of a file changes', () => {
    const changed = [files[0], { path: files[1].path, content: bytes('console.log(2);') }];
    expect(cacheName(changed, headers)).not.toBe(cacheName(files, headers));
  });

  it('changes when a file is renamed', () => {
    const renamed = [files[0], { path: '_astro/y.ABCDEFGH.js', content: files[1].content }];
    expect(cacheName(renamed, headers)).not.toBe(cacheName(files, headers));
  });

  it('changes when only the headers change', () => {
    expect(cacheName(files, headers.replace('nosniff', 'nosniff '))).not.toBe(cacheName(files, headers));
  });

  it('hashes path\\0content\\0 per file, then _headers\\0 and the headers', async () => {
    const { createHash } = await import('node:crypto');
    const hash = createHash('sha256');
    for (const file of [files[1], files[0]]) {
      hash.update(`${file.path}\0`);
      hash.update(file.content);
      hash.update('\0');
    }
    hash.update('_headers\0');
    hash.update(headers);
    expect(cacheName(files, headers)).toBe(`kozo-tools-app-${hash.digest('hex').slice(0, 12)}`);
  });
});

describe('renderServiceWorker', () => {
  const template = [
    "const CACHE_NAME = '__CACHE_NAME__';",
    'const PRECACHE_URLS = /*__PRECACHE_URLS__*/ [];',
    'const PAGES = /*__PAGES__*/ [];',
    'self.result = { CACHE_NAME, PRECACHE_URLS, PAGES };',
  ].join('\n');
  const values = {
    cacheName: 'kozo-tools-app-abcdefabcdef',
    urls: ['/', '/_astro/a.12345678.js', '/qr'],
    pages: ['/', '/qr'],
  };

  it('fills the three placeholders', () => {
    const result = renderServiceWorker(template, values);
    expect(result.split('\n')).toContain("const CACHE_NAME = 'kozo-tools-app-abcdefabcdef';");
    expect(result).not.toMatch(/__/);
    const self = {};
    new Function('self', result)(self);
    expect(self.result).toEqual({ CACHE_NAME: values.cacheName, PRECACHE_URLS: values.urls, PAGES: values.pages });
  });

  it('fills the real template into valid script', async () => {
    const { readFile } = await import('node:fs/promises');
    const source = await readFile(new URL('../../src/service-worker.js', import.meta.url), 'utf8');
    const result = renderServiceWorker(source, values);
    expect(result.split('\n')).toContain("const CACHE_NAME = 'kozo-tools-app-abcdefabcdef';");
    expect(result).not.toMatch(/__/);
    expect(() => new Function(result)).not.toThrow();
  });

  it('refuses a template without a placeholder', () => {
    expect(() => renderServiceWorker(template.replace('/*__PAGES__*/ ', ''), values)).toThrow();
  });
});

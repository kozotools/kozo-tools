// ビルドの最後に作る dist/sw.js と dist/_headers が、dist の中身と一致することを確かめる。
import { describe, expect, it } from 'vitest';
import { cacheName, precacheList, renderHeaders } from '../../integrations/offline.mjs';
import { distFiles, readDist, readDistBytes } from './helpers.mjs';

const PAGE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types kozo-sw";

const files = await distFiles();
const sw = await readDist('sw.js');
const headers = await readDist('_headers');

/** sw.js の `const NAME = <JSON>;` の行の値。 */
function constant(name) {
  const match = sw.match(new RegExp(`^const ${name} = (.*);$`, 'm'));
  expect(match, name).not.toBeNull();
  return JSON.parse(match[1]);
}

describe('offline build output', () => {
  it('sw.js lists exactly the precachable files and pages', () => {
    expect({ urls: constant('PRECACHE_URLS'), pages: constant('PAGES') }).toEqual(precacheList(files));
    expect(constant('PAGES')).toContain('/');
    expect(constant('PRECACHE_URLS')).not.toContain('/404');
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
  });
});

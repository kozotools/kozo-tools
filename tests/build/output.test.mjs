import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { TOOLS } from '../../src/tools.js';
import { distExists, distFiles, pageReferences, readDist, readDistBytes, urlAttributeCount } from './helpers.mjs';

const files = await distFiles();
const htmlFiles = files.filter((file) => file.endsWith('.html'));

describe('build output', () => {
  it('has pages to check', () => {
    expect(htmlFiles).toContain('index.html');
    expect(htmlFiles).toContain('404.html');
  });

  it('no inline scripts, styles, style or on* attributes', async () => {
    for (const file of htmlFiles) {
      const html = await readDist(file);
      const found = [
        ...html.match(/<script(?![^>]*\ssrc=)[^>]*>/gi) ?? [],
        ...html.match(/<style/gi) ?? [],
        ...html.match(/\sstyle=/gi) ?? [],
        ...html.match(/\son[a-z]+=/gi) ?? [],
      ];
      expect(found, file).toEqual([]);
    }
  });

  it('every file a page loads is a hashed file under /_astro/', async () => {
    for (const file of htmlFiles) {
      const html = await readDist(file);
      const references = pageReferences(html);
      // どの書き方の属性も読めている（引用符の違いなどで取りこぼすと、照合なしに通ってしまう）。
      expect(references.length, file).toBe(urlAttributeCount(html));
      // ページ内のリンク（<a href>）は読み込みではない。行き先は offline.test.mjs が確かめる。
      const loads = references.filter(({ tag, attribute }) => !(tag === 'a' && attribute === 'href'));
      for (const { url } of loads) {
        expect(url, file).toMatch(/^\/_astro\/[^/]+\.[A-Za-z0-9_-]{8}\.(js|css)$/);
        expect(await distExists(url.slice(1)), `${file}: ${url}`).toBe(true);
      }
      // 確かめる対象が実際にある: どのページもスタイルシートを、404 以外のページはモジュールのスクリプトを読み込む。
      const stylesheets = loads.filter(({ tag, rel }) => tag === 'link' && rel === 'stylesheet');
      expect(stylesheets.length, file).toBeGreaterThan(0);
      if (file !== '404.html') {
        const scripts = loads.filter(({ tag, attribute }) => tag === 'script' && attribute === 'src');
        expect(scripts.length, file).toBeGreaterThan(0);
      }
    }
  });

  it('dist holds only the pages, sw.js, _headers and the licenses besides /_astro/', () => {
    const expected = [
      ...TOOLS.map((tool) => `${tool.slug}.html`),
      'index.html',
      '404.html',
      'sw.js',
      '_headers',
      'licenses/lean-qr.txt',
    ];
    expect(files.filter((file) => !file.startsWith('_astro/'))).toEqual(expected.sort());
  });

  it('shipped scripts and styles hold no absolute or protocol-relative URL', async () => {
    const shipped = files.filter((file) => file.startsWith('_astro/') || file === 'sw.js');
    expect(shipped.some((file) => file.endsWith('.js') && file.startsWith('_astro/'))).toBe(true);
    expect(shipped.some((file) => file.endsWith('.css'))).toBe(true);
    expect(shipped).toContain('sw.js');
    const found = [];
    for (const file of shipped) {
      const text = await readDist(file);
      // スキーム付きの URL（https://… など）と、文字列や url( の中の //host。
      for (const match of text.matchAll(/[a-z][a-z0-9+.-]*:\/\/|["'`(]\s*\/\/(?=[^\s/])/gi)) {
        found.push(`${file}: ${text.slice(Math.max(0, match.index - 20), match.index + 40)}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('registered tools and pages match', () => {
    const pages = htmlFiles
      .filter((file) => file !== 'index.html' && file !== '404.html')
      .map((file) => file.replace(/\.html$/, ''));
    expect(new Set(pages)).toEqual(new Set(TOOLS.map((tool) => tool.slug)));
  });

  it('the top page lists every registered tool in order', async () => {
    const html = await readDist('index.html');
    const links = [...html.matchAll(/<a class="k-words__link" href="([^"]*)" aria-describedby="([^"]*)">([^<]*)<\/a>/g)];
    expect(links.map((m) => [m[1], m[3]])).toEqual(TOOLS.map((tool) => ['/' + tool.slug, tool.name]));
    links.forEach((m, i) => {
      const description = html.match(new RegExp(`<span id="${m[2]}"[^>]*>([^<]*)</span>`));
      expect(description?.[1]).toBe(TOOLS[i].description);
    });
  });

  it('pages carry no CSP meta tag', async () => {
    for (const file of htmlFiles) {
      expect(await readDist(file), file).not.toMatch(/http-equiv="Content-Security-Policy"/i);
    }
  });

  it('ships the lean-qr license', async () => {
    const license = await readFile(new URL('../../node_modules/lean-qr/LICENSE', import.meta.url));
    expect(Buffer.compare(await readDistBytes('licenses/lean-qr.txt'), license)).toBe(0);
  });

  it('qr is registered', () => {
    expect(TOOLS.map((tool) => tool.slug)).toContain('qr');
  });

  it('every tool is registered', () => {
    expect(TOOLS.map((tool) => tool.slug)).toEqual([
      'qr', 'json', 'contrast', 'password', 'diff', 'url', 'svg', 'ratio', 'timestamp',
    ]);
  });

  it('site.css keeps only the design system', async () => {
    const source = await readFile(new URL('../../src/styles/site.css', import.meta.url), 'utf8');
    const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/@layer\s+reset\s*,\s*base\s*,\s*components\s*,\s*tools\s*;/);
    expect(css).not.toMatch(/@layer\s+tools\s*\{\s*[^\s}]/);
  });
});

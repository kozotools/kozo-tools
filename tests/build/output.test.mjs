import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { TOOLS } from '../../src/tools.js';
import { distExists, distFiles, readDist, readDistBytes } from './helpers.mjs';

const files = await distFiles();
const htmlFiles = files.filter((file) => file.endsWith('.html'));

function attributes(html, pattern) {
  return [...html.matchAll(pattern)].map((match) => match[1]);
}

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

  it('every referenced script, stylesheet and image is a hashed file under /_astro/', async () => {
    for (const file of htmlFiles) {
      const html = await readDist(file);
      const refs = [
        ...attributes(html, /<script\b[^>]*\ssrc="([^"]*)"/gi),
        ...attributes(html, /<link\b[^>]*\shref="([^"]*)"/gi),
        ...attributes(html, /<img\b[^>]*\ssrc="([^"]*)"/gi),
      ];
      for (const ref of refs) {
        expect(ref, file).toMatch(/^\/_astro\/[^/]+\.[A-Za-z0-9_-]{8}\.(js|css)$/);
        expect(await distExists(ref.slice(1)), `${file}: ${ref}`).toBe(true);
      }
    }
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

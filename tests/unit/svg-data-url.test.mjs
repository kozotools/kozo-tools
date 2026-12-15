// src/lib/svg-data-url.js の単体テスト（DOM を使わないので Node の Vitest で実行する）。
import { test, expect } from 'vitest';
import { cssURL, svgToDataURL } from '../../src/lib/svg-data-url.js';

/** Data URL を Fetch Standard の data: URL の読み方（Node の fetch）で読む。 */
async function read(url) {
  const response = await fetch(url);
  return { type: response.headers.get('content-type'), text: await response.text() };
}

test('URL-encodes only what is not safe in a URL, an HTML attribute or a CSS string', () => {
  expect(svgToDataURL('<svg viewBox="0 0 1 1"/>', 'url')).toBe('data:image/svg+xml,%3Csvg viewBox=%220 0 1 1%22/%3E');
  expect(svgToDataURL(`a-._~!$'()*+,;=:@/? Z9`, 'url')).toBe(`data:image/svg+xml,a-._~!$'()*+,;=:@/? Z9`);
  expect(svgToDataURL('#%"&\\<>[]{}|^`', 'url')).toBe('data:image/svg+xml,%23%25%22%26%5C%3C%3E%5B%5D%7B%7D%7C%5E%60');
  expect(svgToDataURL('a\nb\tc\rd\u0000e\u007F', 'url')).toBe('data:image/svg+xml,a%0Ab%09c%0Dd%00e%7F');
  expect(svgToDataURL('あ😀 ', 'url')).toBe('data:image/svg+xml,%E3%81%82%F0%9F%98%80%C2%A0');
});

test('encodes the UTF-8 bytes as standard padded Base64', () => {
  expect(svgToDataURL('<svg/>', 'base64')).toBe('data:image/svg+xml;base64,PHN2Zy8+');
  expect(svgToDataURL('<', 'base64')).toBe('data:image/svg+xml;base64,PA==');
  expect(svgToDataURL('<>', 'base64')).toBe('data:image/svg+xml;base64,PD4=');
  expect(svgToDataURL('￿>?', 'base64')).toBe('data:image/svg+xml;base64,77+/Pj8=');
});

test('removes surrounding XML whitespace only', () => {
  expect(svgToDataURL(' \r\n\t<svg/>\n ', 'url')).toBe('data:image/svg+xml,%3Csvg/%3E');
  // NBSP や全角スペースは XML の空白ではない。
  expect(svgToDataURL(' <svg/>　', 'url')).toBe('data:image/svg+xml,%C2%A0%3Csvg/%3E%E3%80%80');
  expect(svgToDataURL('', 'url')).toBeNull();
  expect(svgToDataURL(' \n\t\r ', 'base64')).toBeNull();
});

test('lone surrogates become U+FFFD', () => {
  expect(svgToDataURL('a\uD800b', 'url')).toBe('data:image/svg+xml,a%EF%BF%BDb');
  expect(svgToDataURL('\uDC00', 'base64')).toBe('data:image/svg+xml;base64,77+9');
});

test('reads back as the trimmed SVG in either encoding', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg">\n<style>.a{fill:#f00} /* 100% */</style>\n<text>&amp; あ😀</text></svg>';
  for (const encoding of ['url', 'base64']) {
    expect(await read(svgToDataURL(`\n${svg}\n`, encoding))).toEqual({ type: 'image/svg+xml', text: svg });
  }
});

test('wraps the Data URL in a double-quoted CSS url()', () => {
  const url = svgToDataURL(`<svg a="1" b='2'>\\</svg>`, 'url');
  expect(cssURL(url)).toBe(`url("${url}")`);
  expect(url).not.toMatch(/["\\\n]/);
});

test('large inputs convert quickly and in pieces at the binary-string boundary', () => {
  const svg = `<svg>${'<path d="M0 0L10 10"/>あ'.repeat(200_000)}</svg>`;
  const url = svgToDataURL(svg, 'url');
  expect(url.length).toBeGreaterThan(svg.length);
  const base64 = svgToDataURL(svg, 'base64');
  expect(base64).toBe(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
  // 0x8000 バイトちょうど、その前後。
  for (const n of [0x8000 - 1, 0x8000, 0x8000 + 1, 0x10000]) {
    const text = 'x'.repeat(n);
    expect(svgToDataURL(text, 'base64')).toBe(`data:image/svg+xml;base64,${Buffer.from(text).toString('base64')}`);
  }
  // 長い空白の連なりで遅くならない（正規表現の /\s+$/ だと 2 乗の時間がかかる）。
  expect(svgToDataURL(`${' '.repeat(2_000_000)}x${' '.repeat(2_000_000)}`, 'url')).toBe('data:image/svg+xml,x');
  expect(svgToDataURL(`x${' '.repeat(100_000)}y${' '.repeat(100_000)}`, 'url')).toBe(`data:image/svg+xml,x${' '.repeat(100_000)}y`);
});

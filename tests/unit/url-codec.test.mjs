// src/lib/url-codec.js の単体テスト（ブラウザを使わず Node の Vitest で実行する）。
import { test, expect } from 'vitest';
import { PercentEncodingError, decode, encode } from '../../src/lib/url-codec.js';

const FORMATS = ['component', 'uri', 'form'];

/** 変換のエラーを { name, message, index, end } で返す。投げなければ null。 */
function failure(convert) {
  try {
    convert();
    return null;
  } catch (error) {
    return { name: error.name, message: error.message, index: error.index, end: error.end };
  }
}

const ASCII = Array.from({ length: 0x80 }, (_, i) => String.fromCharCode(i));
const kept = (format) => ASCII.filter((char) => encode(char, format) === char).join('');

test('each format keeps exactly its own ASCII characters', () => {
  const alnum = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const sorted = (chars) => [...chars].sort().join('');
  // RFC 3986 の非予約文字。
  expect(sorted(kept('component'))).toBe(sorted(`${alnum}-._~`));
  // 非予約文字と予約文字（gen-delims と sub-delims）。
  expect(sorted(kept('uri'))).toBe(sorted(`${alnum}-._~:/?#[]@!$&'()*+,;=`));
  // application/x-www-form-urlencoded（空白は + になるので、そのままではない）。
  expect(sorted(kept('form'))).toBe(sorted(`${alnum}*-._`));
});

test('other characters become uppercase %XX of their UTF-8 bytes', () => {
  for (const format of FORMATS) {
    expect(encode('日\n\u0000é😀', format)).toBe('%E6%97%A5%0A%00%C3%A9%F0%9F%98%80');
  }
  expect(encode('"<>\\^`{|}', 'uri')).toBe('%22%3C%3E%5C%5E%60%7B%7C%7D');
});

test('spaces are %20, except + in form data', () => {
  expect(encode('a b', 'component')).toBe('a%20b');
  expect(encode('a b', 'uri')).toBe('a%20b');
  expect(encode('a b+', 'form')).toBe('a+b%2B');
});

test('a whole URL keeps existing escapes as written and encodes any other %', () => {
  expect(encode('%41%e3%81%82', 'uri')).toBe('%41%e3%81%82');
  expect(encode('100% %4 %zz %%41', 'uri')).toBe('100%25%20%254%20%25zz%20%25%41');
  expect(encode('%41', 'component')).toBe('%2541');
  expect(encode('%41', 'form')).toBe('%2541');
});

test('form encoding matches URLSearchParams', () => {
  const text = "a b!'()*~-._&=+/?#日本\u0000\n😀";
  expect(encode(text, 'form')).toBe(new URLSearchParams([['k', text]]).toString().slice(2));
});

test('decoding restores every escape, and + only in form data', () => {
  for (const format of FORMATS) {
    expect(decode('%E6%97%A5%e6%9c%ac%2F%25', format)).toBe('日本/%');
  }
  expect(decode('a+b%2B', 'component')).toBe('a+b+');
  expect(decode('a+b%2B', 'uri')).toBe('a+b+');
  expect(decode('a+b%2B', 'form')).toBe('a b+');
  expect(decode('日本 \uD800', 'component')).toBe('日本 \uD800');
});

test('encoding round-trips through decoding', () => {
  const text = "https://例え.jp/パス?q=a b&r=%41#[x] !'()*~ 😀\t";
  expect(decode(encode(text, 'component'), 'component')).toBe(text);
  expect(decode(encode(text, 'form'), 'form')).toBe(text);
});

test('a % without two hex digits is an error at the %', () => {
  for (const [text, index] of [
    ['%', 0],
    ['ab%4', 2],
    ['%zz', 0],
    ['%%41', 0],
    ['%41%g0', 3],
  ]) {
    expect(failure(() => decode(text, 'component'))).toEqual({
      name: 'PercentEncodingError',
      message: '「%」の後に 16 進数 2 桁がありません。',
      index,
      end: index + 1,
    });
  }
});

test('ill-formed UTF-8 is an error over the bytes that still fit', () => {
  for (const [text, bytes, index = 0] of [
    ['%80', '%80'], // 続きのバイトから始まる
    ['%C0%80', '%C0'], // 冗長な表現
    ['%C1%BF', '%C1'],
    ['%E3%81', '%E3%81'], // 途中で終わる
    ['x%E3%81x', '%E3%81', 1],
    ['%E3%81%', '%E3%81'],
    ['%E3%28', '%E3'], // 続きのバイトでない
    ['%E0%9F%BF', '%E0'], // 冗長な 3 バイト
    ['%ED%A0%80', '%ED'], // サロゲート
    ['%F0%8F%BF%BF', '%F0'], // 冗長な 4 バイト
    ['%F4%90%80%80', '%F4'], // U+10FFFF を超える
    ['%F5%80%80%80', '%F5'],
    ['%FF', '%FF'],
    ['%F0%9F%98', '%F0%9F%98'],
    ['%41%C3', '%C3', 3],
  ]) {
    expect(failure(() => decode(text, 'component')), text).toEqual({
      name: 'PercentEncodingError',
      message: `「${bytes}」は UTF-8 として読めません。`,
      index,
      end: index + bytes.length,
    });
  }
});

test('the boundaries of well-formed UTF-8 decode', () => {
  expect(decode('%C2%80%DF%BF', 'component')).toBe('\u0080߿');
  expect(decode('%E0%A0%80%ED%9F%BF%EE%80%80%EF%BF%BF', 'component')).toBe('ࠀ퟿￿');
  expect(decode('%F0%90%80%80%F4%8F%BF%BF', 'component')).toBe('\u{10000}\u{10FFFF}');
});

test('the first error wins', () => {
  expect(failure(() => decode('%E3%81%82%zz%80', 'component'))?.index).toBe(9);
  expect(failure(() => decode('%80%zz', 'component'))?.index).toBe(0);
});

test('a lone surrogate cannot be encoded', () => {
  expect(failure(() => encode('ab\uD800c', 'component'))).toEqual({
    name: 'PercentEncodingError',
    message: '対になっていないサロゲート U+D800 は UTF-8 にできません。',
    index: 2,
    end: 3,
  });
  expect(failure(() => encode('😀\uDC00', 'form'))?.index).toBe(2);
  expect(failure(() => encode('\uDBFF', 'uri'))?.index).toBe(0);
  expect(encode('😀', 'component')).toBe('%F0%9F%98%80');
});

test('errors are PercentEncodingError, a SyntaxError', () => {
  let error;
  try {
    decode('%', 'component');
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(PercentEncodingError);
  expect(error).toBeInstanceOf(SyntaxError);
});

test('an unknown format is a RangeError', () => {
  expect(() => encode('a', 'nope')).toThrow(RangeError);
  expect(() => decode('a', 'toString')).toThrow(RangeError);
});

test('large inputs convert quickly', () => {
  const text = 'あ a/'.repeat(1_000_000);
  for (const format of FORMATS) {
    const encoded = encode(text, format);
    expect(decode(encoded, format)).toBe(text);
  }
});

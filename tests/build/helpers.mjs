import { access, readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../../dist/', import.meta.url));

/** dist の全ファイル（dist 相対・`/` 区切り・ソート済み）。 */
export async function distFiles() {
  const entries = await readdir(DIST, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath.slice(DIST.length)}/${entry.name}`.replace(/^\//, '').replaceAll('\\', '/'))
    .sort();
}

/** dist の中のファイルを文字列で読む。 */
export function readDist(path) {
  return readFile(DIST + path, 'utf8');
}

/** dist の中のファイルをバイト列で読む。 */
export function readDistBytes(path) {
  return readFile(DIST + path);
}

/** URL を値に持つ属性（引用符の有無と種類を問わない）。 */
const URL_ATTRIBUTE =
  /\s(src|href|srcset|poster|data|action|formaction|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;

/** 属性の書き方を問わず、URL を値に持つ属性の名前が現れる回数。 */
const URL_ATTRIBUTE_NAME = /\s(?:src|href|srcset|poster|data|action|formaction|xlink:href)\s*=/gi;

/**
 * ページの開始タグにある、URL を値に持つ属性をすべて読む。
 * @param {string} html
 * @returns {{ tag: string, rel: string | null, attribute: string, url: string }[]}
 */
export function pageReferences(html) {
  const references = [];
  for (const [, tag, attributes] of html.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)>/gi)) {
    const rel = attributes.match(/\srel\s*=\s*["']?([^"'\s>]*)/i)?.[1].toLowerCase() ?? null;
    for (const match of attributes.matchAll(URL_ATTRIBUTE)) {
      references.push({
        tag: tag.toLowerCase(),
        rel,
        attribute: match[1].toLowerCase(),
        url: match[2] ?? match[3] ?? match[4],
      });
    }
  }
  return references;
}

/** ページの中で URL を値に持つ属性の名前が現れる回数（pageReferences が取りこぼしていないかの照合用）。 */
export function urlAttributeCount(html) {
  return html.match(URL_ATTRIBUTE_NAME)?.length ?? 0;
}

/** dist の中にファイルがあるか。 */
export async function distExists(path) {
  return access(DIST + path).then(() => true, () => false);
}

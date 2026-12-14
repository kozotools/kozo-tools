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

/** dist の中にファイルがあるか。 */
export async function distExists(path) {
  return access(DIST + path).then(() => true, () => false);
}

// Service Worker のキャッシュ名（CACHE_NAME）を、実行時に使うファイルの内容から決める開発用スクリプト。
//
//   node scripts/sw-version.mjs          現在の値と、あるべき値を表示する（ずれていれば終了コード 1）
//   node scripts/sw-version.mjs --write  sw.js の CACHE_NAME を、あるべき値に書き換える
//
// 実行時のファイル = ルートの *.html（各ツールのページ）と css/、js/ 配下のファイル（*.LICENSE を除く）。
// どれか 1 つでも中身が変われば CACHE_NAME が変わり、新しい Service Worker が一式をまとめて入れ替える。
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const CACHE_NAME_PATTERN = /const CACHE_NAME = '([^']+)';/;

async function listFiles(dir) {
    const entries = await readdir(join(ROOT, dir), { withFileTypes: true, recursive: true });
    return entries
        .filter((entry) => entry.isFile())
        .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)).split(sep).join('/'));
}

/** 実行時に使うファイル（リポジトリのルートからの相対パス、ソート済み）。 */
export async function runtimeFiles() {
    const pages = (await readdir(ROOT, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
        .map((entry) => entry.name);
    const files = [...pages, ...(await listFiles('css')), ...(await listFiles('js'))];
    return files.filter((file) => !file.endsWith('.LICENSE')).sort();
}

/** 実行時のファイルの内容から求めた、あるべき CACHE_NAME。 */
export async function expectedCacheName() {
    const hash = createHash('sha256');
    for (const file of await runtimeFiles()) {
        hash.update(`${file}\0`);
        hash.update(await readFile(join(ROOT, file)));
        hash.update('\0');
    }
    return `kozo-tools-app-${hash.digest('hex').slice(0, 12)}`;
}

/** sw.js に書かれている CACHE_NAME。 */
export async function currentCacheName() {
    const source = await readFile(join(ROOT, 'sw.js'), 'utf8');
    return source.match(CACHE_NAME_PATTERN)?.[1] ?? null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const expected = await expectedCacheName();
    const current = await currentCacheName();
    if (process.argv.includes('--write')) {
        const path = join(ROOT, 'sw.js');
        const source = await readFile(path, 'utf8');
        if (!CACHE_NAME_PATTERN.test(source)) throw new Error('sw.js に CACHE_NAME が見つかりません');
        await writeFile(path, source.replace(CACHE_NAME_PATTERN, `const CACHE_NAME = '${expected}';`));
        console.log(`CACHE_NAME: ${current} → ${expected}`);
    } else {
        console.log(`current:  ${current}\nexpected: ${expected}`);
        if (current !== expected) process.exitCode = 1;
    }
}

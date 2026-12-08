// sw.js の CACHE_NAME と PRECACHE_URLS が、出荷する実行時のファイルと合っていることを確かめる
// （ファイルを読むだけなので、ブラウザを使わず Node の Vitest で実行する）。
import { test, expect } from 'vitest';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT, currentCacheName, expectedCacheName, runtimeFiles } from '../../scripts/sw-version.mjs';

test('cache name matches the content hash of the runtime files', async () => {
  // ずれている場合は `npm run update-sw` で sw.js を更新する。
  expect(await currentCacheName()).toBe(await expectedCacheName());
});

test('precache list matches the shipped runtime files', async () => {
  const source = await readFile(join(ROOT, 'sw.js'), 'utf8');
  const list = source.match(/PRECACHE_URLS\s*=\s*\[([^\]]*)\]/);
  expect(list, 'sw.js に PRECACHE_URLS がありません').not.toBeNull();
  const precached = [...list[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
  const runtime = (await runtimeFiles()).map((file) => `./${file}`);
  expect(precached).toEqual(['./', ...runtime].sort());
});

import { test, expect } from '@playwright/test';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, relative, sep } from 'node:path';
import { openApp, getViolations } from './helpers/page.mjs';
import { decodeQR, generateVia } from './helpers/qr.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CACHE_NAME = 'kozo-tools-v1';

/** アプリを開き、Service Worker の制御下で読み込み直す。 */
async function openControlled(page) {
  const opened = await openApp(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  return opened;
}

async function listFiles(dir) {
  const entries = await readdir(join(ROOT, dir), { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)).split(sep).join('/'));
}

test('registers the service worker without CSP violations', async ({ page }) => {
  await openControlled(page);
  expect(await getViolations(page)).toEqual([]);
});

test('works offline after the first visit', async ({ page, context }) => {
  await openControlled(page);
  await context.setOffline(true);
  await page.reload();
  await generateVia(page, 'オフライン', 'enter');
  await expect(page.locator('#qr-canvas')).toBeVisible();
  expect((await decodeQR(page)).text).toBe('オフライン');
});

test('offline navigation with query string serves the app', async ({ page, context }) => {
  await openControlled(page);
  await context.setOffline(true);
  await page.goto('./?utm_source=x');
  await expect(page.getByRole('button', { name: '生成' })).toBeVisible();
});

test('does not hijack navigation to other paths in scope', async ({ page }) => {
  await openControlled(page);
  const response = await page.goto('./CLAUDE.md');
  expect(response.status()).toBe(200);
  await expect(page.getByRole('button', { name: '生成' })).toHaveCount(0);
});

test('keeps only the current cache', async ({ page }) => {
  await openControlled(page);
  expect(await page.evaluate(() => caches.keys())).toEqual([CACHE_NAME]);
});

test('precache list matches the shipped runtime files', async () => {
  const source = await readFile(join(ROOT, 'sw.js'), 'utf8');
  const list = source.match(/PRECACHE_URLS\s*=\s*\[([^\]]*)\]/);
  expect(list, 'sw.js に PRECACHE_URLS がありません').not.toBeNull();
  const precached = [...list[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
  const runtime = ['index.html', ...(await listFiles('css')), ...(await listFiles('js'))]
    .filter((file) => !file.endsWith('.LICENSE'))
    .map((file) => `./${file}`);
  expect(precached).toEqual(['./', ...runtime].sort());
  expect(source).toContain(`'${CACHE_NAME}'`);
});

test('removes only its own older caches on activate', async ({ page, context }) => {
  // 旧バージョンと、同じオリジンの別サイト（kozotools.github.io の他リポジトリ）のキャッシュを
  // 作ってから、Service Worker のスクリプトを渡す。
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  await context.route('**/sw.js', async (route) => {
    await gate;
    await route.continue();
  });
  await openApp(page);
  await page.evaluate(() => Promise.all([caches.open('kozo-tools-v0'), caches.open('other-site-cache')]));
  release();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(async () => (await page.evaluate(() => caches.keys())).sort())
    .toEqual([CACHE_NAME, 'other-site-cache']);
});

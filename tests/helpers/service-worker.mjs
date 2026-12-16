// Service Worker の制御下でページを開くヘルパー（オフラインのテストが使う）。
import { openApp } from './page.mjs';

/**
 * アプリ（トップページ）を開き、Service Worker の制御下で読み込み直す。
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<{ requests: import('@playwright/test').Request[] }>}
 */
export async function openControlled(page) {
  const opened = await openApp(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  return opened;
}

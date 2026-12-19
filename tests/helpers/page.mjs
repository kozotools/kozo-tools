// ページを開き、そのページが出したリクエストと CSP 違反を記録するためのヘルパー。
import { expect } from '@playwright/test';

/**
 * CSP 違反の記録を仕込んでから、アプリのページ（既定は baseURL のトップ）を開く。
 * @param {import('@playwright/test').Page} page
 * @param {string} [path] baseURL からの相対パス
 * @returns {Promise<{ requests: import('@playwright/test').Request[] }>}
 */
export async function openApp(page, path = './') {
  const requests = [];
  // Service Worker が出すリクエストも含めるため、コンテキスト単位で記録する。
  page.context().on('request', (request) => requests.push(request));
  await page.addInitScript(() => {
    window.__violations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      window.__violations.push(`${event.effectiveDirective} ${event.blockedURI}`);
    });
  });
  await page.goto(path);
  return { requests };
}

/**
 * これまでに記録された CSP 違反を返す。
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<string[]>}
 */
export async function getViolations(page) {
  return page.evaluate(() => window.__violations ?? []);
}

/**
 * 入力（markers）がリクエスト・ページの URL・ストレージのどこにも出ていないことを確かめる。
 * data: URL（SVG のプレビュー）は端末の外に出ないので見ない。
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').Request[]} requests openApp が返した記録
 * @param {string[]} markers
 */
export async function expectInputNotLeaked(page, requests, markers) {
  await page.waitForTimeout(300);
  for (const request of requests) {
    if (request.url().startsWith('data:')) continue;
    const url = decodeURIComponent(request.url());
    for (const marker of markers) {
      expect(url).not.toContain(marker);
      expect(request.postData() ?? '').not.toContain(marker);
    }
  }
  const { pathname, search, hash } = new URL(page.url());
  expect(search + hash).toBe('');
  for (const marker of markers) expect(decodeURIComponent(pathname)).not.toContain(marker);
  const stored = await page.evaluate(async () => [
    localStorage.length,
    sessionStorage.length,
    document.cookie,
    (await indexedDB.databases()).length,
  ]);
  expect(stored).toEqual([0, 0, '', 0]);
}

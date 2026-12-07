// ページを開き、そのページが出したリクエストと CSP 違反を記録するためのヘルパー。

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

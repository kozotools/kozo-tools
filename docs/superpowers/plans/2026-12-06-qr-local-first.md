# QR コード生成のローカルファースト化 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** QR KOZO のフォームでの QR 生成を、外部通信ゼロ・入力を保存しない・オフライン対応の構成に作り直し、それ以外のツールを削除する。

**Architecture:** ビルド不要の静的ページ。外部ライブラリは、同梱した lean-qr（ES モジュール）だけにする。`<meta>` の CSP で他オリジンへの通信を禁止する。Service Worker（stale-while-revalidate）でオフライン対応する。検証は、開発専用の Playwright と jsQR で行う。

**Tech Stack:** HTML / CSS（`@layer`、`light-dark()`）/ ES モジュール、lean-qr 2.7.4、Service Worker、Trusted Types。テストは Playwright 1.63.0（Chromium）と jsQR 1.4.0。

**Spec:** `docs/superpowers/specs/2026-12-06-qr-local-first-design.md`

## Global Constraints

- 他オリジンへのリクエストは 0 件にする（CDN、フォント、API のいずれも不可）。
- 入力内容をネットワーク、ストレージ、URL、履歴、フォーム履歴に残さない。
- サイト自体はビルド不要。`package.json` は開発時のテスト専用（`"private": true`）。
- パスはすべて相対パスにする。サイトは `/kozo-tools/` 配下で配信される。
- Baseline の目標は Widely available。より新しい機能は、未対応でも壊れない使い方に限る。
- インラインの `<script>`、`<style>`、`style=` 属性、`on*=` 属性は書かない。
- 次の API は使わない: `innerHTML`、`outerHTML`、`insertAdjacentHTML`、`document.write`、`eval`、文字列を渡す `setTimeout`。DOM の操作は `textContent` と `createElement` で行う。
- `js/vendor/lean-qr.js` は npm `lean-qr@2.7.4` の `index.mjs` を無改変で置く。同じ場所に `js/vendor/lean-qr.LICENSE` も置く。
- CSP（`<head>` の最初の子要素。1 行に書く）:
  `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'; trusted-types kozo-sw`
- `connect-src 'none'` で Service Worker の登録や更新に CSP 違反が出た場合だけ、`'self'` に緩めてよい。その場合は理由をコミットメッセージに書く。
- UI 文言は次のとおり固定する。
  - `<title>`: `QR KOZO - Kozo Tools`
  - 見出し: h1 `Kozo Tools`＋`<span>(仮)</span>`、h2 `QR KOZO`
  - リード文: `入力内容はこの端末の中だけで処理され、どこにも送信されません。`
  - ラベル: `URL またはテキスト`
  - ボタン: `生成`
  - 成功時: `QR コードを生成しました。`
  - 空のとき: `URL またはテキストを入力してください。`（先頭に `role="img" aria-label="エラー"` のアイコン）
  - 長すぎるとき: `エラー: テキストが長すぎるため、QR コードを生成できません。`
  - noscript: `この機能を使うには JavaScript を有効にしてください。`
  - canvas の `aria-label`: `入力したテキストの QR コード`
  - フッター: `©2014 Kozo Tools / hiz.`
- Modern Web Guidance のガイドは `npx modern-web-guidance@latest retrieve <id>` で読む。volatile 機能は開放しない。

## Review Focus

- 前後に空白がある入力: 空白を除いた内容で生成する（現行の `$.trim` と同じ）。空白だけの入力は「空」として扱う → Task 2 のテスト `trims surrounding whitespace` と `whitespace-only input is treated as empty`。
- 長すぎる入力のあとに、正しい入力を送信: 前のエラーが消えて QR が出る。長すぎる入力の時点では、前の QR が残らない → Task 2 のテスト `overflow clears previous QR and recovers`。
- ダークモード: QR は白地に黒のまま、読み取れる → Task 2 のテスト `QR stays black on white in dark mode`。
- オフライン時に、クエリ付き URL（例: `?utm_source=x`）でアクセス: ページが表示される → Task 3 のテスト `offline navigation with query string serves the app`。
- `/kozo-tools/` 配下での配信: 絶対パス（`/css/...`）が混ざると壊れる → テスト用サーバーを `/kozo-tools/` 配下で配信して検出する（Task 1）。

---

### Task 1: テスト基盤と、外部依存のないページ骨格

旧ツール、jQuery、Pure.css、Google Fonts、qrcodejs、`img/` を削除する。CSP 付きの新しい `index.html` と、自前の CSS に置き換える。

**Files:**
- Create: `package.json`, `playwright.config.mjs`, `tests/static-server.mjs`, `tests/helpers/page.mjs`, `tests/privacy.spec.mjs`, `.gitignore`, `.nojekyll`（空ファイル）
- Rewrite: `index.html`, `css/main.css`, `js/main.js`（この時点では空のモジュール。コメント 1 行だけ）
- Delete: `img/img_tutorial_01.gif`, `img/img_tutorial_02.gif`

**Interfaces:**
- Produces:
  - `tests/static-server.mjs`: `node tests/static-server.mjs` で、リポジトリのルートを `http://127.0.0.1:${PORT ?? 4173}/kozo-tools/` として配信する。
    - `/` は `/kozo-tools/` にリダイレクトする。
    - `.mjs` と `.js` は `text/javascript` で返す。
    - リポジトリ外へのパス（`..`）は 404 にする。
  - `playwright.config.mjs`:
    - `baseURL`: `http://127.0.0.1:4173/kozo-tools/`
    - `webServer`: 上記のサーバー。`reuseExistingServer: !process.env.CI`
    - Chromium のみ。`trace: 'off'`
  - `tests/helpers/page.mjs`:
    - `export async function openApp(page): Promise<{ requests: import('@playwright/test').Request[], violations: string[] }>`
      - 先に `addInitScript` で、`securitypolicyviolation` を `window.__violations` に記録する。
      - `page.on('request')` で全リクエストを集め、`./` を開く。
      - `violations` は、呼び出し時点の配列への参照を返す。
    - `export async function getViolations(page): Promise<string[]>`
  - `index.html` の DOM（Task 2 が使う）:
    - `form#qr-form`（`novalidate` は付けない）
    - `label[for=qr-text]`
    - `input#qr-text`
      - 属性: `name="text" type="text" inputmode="url" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" autocomplete="off" required pattern=".*\S.*" data-error="qr-text-error" aria-invalid="false"`
    - `div#qr-text-error.error-msg`（空のときの文言を入れる）
    - `button[type=submit]`
    - `canvas#qr-canvas[hidden][role=img][aria-label="入力したテキストの QR コード"]`
    - `p#qr-status[role=status]`
    - `<noscript>`
    - スクリプトは `<script type="module" src="js/main.js">` だけ。

- [ ] **Step 1: 開発用の依存とサーバーを用意する**

  - `package.json`:
    - `{"private": true, "type": "module", "scripts": {"test": "playwright test"}}`
    - devDependencies は `"@playwright/test": "1.63.0"` と `"jsqr": "1.4.0"`（どちらも完全固定）
  - `.gitignore`: `node_modules/`、`test-results/`、`playwright-report/`
  - `npm install` を実行する。
  - 上の Interfaces どおりに、`tests/static-server.mjs` と `playwright.config.mjs` を作る。

- [ ] **Step 2: 失敗するテストを書く（`tests/privacy.spec.mjs`）**

```js
test('loads without any cross-origin request', async ({ page, baseURL }) => {
  const { requests } = await openApp(page);
  await page.waitForLoadState('networkidle');
  const foreign = requests.map(r => r.url()).filter(u => new URL(u).origin !== new URL(baseURL).origin);
  expect(foreign).toEqual([]);
});
test('has no CSP violations on load', async ({ page }) => {
  await openApp(page); await page.waitForLoadState('networkidle');
  expect(await getViolations(page)).toEqual([]);
});
test('declares the CSP as the first child of head', async ({ page }) => {
  await openApp(page);
  const meta = await page.evaluate(() => {
    const el = document.head.firstElementChild;
    return { equiv: el.getAttribute('http-equiv'), content: el.getAttribute('content') };
  });
  expect(meta.equiv).toBe('Content-Security-Policy');
  expect(meta.content).toBe(CSP); // Global Constraints の文字列をそのまま定数に
});
test('legacy tools and loader are gone', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);
  await expect(page.locator('#dialog, #loader, #fade, #mask')).toHaveCount(0);
  await expect(page.getByText('Dokodemo QR KOZO')).toHaveCount(0);
  await expect(page.getByText('Cookie KOZO')).toHaveCount(0);
});
test('shows the form with fixed copy', async ({ page }) => {
  await openApp(page);
  await expect(page).toHaveTitle('QR KOZO - Kozo Tools');
  await expect(page.getByLabel('URL またはテキスト')).toBeVisible();
  await expect(page.getByRole('button', { name: '生成' })).toBeVisible();
  await expect(page.getByText('入力内容はこの端末の中だけで処理され、どこにも送信されません。')).toBeVisible();
});
```

- [ ] **Step 3: テストを実行し、失敗することを確認する**

  - 実行: `npx playwright test tests/privacy.spec.mjs --trace off`
  - 期待: FAIL（CDN へのリクエスト、CSP の meta がない、旧ツールが残っている）

- [ ] **Step 4: `index.html` と `css/main.css` を書き直し、`js/main.js` を空のモジュールにして、`img/` を削除する**

  - `<head>` の並び: CSP の meta → `<meta charset="utf-8">` → `<meta name="viewport" content="width=device-width,initial-scale=1">` → `<meta name="color-scheme" content="light dark">` → `<meta name="referrer" content="no-referrer">` → `<title>` → `<link rel="stylesheet" href="css/main.css">` → `<script type="module" src="js/main.js">`
  - ランドマークは `<header>`、`<main>`、`<footer>`。
  - CSS は、Modern Web Guidance の `css`、`dark-mode`、`forms`、`required-field-feedback` に沿って書く。
    - `@layer reset, base, components;`
    - `:root` にトークンを置き、`color-scheme: light dark` と `light-dark()` を使う。`light-dark()` 未対応のブラウザ向けに、`prefers-color-scheme` の代替を用意する。
    - フォントは `system-ui, sans-serif`。
    - 上端の線は `5px solid #049DBF`。
    - フォーカスは `:focus-visible` と `outline`。
    - タップ領域は `min-block-size: 48px`。入力欄は `font-size: max(1rem, 1em)`。
    - `.error-msg` は通常は非表示にし、`#qr-text:user-invalid ~ .error-msg` で表示する。
    - `#qr-canvas` は `inline-size: 250px; image-rendering: pixelated;`
  - ローダーとフェードは作らない。

- [ ] **Step 5: テストを実行し、通ることを確認する**

  - 実行: `npx playwright test tests/privacy.spec.mjs --trace off`
  - 期待: 5 件 PASS

- [ ] **Step 6: コミットする**

  - `git add -A`（`node_modules` は `.gitignore` で除外される）
  - コミットメッセージ: `feat: 外部依存をなくしたページ骨格とテスト基盤を追加`

---

### Task 2: フォームでの QR 生成（lean-qr 同梱）

**Files:**
- Create: `js/vendor/lean-qr.js`, `js/vendor/lean-qr.LICENSE`, `tests/helpers/qr.mjs`, `tests/qr.spec.mjs`
- Modify: `js/main.js`, `css/main.css`（必要な場合）

**Interfaces:**
- Consumes: Task 1 の DOM の id と、`openApp` / `getViolations`。
- Produces:
  - `js/main.js`（ES モジュール）
    - `export function renderQR(canvas: HTMLCanvasElement, text: string): void`
      - `generate(text)` → `toCanvas(canvas, { on: [0,0,0,255], off: [255,255,255,255], pad: 4 })` で描く。
      - 容量超過のときは、lean-qr の例外をそのまま投げる。
    - フォームの `submit` を処理する。
  - `tests/helpers/qr.mjs`
    - `export async function decodeQR(page): Promise<{ text: string, bytes: number[] }>`
      - `#qr-canvas` を、ページ内で 8 倍に拡大した canvas（`imageSmoothingEnabled = false`）に描き直し、`getImageData` を取り出す。
      - Node 側の jsQR でデコードする。デコードできなければ例外を投げる。
    - `export async function generateVia(page, text: string, how: 'enter' | 'click'): Promise<void>`

- [ ] **Step 1: lean-qr を同梱する**

  - `npm pack lean-qr@2.7.4` で取得し、`package/index.mjs` → `js/vendor/lean-qr.js`（`.mjs` ではなく `.js` にする。GitHub Pages の MIME タイプ対策）、`package/LICENSE` → `js/vendor/lean-qr.LICENSE` にコピーする。
  - `sha512` をメモする。
  - 取得したファイルはスクラッチ領域に展開する。リポジトリ内には展開しない。

- [ ] **Step 2: 失敗するテストを書く（`tests/qr.spec.mjs`）**

```js
for (const text of ['https://kozotools.github.io/kozo-tools/', 'こんにちは、世界', '𠮷野家で🍣']) {
  test(`round-trips ${text}`, async ({ page }) => {
    await openApp(page); await generateVia(page, text, 'enter');
    const { text: got, bytes } = await decodeQR(page);
    expect(got).toBe(text);
    expect(bytes.slice(0, 3)).not.toEqual([0xEF, 0xBB, 0xBF]);
    await expect(page.locator('#qr-status')).toHaveText('QR コードを生成しました。');
  });
}
test('button click generates and does not navigate', async ({ page }) => {
  await openApp(page); const url = page.url();
  await generateVia(page, 'abc', 'click');
  expect((await decodeQR(page)).text).toBe('abc'); expect(page.url()).toBe(url);
});
test('input never appears in any request', async ({ page }) => {
  const { requests } = await openApp(page); const marker = 'kozo-secret-7f3a';
  await generateVia(page, marker, 'enter'); await page.waitForTimeout(300);
  for (const r of requests) { expect(r.url()).not.toContain(marker); expect(r.postData() ?? '').not.toContain(marker); }
  expect(page.url()).not.toContain(marker);
});
test('nothing is stored', async ({ page }) => {
  await openApp(page); await generateVia(page, 'store-check', 'enter');
  expect(await page.evaluate(async () => [localStorage.length, sessionStorage.length, document.cookie, (await indexedDB.databases()).length])).toEqual([0, 0, '', 0]);
});
test('trims surrounding whitespace', async ({ page }) => {
  await openApp(page); await generateVia(page, '  https://example.com/  ', 'enter');
  expect((await decodeQR(page)).text).toBe('https://example.com/');
});
for (const value of ['', '   ']) {
  test(`whitespace-only input is treated as empty (${JSON.stringify(value)})`, async ({ page }) => {
    await openApp(page); await generateVia(page, value, 'click');
    await expect(page.locator('#qr-canvas')).toBeHidden();
    await expect(page.locator('#qr-text')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#qr-text-error')).toBeVisible();
    await expect(page.locator('#qr-text-error')).toContainText('URL またはテキストを入力してください。');
  });
}
test('overflow clears previous QR and recovers', async ({ page }) => {
  await openApp(page); await generateVia(page, 'first', 'enter');
  await generateVia(page, 'あ'.repeat(3000), 'enter');
  await expect(page.locator('#qr-canvas')).toBeHidden();
  await expect(page.locator('#qr-status')).toHaveText('エラー: テキストが長すぎるため、QR コードを生成できません。');
  await generateVia(page, 'second', 'enter');
  expect((await decodeQR(page)).text).toBe('second');
  await expect(page.locator('#qr-status')).toHaveText('QR コードを生成しました。');
});
test('regenerating replaces the previous QR', async ({ page }) => {
  await openApp(page); await generateVia(page, 'A', 'enter'); await generateVia(page, 'B', 'enter');
  await expect(page.locator('canvas')).toHaveCount(1);
  expect((await decodeQR(page)).text).toBe('B');
});
test('QR stays black on white in dark mode', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page); await generateVia(page, 'dark', 'enter');
  expect((await decodeQR(page)).text).toBe('dark');
  expect(await page.evaluate(() => Array.from(document.querySelector('#qr-canvas').getContext('2d').getImageData(0, 0, 1, 1).data))).toEqual([255, 255, 255, 255]);
});
test('no CSP violations while generating', async ({ page }) => {
  await openApp(page); await generateVia(page, '𠮷野家で🍣', 'enter');
  expect(await getViolations(page)).toEqual([]);
});
```

- [ ] **Step 3: テストを実行し、失敗することを確認する**

  - 実行: `npx playwright test tests/qr.spec.mjs --trace off`
  - 期待: FAIL（`js/main.js` が空なので、QR が描画されない）

- [ ] **Step 4: `js/main.js` を実装する**

  - `import { generate } from './vendor/lean-qr.js';`
  - Enter 用の `keydown` ハンドラーは書かない。Enter はブラウザ標準の暗黙送信に任せる（`ime-safe-enter-submit`）。
  - 空の入力と空白だけの入力は、`required` と `pattern=".*\S.*"` でブラウザ標準の検証に任せる。無効なときは `submit` が発火せず、`:user-invalid` が成立する。
  - `invalid` イベントでの処理: QR を隠し、状態欄を空にする。
  - `submit` での処理:
    1. `preventDefault()` する。
    2. `value.trim()` を `renderQR` に渡す。
       - 成功: canvas を表示し、成功の文言を出す。
       - 例外: canvas を隠し、長すぎるときの文言を出す。
  - `aria-invalid` と `aria-describedby` の同期は、`required-field-feedback` の `syncAria` と `linkError` の方式に従う。
    - 対象は `invalid`、`input`、`focusout` の各イベント。`:user-invalid` に一致するかで判定する。
    - `invalid` の時点で `:user-invalid` がまだ成立していなければ、次のタスク（`setTimeout(fn, 0)`）で判定する。

- [ ] **Step 5: テストを実行し、通ることを確認する**

  - 実行: `npx playwright test --trace off`
  - 期待: `privacy` と `qr` が全件 PASS

- [ ] **Step 6: コミットする**

  - コミットメッセージ: `feat: lean-qr による端末内での QR 生成を実装`
  - 本文に、lean-qr のバージョンと sha512 を書く。

---

### Task 3: Service Worker によるオフライン対応とドキュメント更新

**Files:**
- Create: `sw.js`, `js/sw-register.js`, `tests/offline.spec.mjs`
- Modify: `js/main.js`（`import './sw-register.js';` を追加）、`CLAUDE.md`

**Interfaces:**
- Consumes: Task 1・2 のファイル一式と、`openApp`、`generateVia`、`decodeQR`、`getViolations`。
- Produces:
  - `sw.js`（クラシックスクリプト）
    - `const CACHE_NAME = 'kozo-tools-v1';`
    - `const PRECACHE_URLS = ['./', './index.html', './css/main.css', './js/main.js', './js/sw-register.js', './js/vendor/lean-qr.js'];`
  - `js/sw-register.js`
    - `export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | undefined>`
    - モジュールの読み込み時に、1 回だけ呼ぶ。

- [ ] **Step 1: 失敗するテストを書く（`tests/offline.spec.mjs`）**

```js
async function openControlled(page) {
  const ctx = await openApp(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  return ctx;
}
test('registers the service worker without CSP violations', async ({ page }) => {
  await openControlled(page);
  expect(await getViolations(page)).toEqual([]);
});
test('works offline after the first visit', async ({ page, context }) => {
  await openControlled(page); await context.setOffline(true);
  await page.reload(); await generateVia(page, 'オフライン', 'enter');
  expect((await decodeQR(page)).text).toBe('オフライン');
});
test('offline navigation with query string serves the app', async ({ page, context }) => {
  await openControlled(page); await context.setOffline(true);
  await page.goto('./?utm_source=x');
  await expect(page.getByRole('button', { name: '生成' })).toBeVisible();
});
test('does not hijack navigation to other paths in scope', async ({ page }) => {
  await openControlled(page);
  const res = await page.goto('./CLAUDE.md');
  expect(res.status()).toBe(200);
  await expect(page.getByRole('button', { name: '生成' })).toHaveCount(0);
});
test('keeps only the current cache', async ({ page }) => {
  await openControlled(page);
  expect(await page.evaluate(() => caches.keys())).toEqual(['kozo-tools-v1']);
});
test('precache list matches the shipped files', async () => {
  // sw.js の PRECACHE_URLS を正規表現で抜き出す。
  // リポジトリ内の index.html、css/**、js/** の一覧（LICENSE を除く）に './' を加えたものと、集合として一致させる。
});
test('removes caches of older versions on activate', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => caches.open('kozo-tools-v0'));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await expect.poll(() => page.evaluate(() => caches.keys())).toEqual(['kozo-tools-v1']);
});
```

  - 最後のテストについて: キャッシュの事前作成が SW の初回 `activate` より先に行われるよう、必要なら `addInitScript` などで順序を調整する。

- [ ] **Step 2: テストを実行し、失敗することを確認する**

  - 実行: `npx playwright test tests/offline.spec.mjs --trace off`
  - 期待: FAIL（SW がない）

- [ ] **Step 3: `js/sw-register.js` を実装する**

  - `trustedTypes` がなければ、tinyfill（`{ createPolicy: (name, rules) => rules }`）を使う。
  - ポリシー `kozo-sw` の `createScriptURL` は、`'./sw.js'` 以外で `TypeError` を投げる。
  - `'serviceWorker' in navigator` が偽のときと、`isSecureContext` が偽のときは `undefined` を返す。
  - 登録は `register(policy.createScriptURL('./sw.js'))` で行う。失敗しても例外を外に出さず、`undefined` を返す。

- [ ] **Step 4: `sw.js` を実装する**

  - `install`: `PRECACHE_URLS` を `CACHE_NAME` にプリキャッシュする。
  - `activate`: `CACHE_NAME` 以外のキャッシュを削除し、`clients.claim()` を呼ぶ。
  - `fetch`: 同一オリジンの GET だけを扱う。
    - ナビゲーション: パス名がスコープの `./` または `./index.html` のときだけ、キャッシュの `./` を返し、裏で `./` を更新する。オフラインでキャッシュもない場合は、ネットワークの結果（エラー）を返す。
      - スコープ内の他のパスへのナビゲーションには `respondWith` しない。
    - それ以外: クエリを除いた URL でキャッシュを探す。あれば返し、裏で再取得して更新する（stale-while-revalidate）。なければネットワークから取得し、成功（`ok`）したらキャッシュする。
    - 裏の再取得は `event.waitUntil` に渡す。
  - `skipWaiting` は使わない。新しい版は次回の訪問時に有効にし、古い版と新しい版が混在しないようにする。

- [ ] **Step 5: テストを実行し、通ることを確認する**

  - 実行: `npx playwright test --trace off`
  - 期待: 全件 PASS
  - `connect-src 'none'` で違反が出た場合は、Global Constraints の例外規定に従う。

- [ ] **Step 6: `CLAUDE.md` を更新する**

  - 新しい構成、各ファイルの役割、起動方法（`node tests/static-server.mjs` → `http://127.0.0.1:4173/kozo-tools/`。`file://` では動かない）、テストの実行方法（`npm install` → `npx playwright install chromium` → `npm test`）を書く。
  - 次の 1 行をそのまま入れる: `This project's Baseline target is Baseline Widely available.`
  - プライバシー方針: 外部通信ゼロ、入力を保存しない、CSP の各ディレクティブの意図。
  - Service Worker の運用:
    - ファイルの中身を変えるだけなら `sw.js` の変更は不要。
    - ファイルを増減させたら `PRECACHE_URLS` と `CACHE_NAME` を更新する。
  - Modern Web Guidance を CLI で参照すること。

- [ ] **Step 7: 最終確認とコミット**

  - `npx modern-web-guidance@latest legacy-scan .` の結果を確認する（指摘があれば対応する）。
  - `npx playwright test --trace off` が全件 PASS することを確認する。
  - コミットメッセージ: `feat: Service Worker でオフライン対応し、CLAUDE.md を更新`

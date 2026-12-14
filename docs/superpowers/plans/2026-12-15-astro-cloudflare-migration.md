# Astro と Cloudflare Workers への移行 Implementation Plan

> **エージェント実行者へ:** 必須サブスキル: この計画書をタスクごとに実装するには、superpowers:subagent-driven-development（推奨）または superpowers:executing-plans を使ってください。ステップの追跡にはチェックボックス（`- [ ]`）構文を使います。

**Goal:** Kozo Tools を、Astro の静的出力と Cloudflare Workers の静的配信（Worker 名 `kozo`）に移す。

- 移行の前後で、全ツールの見た目と振る舞いは同じにする。
- SW の一覧とキャッシュ名は、ビルドで自動的に作るようにする。

**Architecture:**

- **ページ:** `src/pages/<slug>.astro` が `/<slug>` になる（`build.format: 'file'`、`html_handling: drop-trailing-slash`）。
- **共通部分:** `Shell.astro` にまとめる。
- **ツールの一覧:** `src/tools.js` の 1 か所で管理する。
- **ビルドの最後:** Astro インテグレーション（`integrations/offline.mjs`）が、`dist/_headers`（CSP は HTTP ヘッダーで送る）と `dist/sw.js` を作る。
  - `sw.js` は、`dist` の中身から作った一覧と、中身のハッシュを名前にしたキャッシュを持つ。
- **e2e テスト:** ビルド結果を `wrangler dev` で配信し、本番と同じヘッダーと転送の条件で実行する。

**Tech Stack:** Astro 7.5.1、wrangler 4.173.1、lean-qr 2.7.4（npm）、Vitest 4、Playwright 1.63、`@tanstack/oracles`。

**Spec:** `docs/superpowers/specs/2026-12-14-astro-cloudflare-migration-design.md`（必ず併せて読むこと。§ 番号はこの設計書のもの）

## Global Constraints

- **Node.js:**
  - `engines.node` は `>=22.23.4`。
  - CI と Workers Builds は Node 24 にする（`.node-version` に `24`）。
- **依存:**
  - すべて版を固定して入れる（`-E`）。
  - Vitest の追加・更新だけは `npx npm@11 install -D -E …` で行う。
- **ページ用の CSP（`/*`）:** `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types kozo-sw`
- **`/svg` の CSP:** ページ用の CSP の `img-src 'self'` を `img-src 'self' data:` にしたもの。
- **`/sw.js` の CSP:** `default-src 'none'; connect-src 'self'`
- **全パスに付けるヘッダー:**
  - `Referrer-Policy: no-referrer`
  - `X-Content-Type-Options: nosniff`
- **`/_astro/*` に付けるヘッダー:** `Cache-Control: public, max-age=31536000, immutable`
- **キャッシュ名:** `kozo-tools-app-` ＋ SHA-256 の 16 進数の先頭 12 桁。消す対象は `/^kozo-tools-app-[0-9a-f]{12}$/` だけ。
- **URL:**
  - トップページは `/`、各ツールは `/<slug>`。
  - サイト内のリンクは、ルートからのパスで書く（`/qr`）。
- **ビルド結果に置いてはいけないもの:**
  - インラインの `<script>`（`src` のないもの）
  - `<style>`
  - `style=` 属性
  - `on*=` 属性
  - 他のオリジンへの参照
- **入力の扱い:** 入力をリクエスト・URL・ストレージに出さない。フォームの欄は `autocomplete="off"` のまま。
- **変えないもの:**
  - 各ツールの HTML の `<main>` の中身（属性を含む）と、各スクリプトの振る舞い。変えるのは `import` のパスと URL だけ。
  - DOM を使わない計算モジュール（`src/lib/`）の中身。場所だけ移す。
- **テストの扱い:**
  - oracle と既存のテストのアサーションは弱めない。skip、`test.fails`、期待値を緩めることは禁止。
  - 変えてよいのは、パス・URL・ページ一覧の取り方だけ。
- **ツールの順序と説明文:**
  - 順序: `qr, json, contrast, password, diff, url, svg, ratio, timestamp`
  - 表示名と一行説明は、今の `index.html` の文言どおりにする。
- **oracle の規則:** oracle のファイル、または oracle が対象にする計算モジュールに触れる前に、`node_modules/@tanstack/oracles/skills/oracles-design/SKILL.md` を全部読み、それに従う。対象は Task 6 の `import` のパスと `--source` の変更、Task 7 の gap check。
- **実行環境:** 実装は claude.ai のクラウドのセッション（Claude Code on the web）で行う。
  - hiz8 のローカルにあるスキル（`commit`、`create-branch` など）とグローバルの指示はない。必要なものは、この計画書と実行のプロンプトに書く。
  - Cloudflare へのログインとデプロイ（`wrangler login`、`wrangler deploy`）と、ダッシュボードの操作は、hiz8 がローカルで行う。
  - 外部への通信（Playwright のブラウザの取得、`*.workers.dev`、`github.io`）が環境のネットワーク設定で止められたら、回避せずに hiz8 に報告する。その確認は hiz8 がローカルで行う。
- **コミット:** タスクごとに、次の規約でコミットする。
  - 1 行目は `<種別>: <タイトル>`。種別は `feat`・`fix`・`docs`・`refactor`・`test`・`chore` のどれか。1 行目は 72 文字以内。
  - 空行のあとに、内容を箇条書きで書く。理由（Why）を先に、変更（What）を後に書く。
  - 1 行の表示幅は 80 桁以内（全角は 2 桁）。
  - 文末は体言止めか現在形にする。テストの結果、ファイル名の網羅的な列挙、commit hash は書かない。
  - `Co-Authored-By:` のトレーラーは付けない。
  - メッセージはファイルに書き、`git commit -F` で渡す。
- **ブランチ:** 作業は 1 本のブランチ `refactor/astro-cloudflare` で進める。`master` には push しない。このブランチへの push は、そのつど hiz8 の承認を得てから行う。

## Review Focus

1. **オフラインで `/qr/` や `/qr.html` を開く:** オンラインと同じく `/qr` へ転送され、ページが表示される（Task 2 の SW と Task 4 のテスト）。
2. **存在しない URL（`/nope`）:** 404 の状態コードで最小の 404 ページが返り、ページ用の CSP が付く。SW はこれをキャッシュも横取りもしない（Task 2、Task 4）。
3. **CSP だけを変えたデプロイ:** `CACHE_NAME` が変わり、再訪した人にも新しい CSP が届く（Task 2）。
4. **新しい版で増えたページ:** この版の SW はネットワークから答え、そのページが参照するハッシュ付きのファイルもネットワークから取る（Task 4）。
5. **一度もオンラインで開いていないツールのページ:** トップページを開いただけでも、オフラインで表示され、読み込みに失敗するリクエストがない（Task 4 の繰り返しのテスト）。

---

## ファイル構成（完成時）

| パス | 責務 |
|---|---|
| `astro.config.mjs` | Astro の設定（§4.5 の値）と、インテグレーションの登録 |
| `wrangler.jsonc` | 本番の Worker `kozo`。静的ファイルだけを配信する |
| `.node-version` | `24` |
| `integrations/offline.mjs` | `_headers` と `sw.js` の生成、ライセンス文面のコピー。生成の中身は純粋な関数として export する |
| `src/site-policy.js` | CSP とヘッダーの定義（唯一の元） |
| `src/tools.js` | ツールの登録（唯一の元） |
| `src/service-worker.js` | SW の本体（雛形） |
| `src/layouts/Shell.astro` | `<head>`・ヘッダー・フッター |
| `src/components/*.astro` | 2 つ以上のツールで繰り返すマークアップ |
| `src/pages/index.astro`, `404.astro`, `<slug>.astro` | ページ |
| `src/scripts/*.js` | 各ツールの UI（今の `js/<tool>.js`）と、共通の UI ヘルパー |
| `src/lib/*.js` | DOM を使わない計算モジュール（oracle の対象） |
| `src/styles/site.css` | デザインシステム（reset, base, components）。`@layer tools` は空になる |
| `src/styles/tools/<slug>.css` | ツールごとの CSS |
| `tests/build/*.test.mjs` | ビルド結果（`dist`）を読むテスト（Vitest） |
| `tests/wrangler.test.jsonc`, `tests/sw-cache-override.mjs` | e2e 専用の配信（`/sw.js` だけを Worker に通す） |
| `vitest.build.config.mjs` | `tests/build/` 用の Vitest 設定 |
| `.github/workflows/test.yml` | CI |

削除するもの（Task 7）:

- ルートの `*.html`、`sw.js`
- `css/`、`js/`
- `.nojekyll`
- `scripts/sw-version.mjs`
- `tests/static-server.mjs`
- `tests/unit/sw-version.test.mjs`

---

### Task 0: ブランチと計画の記録

**Files:** なし（git の操作だけ）

- [x] **Step 1: ブランチを作る**

  `master` から `refactor/astro-cloudflare` を作る（`create-branch` スキルを使う）。済み（2026-12-15）。

- [x] **Step 2: 設計書と計画書をコミットする**

  `docs/superpowers/specs/2026-12-14-astro-cloudflare-migration-design.md` と、この計画書をコミットする。済み（2026-12-15）。

- [ ] **Step 3: oracle のベースラインを取る**

  1. Run: `npm run test:oracles`
     - 変更前のコードで、バックグラウンドで実行する。
     - ログは `docs/superpowers/plans/2026-12-15-oracle-baseline.log` に出し、PID を記録しておく。
  2. Expected: 最後の行が `oracle-gaps: done`。
  3. ログをコミットする。クラウドのセッションの環境はセッションが終わると消えるので、Task 7 で比べるためにリポジトリに残す。このログは Task 7 で削除する。

---

### Task 1: Astro の土台、Shell、ツールの登録、トップページ

**Files:**
- Modify: `package.json`、`.gitignore`
- Create: `astro.config.mjs`、`wrangler.jsonc`、`.node-version`
- Create: `src/tools.js`、`src/layouts/Shell.astro`、`src/pages/index.astro`、`src/pages/404.astro`
- Create（`git mv`）: `src/scripts/home.js`（← `js/home.js`）、`src/scripts/sw-register.js`（← `js/sw-register.js`）
- Create: `src/styles/site.css`（`css/site.css` を丸ごとコピーする。ツールごとの分離は Task 3 と Task 6 で行う）
- Create: `vitest.build.config.mjs`、`tests/build/output.test.mjs`

**Interfaces:**
- **Produces:**
  - `src/tools.js`:
    - `export const TOOLS: ReadonlyArray<{ slug: string, name: string, description: string }>`
    - 移行したツールだけを、Global Constraints の順に並べる。このタスクでは空配列。
    - 各ツールのタスクで 1 件ずつ足す。
  - `Shell.astro`:
    - Props: `{ title: string, home?: boolean }`
    - 既定の slot は `<header>` と `<footer>` の間に入る。ページの `<main>` と `<script>` は slot に置く（`</html>` の後ろに出さないため）。
    - `<title>`: `home` なら `Kozo Tools`、それ以外は `${title} - Kozo Tools`。
    - ヘッダー: `home` なら `<h1 class="k-shell__site">Kozo Tools<span>(仮)</span></h1>`、それ以外は `<a class="k-shell__home" href="/">Kozo Tools</a><h1 class="k-shell__title">{title}</h1>`。
    - フッターのプライバシーの 1 行は、`home` のときだけ出す。
    - `<head>` の CSP のメタタグは削除する（ほかの `<meta>` は今のまま）。
    - `site.css` は Shell の frontmatter で `import` する。
  - `tests/build/helpers.mjs`:
    - `export async function distFiles(): Promise<string[]>`（`dist` 相対・`/` 区切り・ソート済み）
    - `export async function readDist(path: string): Promise<string>`
- **package.json の scripts:**
  - `dev`: `astro dev`
  - `build`: `astro build`
  - `preview`: `astro build && wrangler dev`
  - `test:build`: `astro build && vitest run --config vitest.build.config.mjs`
  - `test`: `npm run test:unit && npm run test:build && npm run test:e2e --`
  - `start` と `update-sw` は Task 4 で消す。

- [ ] **Step 1: 依存と設定を入れる**

  - 依存: `npm i -D -E astro@7.5.1 wrangler@4.173.1`
  - `engines.node` を `>=22.23.4` にする。
  - `astro.config.mjs`: §4.5 の値をそのまま書く。
    - `output: 'static'`
    - `trailingSlash: 'never'`
    - `compressHTML: false`（書いたとおりの HTML を出し、旧ページとの比較を正確にするため）
    - `build: { format: 'file', inlineStylesheets: 'never' }`
    - `vite: { build: { assetsInlineLimit: 0 } }`
    - `devToolbar: { enabled: false }`
  - `wrangler.jsonc`:
    - `name: "kozo"`
    - `compatibility_date: "2026-12-15"`
    - `assets: { directory: "./dist", html_handling: "drop-trailing-slash", not_found_handling: "404-page" }`
  - `.gitignore`: `dist/` と `.wrangler/` を加える。

  もし `npm install` が `workerd` の postinstall を止めたら、`npm install-scripts approve workerd` で許可する。

- [ ] **Step 2: 失敗するビルド結果のテストを書く（`tests/build/output.test.mjs`）**

  - `no inline scripts, styles, style or on* attributes`:
    - `dist/**/*.html` の全ファイルについて、次のものがないことを確かめる。
      - `<script` で `src=` を持たないもの
      - `<style`
      - ` style=`
      - `/\son[a-z]+=/i`
    - 確かめ方: 正規表現で数えて 0 件。
  - `every referenced script, stylesheet and image is a hashed file under /_astro/`:
    - HTML の `src=` と `<link … href=` の値を集める。
    - すべて `/^\/_astro\/[^/]+\.[A-Za-z0-9_-]{8}\.(js|css)$/` に一致すること。
    - 実際にファイルがあることも確かめる（`dist` に存在する）。
  - `registered tools and pages match`:
    - `dist` の `*.html`（`index.html`、`404.html` を除く）の名前の集合が、`TOOLS.map(t => t.slug)` の集合と等しい。
  - `the top page lists every registered tool in order`:
    - `dist/index.html` の `a.k-words__link` の `href` と文字列が、次のものに順に一致する。
      - `TOOLS.map(t => ['/' + t.slug, t.name])`
    - 各 `aria-describedby` の要素の文字列が、`description` に一致する。
  - `pages carry no CSP meta tag`:
    - `http-equiv="Content-Security-Policy"` が、どの HTML にもないこと。

- [ ] **Step 3: 実行して失敗することを確かめる**

  Run: `npm run test:build`

  Expected: FAIL（まだページがない、または `dist` がない）

- [ ] **Step 4: Shell、トップページ、404 ページを作る**

  - `index.astro`:
    - 今の `index.html` の `<main>` を、`TOOLS` から作るようにする。
    - 各項目は `<li><a class="k-words__link" href="/{slug}" aria-describedby="desc-{slug}">{name}</a><span id="desc-{slug}" class="visually-hidden">{description}</span></li>`。
    - `<script>import '../scripts/home.js';</script>` を slot の中に置く。
  - `404.astro`:
    - `Shell title="ページが見つかりません"`。
    - `<main class="k-shell__main"><p>ページが見つかりません。</p></main>`。
    - スクリプトは置かない。
  - `home.js` の `import './sw-register.js'` は、そのままで通る（同じディレクトリに移すため）。

- [ ] **Step 5: テストを実行して通ることを確かめる**

  Run: `npm run test:build`

  Expected: PASS

- [ ] **Step 6: 開発サーバーで目視する**

  Run: `npm run dev` で `/` を開く。

  Expected: 見た目が今のトップページと同じ（一覧は空）。止めるときは、自分が起動したプロセスの PID を使う。

- [ ] **Step 7: コミットする**

---

### Task 2: `_headers` と Service Worker の生成

**Files:**
- Create: `src/site-policy.js`、`src/service-worker.js`、`integrations/offline.mjs`
- Modify: `astro.config.mjs`（`integrations: [offline()]`）
- Test: `tests/unit/offline-build.test.mjs`（純粋な関数）、`tests/build/offline.test.mjs`（`dist`）

**Interfaces:**
- **Consumes:** Task 1 の `distFiles`、`readDist`
- **Produces:**
  - `src/site-policy.js`:
    - `export function pageCSP(imgSrc = "'self'"): string`
      - Global Constraints のページ用の CSP。`imgSrc` だけが変わる。
    - `export const SW_CSP = "default-src 'none'; connect-src 'self'"`
    - `export const CSP_OVERRIDES: Readonly<Record<string, string>> = { '/svg': pageCSP("'self' data:") }`
    - `export const COMMON_HEADERS = { 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' }`
    - `export const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable'`
  - `integrations/offline.mjs`:
    - `export default function offline(): import('astro').AstroIntegration`
      - `astro:build:done` で、次の順に処理する。
        1. ライセンスをコピーする。
        2. `_headers` を書く。
        3. `sw.js` を書く。
    - `export function renderHeaders(): string`
      - Cloudflare の `_headers` の書式。次の順に並べる。
        - `/*`: ページ用の CSP と `COMMON_HEADERS`
        - `/sw.js`: `! Content-Security-Policy` と `SW_CSP`
        - `CSP_OVERRIDES` の各パス: `! Content-Security-Policy` と、その CSP
        - `/_astro/*`: `Cache-Control`
    - `export function precacheList(files: string[]): { urls: string[], pages: string[] }`
      - `files` は `dist` 相対のパス。
      - 除外するもの: `sw.js`、`_headers`、`_redirects`、`licenses/` 配下、`404.html`。
      - `index.html` は `/` に、`<x>.html` は `/<x>` に、その他は `/<path>` にする。
      - `pages` は、HTML から作った URL だけ。
      - `urls` と `pages` はどちらもソート済み。
    - `export function cacheName(files: Array<{ path: string, content: Uint8Array }>, headers: string): string`
      - 処理は今の `scripts/sw-version.mjs` と同じ。各ファイルについて `path\0content\0` を SHA-256 に足していく。
      - `path` は `dist` 相対のファイルパス（`qr.html`、`_astro/x.ABCDEFGH.js` など）。URL の形ではない。
      - 渡すのは `precacheList` がプリキャッシュの対象にしたファイルだけ。
      - 最後に `_headers\0` と `headers` を足す。
      - 戻り値は `kozo-tools-app-` ＋ 16 進数の先頭 12 桁。
      - `files` はパスの順に処理する。
    - `export function renderServiceWorker(template: string, values: { cacheName: string, urls: string[], pages: string[] }): string`
      - 雛形の 3 つの置き場所を置き換える。
      - 置き換えた後の行は `const CACHE_NAME = '<name>';` の形を保つ。e2e の配信（Task 4）が、この形の行を書き換えるため。
  - `src/service-worker.js`（雛形）:
    - 置き場所: `const CACHE_NAME = '__CACHE_NAME__';`、`const PRECACHE_URLS = /*__PRECACHE_URLS__*/ [];`、`const PAGES = /*__PAGES__*/ [];`
    - 振る舞いは §4.6 と、今の `sw.js` と同じ。ただし次の 2 点が違う。
      - 「この版が知らないページ」の判定（`fromCacheForOwnPages`）をやめる。プリキャッシュしたパスには常にキャッシュから答える。
      - ナビゲーションの正規化（Review Focus 1）を加える。パス名が `/index.html`、`/index`、`/<x>.html`、`/<x>/` で、正規の形（`/`、`/<x>`）が `PAGES` にあれば、`Response.redirect(正規の形 + search, 307)` を返す。
    - 正規化のアルゴリズム（`canonicalPath(pathname: string): string`）:

      ```js
      function canonicalPath(pathname) {
          if (pathname === '/index.html' || pathname === '/index') return '/';
          if (pathname.length > 1 && pathname.endsWith('/')) return pathname.slice(0, -1);
          if (pathname.endsWith('.html')) return pathname.slice(0, -'.html'.length);
          return pathname;
      }
      ```

- [ ] **Step 1: 純粋な関数の失敗するテストを書く（`tests/unit/offline-build.test.mjs`）**

  - `renderHeaders` について:
    - `/*` のブロックが、ページ用の CSP の文字列（Global Constraints からコピーした文字列）、`Referrer-Policy: no-referrer`、`X-Content-Type-Options: nosniff` を含む。
    - `/sw.js` と `/svg` のブロックは、`! Content-Security-Policy` の行が CSP の行より前にある。
    - `/svg` の CSP は、`img-src 'self' data:` を含むページ用の CSP。
    - `/_astro/*` に `Cache-Control: public, max-age=31536000, immutable` が付く。
    - 期待値はすべてテストの中に文字列で書く（`site-policy.js` から読み込まない）。
  - `precacheList(['404.html','_astro/a.12345678.js','_headers','index.html','licenses/lean-qr.txt','qr.html','sw.js'])` が、次の値になる。

    ```js
    { urls: ['/', '/_astro/a.12345678.js', '/qr'], pages: ['/', '/qr'] }
    ```

  - `cacheName` について:
    - 同じ入力からは同じ名前、ファイルの中身が 1 バイト違えば別の名前になる。
    - `headers` だけが違っても別の名前になる。
    - 結果が `/^kozo-tools-app-[0-9a-f]{12}$/` に一致する。
  - `renderServiceWorker` について:
    - 結果に `const CACHE_NAME = 'kozo-tools-app-abcdefabcdef';` の行がある。
    - `__` で始まる置き場所が残らない。
    - 結果が `new Function(result)` で構文エラーにならない。

- [ ] **Step 2: 実行して失敗することを確かめる**

  Run: `npm run test:unit -- tests/unit/offline-build.test.mjs`

  Expected: FAIL（モジュールがない）

- [ ] **Step 3: `site-policy.js`、`offline.mjs`、`service-worker.js` を実装し、インテグレーションを登録する**

  インテグレーションは `dist` を `readdir(…, { recursive: true })` で列挙する。各ファイルの中身を読んで `cacheName` に渡し、書き込みは `_headers` → `sw.js` の順に行う。

- [ ] **Step 4: 単体テストが通ることを確かめる**

  Run: `npm run test:unit -- tests/unit/offline-build.test.mjs`

  Expected: PASS

- [ ] **Step 5: ビルド結果のテストを書く（`tests/build/offline.test.mjs`）**

  - `sw.js lists exactly the precachable files and pages`:
    - `dist/sw.js` から `PRECACHE_URLS` と `PAGES` を JSON として取り出す。
    - それが `precacheList(await distFiles())` と等しいことを確かめる。
  - `cache name is the hash of the precached files and _headers`:
    - `dist/sw.js` の `CACHE_NAME` が、`cacheName(<プリキャッシュする各ファイルの中身>, <dist/_headers の中身>)` と等しいことを確かめる。
  - `_headers matches the expected policy`:
    - `dist/_headers` が `renderHeaders()` と等しい。
    - 加えて、ページ用の CSP の文字列（テストの中に直接書いたもの）を含む。

- [ ] **Step 6: 実行して通ることを確かめる**

  Run: `npm run test:build`

  Expected: PASS

- [ ] **Step 7: コミットする**

---

### Task 3: QR の移行（lean-qr を npm から、ライセンス文面の配信）

**Files:**
- Create: `src/pages/qr.astro`、`src/styles/tools/qr.css`
- Move（`git mv`）: `js/qr.js` → `src/scripts/qr.js`
- Modify:
  - `src/scripts/qr.js`: `import { generate } from 'lean-qr'` にする。
  - `src/tools.js`: `qr` を加える。
  - `src/styles/site.css`: QR の部分を削除する。
  - `integrations/offline.mjs`: ライセンス文面をコピーする。
- Delete: `js/vendor/lean-qr.js`、`js/vendor/lean-qr.LICENSE`
- Create: `scripts/compare-markup.mjs`（移行中だけ使う。Task 7 で削除する）
- Test: `tests/build/output.test.mjs` に追記する。

**Interfaces:**
- **Consumes:**
  - `Shell`（Task 1）
  - `TOOLS`
  - `precacheList` の `licenses/` の除外（Task 2）
- **Produces:**
  - `scripts/compare-markup.mjs <slug>`:
    - 旧 `<slug>.html` と `dist/<slug>.html` から `<main…>…</main>` を取り出す。
    - 各行の先頭と末尾の空白を取り除き、空行を捨てる。
    - 旧ファイルの `href="<x>.html"` と `href="./"` を、新しい URL（`/<x>`、`/`）に読み替える。
    - それ以外は手を加えずに比べる。`compressHTML: false`（Task 1）なので、Astro は書いたとおりの空白を出力する。
    - 一致すれば終了コード 0、違えば差分を表示して 1 で終わる。
  - `dist/licenses/lean-qr.txt`: `node_modules/lean-qr/LICENSE` と同じ中身。
  - 各ツールの CSS の先頭行: `@layer reset, base, components, tools;`
    - 続けて `@layer tools { … }` を置き、その中に今の `site.css` の該当部分をそのまま移す。

- [ ] **Step 1: 失敗するテストを書く**

  1. `npm i -E lean-qr@2.7.4` を実行し、`node_modules/lean-qr/LICENSE` があることを確かめる。名前が違えば、パッケージに入っている実際のライセンスファイルを使う。
  2. `tests/build/output.test.mjs` に、次のテストを加える。
     - `ships the lean-qr license`: `dist/licenses/lean-qr.txt` が、`node_modules/lean-qr/LICENSE` と同じ中身であること。
     - `qr is registered`: `TOOLS.map(t => t.slug)` に `qr` があること。

- [ ] **Step 2: 実行して失敗することを確かめる**

  Run: `npm run test:build`

  Expected: FAIL（`ships the lean-qr license` と `qr is registered`）

- [ ] **Step 3: QR を移す**

  1. `qr.astro`:
     - `<Shell title="QR">` の中に、今の `qr.html` の `<main>` をそのまま置く。
     - 続けて `<script>import '../scripts/qr.js';</script>` を置く。
     - frontmatter で `../styles/tools/qr.css` を `import` する。
  2. `site.css` の `/* ---------- QR ---------- */` の部分を、`qr.css` に移す。
  3. `TOOLS` に、次の項目を加える。

     ```js
     { slug: 'qr', name: 'QR', description: 'QR コードを作る' }
     ```

  4. インテグレーションに、ライセンス文面のコピーを加える。

- [ ] **Step 4: ビルド結果のテストとマークアップの比較を通す**

  Run: `npm run test:build && node scripts/compare-markup.mjs qr`

  Expected: PASS、終了コード 0

  QR の e2e は、次の Task 4 で e2e の配信を切り替えてから通す。

- [ ] **Step 5: コミットする**

---

### Task 4: wrangler dev で動かす e2e と、プライバシー・オフライン・QR のテスト

この時点で `TOOLS` には `qr` が入っている。テストは `TOOLS` から作り、`qr` の有無やツールの数で実行するかどうかを切り替える分岐は書かない。

**Files:**
- Create: `tests/wrangler.test.jsonc`、`tests/sw-cache-override.mjs`、`tests/helpers/tools.mjs`
- Modify:
  - `playwright.config.mjs`
  - `tests/privacy.spec.mjs`、`tests/offline.spec.mjs`
  - `tests/qr.spec.mjs`（`const QR = './qr'`）
  - `package.json`、`eslint.config.mjs`
- Delete: `tests/static-server.mjs`、`scripts/sw-version.mjs`、`tests/unit/sw-version.test.mjs`

**Interfaces:**
- **Consumes:** `TOOLS`（Task 1）、ビルドで作られる `dist/sw.js` の `const CACHE_NAME = '…';` の行（Task 2）
- **Produces:**
  - `tests/helpers/tools.mjs`:
    - `export { TOOLS } from '../../src/tools.js'`
    - `export const PAGE_PATHS = ['/', ...TOOLS.map(t => '/' + t.slug)]`
  - `tests/wrangler.test.jsonc`:
    - `name: "kozo-test"`
    - `main: "./sw-cache-override.mjs"`
    - `assets: { directory: "../dist", binding: "ASSETS", html_handling: "drop-trailing-slash", not_found_handling: "404-page", run_worker_first: ["/sw.js"] }`
  - `tests/sw-cache-override.mjs`:
    - `export default { fetch(request, env) }`
    - Cookie の `kozo-test-sw-cache` が `/^kozo-tools-app-[0-9a-f]{12}$/` に一致するときだけ、`/sw.js` の `CACHE_NAME` の行をその値に書き換える。
    - そのとき、応答のヘッダーは `new Response(body, res)` でそのまま引き継ぐ。
    - それ以外は `env.ASSETS.fetch(request)` をそのまま返す。
    - 試作で、この方法でも `_headers` の CSP が `/sw.js` に残ることを確かめてある。
  - Playwright の設定:
    - `baseURL` は `process.env.KOZO_BASE_URL ?? 'http://127.0.0.1:4173/'`。
    - `KOZO_BASE_URL` があるときは、`webServer` を使わない（プレビュー URL への実行用）。
    - `webServer.command` は `npx astro build && npx wrangler dev -c tests/wrangler.test.jsonc --port 4173 --ip 127.0.0.1`。
    - `webServer.env` は `WRANGLER_SEND_METRICS=false`。
  - npm scripts:
    - `start` と `update-sw` を削除する。
    - `test:e2e` は `playwright test` のまま。
    - `description` を「開発・ビルド・テスト用。配信するのは `astro build` の出力（`dist`）だけ」という意味の文に直す。
  - `eslint.config.mjs`:
    - `ignores` から `js/vendor/**` を外し、`dist/**` と `.wrangler/**` を加える。
    - probe-form の規則の対象を `src/**/*.js` にする。
    - `lint:oracles` は `eslint tests/*oracle*.ts src`。

- [ ] **Step 1: `tests/privacy.spec.mjs` を書き直す**

  - 期待値は、テストの中に文字列として書く。
    - `CSP`: Global Constraints のページ用の CSP。
    - `SVG_CSP`: `/svg` の CSP。
    - `SW_CSP`: `/sw.js` の CSP。
  - `PAGE_PATHS` の各パスについて、次のテストを書く。今のテストのうち、メタタグを確かめていたものは、ヘッダーで確かめるテストに置き換える。
    - `loads without any cross-origin request`: 今と同じ。
    - `has no CSP violations on load`: 今と同じ。
    - `is served with the exact CSP header`:
      - `(await page.goto(path)).headers()` の `content-security-policy` が、`/svg` なら `SVG_CSP`、それ以外なら `CSP` に等しい。
      - `referrer-policy` が `no-referrer`、`x-content-type-options` が `nosniff`。
  - `cached page responses keep the CSP header`:
    - SW の制御下になってから、`PAGE_PATHS` の各パスについて、`caches.match(path)` の応答の `content-security-policy` が期待値（`/svg` なら `SVG_CSP`、それ以外は `CSP`）に等しいことを確かめる。
  - `sw.js is served with its own CSP`:
    - `page.request.get('/sw.js')` の CSP が `SW_CSP` に等しい。
  - `.html, index and trailing-slash URLs redirect to the clean URL`:
    - 次の URL を `page.request.get(path, { maxRedirects: 0 })` で取得し、状態コードが 307、`location` の末尾が `→` の右側であることを確かめる。
      - `/qr.html` → `/qr`
      - `/qr/` → `/qr`
      - `/index.html` → `/`
      - `/index` → `/`
  - `an unknown URL gets the 404 page with the page CSP`:
    - `/nope` の状態コードが 404。
    - 応答の CSP が `CSP` に等しい。
    - 本文に `ページが見つかりません。` を含む。
  - `the top page lists every tool…`: リンクの数を `TOOLS.length` にする。
  - `the top page shows a tool's description…`:
    - `TOOLS[0]` のリンクにホバーすると、`#tool-desc` が `TOOLS[0].description` になる。
    - `TOOLS.at(-1)` のリンクにフォーカスすると、`#tool-desc` が `TOOLS.at(-1).description` になる。
    - `TOOLS[0]` のリンクのアクセシブルな説明が、`TOOLS[0].description` になる。
  - `only the top page has the privacy line in its footer`: `TOOLS` の全ページで確かめる。
  - `a native form submission would carry no input`: `./qr` で今と同じ。
  - `legacy tools and loader are gone`: 今のまま残す。

- [ ] **Step 2: `tests/offline.spec.mjs` を書き直す**

  - `beforeAll` で行っていた `CACHE_NAME` の確認と、`sw-version.mjs` の `import` を削除する。
  - 今のまま残すテスト（パスを `./qr` に直すだけ）:
    - `registers the service worker without CSP violations`
    - `works offline after the first visit`
    - `offline navigation with query string serves the app`
    - `the QR page registers the same service worker`
    - `keeps only the current cache`
      - 期待値は `[(dist/sw.js から読んだ CACHE_NAME)]`。`readFile('dist/sw.js')` の結果を正規表現で読む。
    - `serves the precached version until a new service worker is installed`
      - 書き換えるスクリプトは、`/qr` の `script[src^="/_astro/"]` の 1 本目。その URL を route で差し替える。
    - `a new service worker takes over without waiting`
      - Cookie の仕組みはそのまま使う（`tests/sw-cache-override.mjs` が受ける）。
    - `removes only its own older caches on activate`
  - ツールごとに書いていたブロックは、`TOOLS` の繰り返しにまとめる。
    - `${slug} works offline after visiting the top page`:
      - 制御下でトップページを開き、オフラインにしてから `/${slug}` へ移る。
      - タイトルが `${name} - Kozo Tools` であること。
      - その間の `requestfailed` が 0 件であること。
    - `${slug} registers the same service worker`:
      - scope が `baseURL`、script が `${baseURL}sw.js`。
  - Review Focus 1: `offline navigation to .html, index and trailing-slash URLs reaches the clean page`（今の `offline navigation to the extensionless index serves the top page` もこれに含める）
    - オフラインで、次の URL を `page.goto` で開く。
      - `/index.html` と `/index` → URL の末尾が `/`、タイトル `Kozo Tools`
      - `/qr.html` と `/qr/` → URL の末尾が `/qr`、タイトル `QR - Kozo Tools`
  - Review Focus 4: `pages it does not know, and their hashed files, come from the network`（今の `pages it does not know get their files from the network` を置き換える）
    - `/future-tool` を route で `'<!DOCTYPE html><link rel="stylesheet" href="/_astro/future.ABCDEFGH.css"><p>future</p>'` にする。
    - `/_astro/future.ABCDEFGH.css` を route で `p { color: rgb(1, 2, 3); }` にする。
    - 制御下で `/future-tool` を開くと、`p` の色が `rgb(1, 2, 3)` になる。
  - Review Focus 2: `does not hijack navigation to unknown paths`（今の `does not hijack navigation to other paths in scope` を置き換える）
    - 制御下で `/nope` を開くと、状態コードが 404。
    - キャッシュのキーに `/nope` がない。

- [ ] **Step 3: 配信を差し替え、古いファイルを削除する**

  - `playwright.config.mjs`、`tests/wrangler.test.jsonc`、`tests/sw-cache-override.mjs`、`tests/helpers/tools.mjs` を作る。
  - `tests/qr.spec.mjs` の `QR` を `'./qr'` にする。
  - Files に挙げた 3 つのファイルを削除する。
  - `package.json` と `eslint.config.mjs` を直す。

- [ ] **Step 4: 実行して通ることを確かめる**

  Run: `npx playwright test tests/qr.spec.mjs tests/privacy.spec.mjs tests/offline.spec.mjs`

  Expected: PASS

- [ ] **Step 5: 本番の設定でも同じ配信になることを確かめる**

  1. Run: `npm run preview` を起動したまま、`curl -sI http://127.0.0.1:8787/sw.js` と `curl -sI http://127.0.0.1:8787/qr.html` を実行する。
  2. Expected:
     - `/sw.js` の CSP が `default-src 'none'; connect-src 'self'` であること。
     - `/qr.html` が 307 で `/qr` へ転送されること。
  3. 確認が終わったら、起動したプロセスを PID で止める。

- [ ] **Step 6: 依存を入れ直しても動くことを確かめる**

  1. 別の worktree（または `git clean` 後のコピー）で `npm ci` を実行する。
  2. `npx wrangler dev` が起動することを確かめる。
  3. `workerd` の postinstall が止められた場合は、`npm install-scripts approve workerd` を実行する。
     - 承認は `package.json` の `allowScripts`（`"workerd@<版>": true`）に書かれるので、それをコミットする。
     - 試作で、この形で記録されることを確かめてある。
     - 版ごとの承認なので、wrangler を更新したら承認し直す。これは Task 7 で `CLAUDE.md` に書く。

- [ ] **Step 7: コミットする**

---

### Task 5: Cloudflare 上での確認（hiz8 と一緒に行う。コードの変更はない）

**Files:** なし

この段階は、hiz8 のアカウントでの操作が要る。手順を示し、結果を記録する。

- [ ] **Step 1: hiz8 に本番へのデプロイを依頼する**

  1. hiz8 の承認を得てから、移行のブランチを push する。
  2. hiz8 がローカルでそのブランチを取得し、`npm ci` と `npx wrangler login` を実行してから、次のコマンドを実行する。

  ```bash
  npm run build && npx wrangler deploy
  ```

  Expected: `https://kozo.<サブドメイン>.workers.dev/` が表示され、`/` と `/qr` が開く。

- [ ] **Step 2: 本番のヘッダーと、スクリプトが挿入されていないことを確かめる**

  Run:

  ```bash
  KOZO_BASE_URL=https://kozo.<サブドメイン>.workers.dev/ npx playwright test tests/privacy.spec.mjs
  ```

  Expected: PASS（他のオリジンへのリクエストなし、CSP のヘッダーが期待どおり、転送が期待どおり）

  クラウドのセッションから `*.workers.dev` に接続できなければ、hiz8 にローカルで同じコマンドを実行してもらい、結果を受け取る。

- [ ] **Step 3: hiz8 に Workers Builds の連携を依頼する**

  Cloudflare のダッシュボードで、Worker `kozo` の Settings → Builds から GitHub のリポジトリと連携してもらう。設定は次のとおり。

  | 項目 | 値 |
  |---|---|
  | 本番ブランチ | `master` |
  | ビルドのコマンド | `npm ci && npm run build` |
  | 本番以外のブランチ | ビルドしてプレビューを作る |

  Node の版は `.node-version`（`24`）が使われることを、ビルドのログで確かめる。

- [ ] **Step 4: PR ごとのプレビューを確かめる**

  1. hiz8 の承認を得てから、移行のブランチを push し、下書きの PR を作る。
  2. Expected: PR にプレビュー URL がコメントされる。
  3. その URL で、Step 2 と同じコマンドが PASS する。

  プレビューの作り方が既定の設定と違った場合（例: `wrangler versions upload` が必要）は、実際に有効だった設定を記録し、Task 7 で `CLAUDE.md` に書く。

- [ ] **Step 5: 結果を hiz8 に報告する**

  ここで問題があれば、Task 6 に進む前に設計を見直す。

---

### Task 6: 残りの 8 ツールの移行（1 ツール 1 コミット）

各ツールで、下の手順を同じように行う。順序は `json, contrast, password, diff, url, svg, ratio, timestamp`。

**Files（ツールごと）:**
- Create: `src/pages/<slug>.astro`、`src/styles/tools/<slug>.css`
- Move（`git mv`）: UI、計算モジュール、共通の UI ヘルパー（表のとおり）
- Modify:
  - `src/tools.js`
  - `src/styles/site.css`（該当する部分を削除する）
  - `tests/<slug>.spec.mjs`
  - 計算モジュールの単体テストと oracle の `import` のパス
  - `package.json` の `test:oracles` の `--source`

| slug | UI | 計算モジュール（→ `src/lib/`） | まだ移していなければ移す共通の UI ヘルパー | 注意 |
|---|---|---|---|---|
| json | `json.js` | `json-format.js` | `copy-button.js`, `segmented.js`, `announce.js`, `live-update.js`, `auto-height.js` | — |
| contrast | `contrast.js` | `contrast-ratio.js` | `field-feedback.js` | — |
| password | `password.js` | `password-gen.js` | — | `tests/password.spec.mjs` の `import` を `../src/lib/password-gen.js` に直す。`href` の期待値を `/password` にする |
| diff | `diff.js` | `text-diff.js` | — | `tests/diff.spec.mjs` のトップページの一覧の期待値を `/<slug>` にする |
| url | `url.js` | `url-codec.js` | — | `lineColumn` の `import` を `../lib/json-format.js` に直す |
| svg | `svg.js` | `svg-data-url.js` | — | `/svg` の CSP は Task 2 の `CSP_OVERRIDES` で付く。プライバシーのテストで `SVG_CSP` になることを確かめる |
| ratio | `ratio.js` | `ratio-calc.js` | — | — |
| timestamp | `timestamp.js` | `unix-time.js` | — | `unix-time.js` は oracle の対象外のまま（ノンゴール）。`--source` には加えない |

**Interfaces:**
- **Consumes:**
  - `Shell`
  - `TOOLS`
  - `scripts/compare-markup.mjs`
  - 各ツールの CSS の先頭行の形（Task 3）
- **Produces:**
  - `src/components/*.astro`（任意）:
    - 2 つ以上のツールで同じマークアップを繰り返すとき（例: コピーボタン＋`.copy-tip`、Segmented のボタン群）だけ作る。
    - 部品にしても、`compare-markup.mjs` の比較が一致すること。
    - Props は、そのマークアップの中で変わる値（`id`、`commandfor`、ラベルの文字列、選択肢）だけにする。

ツールごとの手順:

- [ ] **Step 1: e2e のパスを直し、まだ移していないので失敗することを確かめる**

  1. `tests/<slug>.spec.mjs` を、表の「注意」のとおりに直す。共通の変更は次の 2 つ。
     - `PAGE` を `'./<slug>'` にする。
     - URL の正規表現 `/<slug>\.html$/` を `/\/<slug>$/` にする。
  2. Run: `npx playwright test tests/<slug>.spec.mjs`
  3. Expected: FAIL（404）

- [ ] **Step 2: ページ、スクリプト、CSS、登録を移す**

  1. 旧 `<slug>.html` の `<main>` を `<Shell title="<name>">` の中にそのまま置き、`<script>import '../scripts/<ui>';</script>` を加える。
  2. ファイルを `git mv` で移し、`import` のパスだけを直す。
  3. `site.css` の該当する部分を、`tools/<slug>.css` に移す。
  4. `TOOLS` に、今の `index.html` の文言どおりの項目を加える。

- [ ] **Step 3: 計算モジュールのテストのパスを直す**

  1. 単体テストと oracle の `import` を、`src/lib/` に直す。
  2. `test:oracles` の `--source` の該当するパスを、`src/lib/<module>.js` に直す。

- [ ] **Step 4: そのツールのテストを通す**

  Run:

  ```bash
  npm run test:unit && npm run test:build && node scripts/compare-markup.mjs <slug> && npx playwright test tests/<slug>.spec.mjs tests/privacy.spec.mjs tests/offline.spec.mjs
  ```

  Expected: すべて PASS、比較の終了コードが 0

- [ ] **Step 5: lint を通す**

  Run: `npm run lint:oracles`

  Expected: エラーなし

- [ ] **Step 6: コミットする（1 ツールにつき 1 コミット）**

---

### Task 7: 後片付け、CI、`CLAUDE.md`

**Files:**
- Delete:
  - ルートの `*.html`、`sw.js`
  - `css/`、`js/`（残っていれば）
  - `.nojekyll`
  - `scripts/compare-markup.mjs`
- Create: `.github/workflows/test.yml`
- Modify: `CLAUDE.md`、`src/styles/site.css`
- Test: `tests/build/output.test.mjs` に追記する。

- [ ] **Step 1: 失敗するテストを書く**

  `tests/build/output.test.mjs` に、次のテストを加える。

  - `site.css keeps only the design system`: `src/styles/site.css` に、中身のある `@layer tools {…}` のブロックがないこと。レイヤーの順序を宣言する行（`@layer reset, base, components, tools;`）は残る。
  - `every tool is registered`: `TOOLS.map(t => t.slug)` が、Global Constraints の 9 件の順序と等しいこと。

- [ ] **Step 2: 実行して失敗することを確かめ、空になった `@layer tools` を消し、もう一度実行して通ることを確かめる**

  Run: `npm run test:build`

  Expected: 1 回目は FAIL、修正後は PASS

- [ ] **Step 3: 古いファイルを削除する**

  削除したら、`git grep -n "js/\|css/site.css\|\.html'"` で、テストと設定に古いパスが残っていないことを確かめる。

- [ ] **Step 4: CI を作る（`.github/workflows/test.yml`）**

  - トリガーは `pull_request` と `push`（`master`）。
  - 手順:
    1. `actions/setup-node`（`node-version-file: .node-version`、npm のキャッシュを使う）
    2. `npm ci`
    3. `npx playwright install --with-deps chromium`
    4. `npm test`
  - oracle は対象外にする。

- [ ] **Step 5: `CLAUDE.md` を §4.10 のとおりに書き直す**

  - 新しいツールを追加する手順は、次の 5 つのチェックリストにする。
    1. `src/pages/<slug>.astro`
    2. `src/scripts/`、必要なら `src/lib/`
    3. `src/styles/tools/<slug>.css`
    4. `src/tools.js`
    5. テスト。計算モジュールの oracle を作るなら `--source` に加える。
  - Task 5 で記録した Cloudflare の設定を書く。

- [ ] **Step 6: 全テストを実行する**

  1. Run: `npm test`

     Expected: PASS

  2. Run: `npm run test:oracles`

     - バックグラウンドで実行し、ログはこの作業専用のパスに出す。
     - 終わったら、ログの各テストファイルの結果と gap の一覧を、Task 0 の Step 3 でコミットしたベースライン（`docs/superpowers/plans/2026-12-15-oracle-baseline.log`）と比べる。
     - Expected: 結果と gap が同じ（違うのはパスだけ）。
     - 比べ終えたら、ベースラインのログを削除する。

- [ ] **Step 7: コミットし、PR を「レビュー可能」にする**

  PR の操作は、hiz8 の承認を得てから行う。

---

### Task 8: 切り替え（hiz8 と一緒に行う。§4.9）

**Files:** `gh-pages` ブランチ（`master` とは別）

- [ ] **Step 1: 旧サイトを `master` から切り離す**

  1. `master` から `gh-pages` を作り、push する。
  2. hiz8 に、GitHub Pages の公開元を `gh-pages` のルートに切り替えてもらう。
  3. `https://kozotools.github.io/kozo-tools/qr.html` が今のまま開くことを確かめる。

- [ ] **Step 2: 移行の PR をマージしてもらう**

  1. hiz8 に移行の PR をマージしてもらう。
  2. Workers Builds が本番にデプロイしたら、新しい URL で次を確かめる。
     - Run: `KOZO_BASE_URL=<新しい URL> npx playwright test tests/privacy.spec.mjs`
     - 全ツールを開いて目視する。

- [ ] **Step 3: `gh-pages` を停止用の SW と移転の案内に差し替える**

  1. `sw.js` を停止用の SW に差し替える。作り方は `CLAUDE.md` の旧版にある kill switch の手順どおり。
     - インストール時に `skipWaiting()` する。
     - 有効化時に `kozo-tools-app-` のキャッシュを消し、`self.registration.unregister()` を呼んでから、開いているページを `client.navigate(client.url)` で読み込み直す。
  2. 各 `*.html` を、新しい URL へのリンクだけを置いたページに差し替える。
     - CSP のメタタグは今と同じにする。スクリプトは置かない。
     - 案内の文言: `移転しました: <a href="https://kozo.<サブドメイン>.workers.dev/<slug>">…</a>`
  3. 差し替えたものを push する。

- [ ] **Step 4: 古い SW が自分を解除することを確かめる**

  1. 旧 URL を一度開いてから、もう一度読み込み直す。
  2. Expected: `navigator.serviceWorker.getRegistrations()` が空になり、`caches.keys()` に `kozo-tools-app-` で始まるものが残らない。
  3. クラウドのセッションから `github.io` に接続できなければ、hiz8 に自分のブラウザ（旧サイトを開いたことのあるもの）で確かめてもらう。

- [ ] **Step 5: 停止の時期を hiz8 に伝える**

  GitHub Pages を止めるのは 3 か月後以降とし、その時期を hiz8 に伝える（§4.9 の手順 4）。

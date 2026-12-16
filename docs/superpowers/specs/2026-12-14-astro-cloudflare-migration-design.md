# Astro と Cloudflare Workers への移行 設計書

- 作成日: 2026-12-14
- 対象: Kozo Tools（現在は https://kozotools.github.io/kozo-tools/ ）
- 状態: 承認済み（hiz8、2026-12-15）

## 1. 意図と理由

今後もツール（ページ）を増やしていく前提で、構成を見直す。hiz8 が重視するのは、**パフォーマンス・保守性・シンプルさ**。

### 今の課題（hiz8 の言葉から）

- ページの追加や構成の変更のたびに、`sw.js` のキャッシュを確実に入れ替えるためだけに、本来は不要なファイル名の変更などが起きている。
- ビルド用・開発用のファイルと、ページを表示するためのファイルが、リポジトリのルートに混在している。

### 移行先を選んだ理由（hiz8 の言葉から）

- **Cloudflare:** PR ごとのプレビューを簡単に確認できる。URL が変わっても構わない（hiz8 個人を対象にしたサイトのため）。
- **Astro:** 一部のパーツを共通化しやすい。ルーティングなどの仕組みで、今後の保守性が上がる。
- **条件:** サイトのテーマであるローカル・オフラインファーストに合うこと。将来、より本格的な PWA にするときの足枷にならないこと。

### 調査で分かったこと（設計者による）

- **ファイル名の変更の原因:** 実際に起きたのは `main.js → qr.js` と `main.css → site.css` の 2 回。どちらも、JSON ツールより前の古い Service Worker（SW）が、保存したファイルをどのページにも返すことへの対策だった。
- **手作業の多さ:** 今の SW は版ごとに一式を保存するが、次の 3 つは手作業で直している。
  - `CACHE_NAME`（`npm run update-sw`）
  - `PRECACHE_URLS`
  - `PAGES`

  ブランチごとに `CACHE_NAME` が変わるため、マージのたびに衝突が起きている。
- **ツール 1 つの追加で手で直す場所（7 か所）:**
  - `sw.js` の一覧 2 つ
  - `index.html`
  - `tests/privacy.spec.mjs` のページ一覧
  - `tests/offline.spec.mjs`
  - `test:oracles` の `--source`
  - `CLAUDE.md`
- **公開の範囲:** GitHub Pages は `master` のルートをそのまま公開している。そのため、`CLAUDE.md`、`tests/`、`docs/`、`package.json` なども公開されている。
- **今のパフォーマンス:** 配信するファイルは gzip で合計約 64 KB。`import` は 2 段まで。現状、パフォーマンスに問題はない。

### 試作で確かめたこと（2026-12-14、使い捨て、リポジトリ外）

Astro 7.5.1 と wrangler 4.173.1（`wrangler dev` によるローカル実行）で、トップページと QR を作り、Playwright で確かめた。

- **URL:** `build.format: 'file'` と `html_handling: "drop-trailing-slash"` で、次のようになった。
  - `/qr` は 200 を返す。
  - `/qr.html`・`/qr/`・`/index.html` は、それぞれ `/qr`・`/qr`・`/` へ 307 で転送される。
- **オフライン:** ビルドの最後に出力一式から作った `sw.js` で、オフラインでも `/` と `/qr` を開け、QR を描けた。
  - キャッシュした応答にも CSP ヘッダーが残る。
  - CSP 違反は 0 件、他のオリジンへのリクエストも 0 件だった。
- **HTTP ヘッダー:** `public/_headers` で送った CSP（`frame-ancestors 'none'` を含む）が有効になった。ハッシュ付きのファイルには `Cache-Control: immutable` が付いた。
- **SW に CSP が及ぶ問題:** ページ用の CSP を `/sw.js` にもそのまま送ると、SW のインストールが失敗した。
  - 原因の推定: ヘッダーで送る CSP は、Worker のスクリプト自身にも及ぶ。そのため、`connect-src 'none'` がプリキャッシュの取得を止めたと考えられる。メタタグの CSP は SW に及ばないので、今は起きていない問題である。
  - 対処: `/sw.js` だけ `! Content-Security-Policy` で外し、`default-src 'none'; connect-src 'self'` を付けた。これでインストールに成功した。
- **CSS とスクリプトの埋め込み:**
  - CSS は、`build.inlineStylesheets: 'never'` で埋め込まれなくなった。
  - スクリプトは、試作では埋め込まれなかった。ただしこれは、バンドラーが加えたランタイム（rolldown-runtime）を `import` していたからにすぎない。
  - Astro のソース（`plugin-scripts.js`、`util.js`）によると、埋め込むかどうかは `vite.build.assetsInlineLimit` で決まる。`0` にすれば埋め込まない。
- **開発サーバー（`astro dev`）:** CSS を JS 経由で `<style>` として差し込む。また、Vite のクライアントを読み込む。そのため、今の CSP をメタタグで入れると、開発サーバーでは動かない（ブラウザでは未確認だが、仕組み上そうなる）。
- **lean-qr のライセンス表記:** バンドルして最小化すると、MIT ライセンスの表記が出力から消えた。

## 2. ゴール・ノンゴール・アンチゴール

### ゴール

- **ツールの追加で触る場所を減らす:** 追加は次の 4 つで済むようにする。
  - ページの `.astro`
  - スクリプト
  - CSS
  - ツールの登録（1 か所）とテスト

  `sw.js` の一覧、キャッシュ名、トップページの一覧、テストのページ一覧は、手で直さない。
- **キャッシュのためのファイル名の変更をなくす:** `npm run update-sw` もなくす。
- **公開する範囲を限る:** 配信するのはビルド結果だけにし、開発用のファイルは公開しない。
- **PR ごとのプレビュー:** PR ごとに、本番と同じ構成のプレビュー URL で確認できる。
- **共通部分を 1 か所にまとめる:** `<head>`・ヘッダー・フッター、繰り返し使う部品をそれぞれ 1 か所にする。
- **今の保証を引き継ぐ:** 次の保証を落とさない。
  - プライバシー: 他のオリジンへのリクエストなし、入力を送信も保存もしない。
  - オフライン: 一度どこかのページを開けば、全ツールがオフラインで使える。
  - 版の一貫性: 1 回の表示で、古い版と新しい版のファイルが混ざらない。
- **PWA への道を閉ざさない:** 将来 manifest を加えれば、インストールできる PWA にできる構成にする。

### ノンゴール（今回はしない）

- **PWA の manifest、インストール、アイコン:** 構成は対応できるようにしておき、実装は後で行う。
- **独自ドメイン:** `*.workers.dev` のままにする。後から変更できる。
- **ツールの見た目・振る舞い・文言の変更:** 移行の前後で同じにする。
- **TypeScript への書き換え:** サイトのコードは JavaScript のままにする。
- **`CLAUDE.md` のツールごとの詳細を分割すること:** 別の作業で行う。
- **`js/unix-time.js` の oracle の追加:** これは新しい法則（law）の提案にあたるため、別の作業で行う。
- **UI フレームワーク（アイランド）、`ClientRouter`（ページ遷移のアニメーション）の導入:** 使わない。

### アンチゴール（技術的に動いても失敗とみなす状態）

- ページが、他のオリジンへリクエストを 1 件でも出す。Cloudflare の Web Analytics などによるスクリプトの自動挿入を含む。
- 入力が、リクエスト・URL・ストレージに出る。
- ビルド結果の HTML に次のものが残る。
  - インラインの `<script>`（`src` のないもの）
  - `<style>`
  - `style=` 属性
  - `on*=` 属性
- 同じページの表示の中で、異なる版のファイルが混ざる。
- テストが開発サーバーでだけ通り、本番と同じ構成では落ちる（CSP、ヘッダー、URL の転送を確かめずに通ってしまう）。
- CSP が今より弱くなる。§4.3 に書く `sw.js` 用と SVG 用のポリシーは、意図した例外とする。

## 3. 制約

- **ブラウザの対応範囲:** Baseline Widely available を対象とする。それより新しい機能は、段階的な機能拡張としてだけ使う（今と同じ）。
- **Node.js:** `>=22.23.4` に上げる（設計者の判断）。
  - Astro 7.5.1 が `>=22.23.4`、wrangler 4.173.1 が `>=22.19.0` を求めるため。
  - `package.json` の `engines`、GitHub Actions、Workers Builds の Node を揃える。CI は Node 24 にする。
  - 依存は `-E` で版を固定する。
  - Vitest の追加・更新は npm 11 で行う（`npx npm@11 install -D -E …`）。
- **oracle:** 法則（law）は hiz8 のもの。
  - 移行では、DOM を使わない計算モジュールの**場所**だけを変え、中身は変えない。
  - oracle は弱めない。skip や `test.fails` も使わない。
  - 実行は、今と同じく gap check（`npm run test:oracles`）で行う。
- **Modern Web Guidance に従う:** 今と同じ。
- **外部サービスとの関係:**
  - Cloudflare アカウントの作成と、GitHub リポジトリとの連携は、hiz8 が行う。
  - Cloudflare 上への実際のデプロイと PR ごとのプレビューは、試作では確かめていない。最初の工程で確かめる（§6 の段階 1）。

## 4. 設計

### 4.1 アプローチ

| 案 | 内容 | 得るもの | 手放すもの |
|---|---|---|---|
| **1（採用）** | Astro（静的出力）＋ Cloudflare Workers の静的配信 ＋ ビルドで一覧を作る自前の SW | 共通化、PR ごとのプレビュー、本物の HTTP ヘッダー、キャッシュの問題の根本解決 | 「ビルドなし」の原則。CSP に関わる設定と検証の手間 |
| 2 | フレームワークなしで Workers に移る | 変更が最小。PR ごとのプレビュー | HTML の重複と手書きの一覧が残る |
| 3 | Astro にするが、GitHub Pages（Actions）に残る | ホストを移さなくてよい | PR ごとのプレビューがない |

**hiz8 が案 1 を選んだ（2026-12-14）。**

#### 移行の進め方

当初は「今のファイルのまま Workers に載せ、その後で Astro に移す」と 2 段階で進める案だった。これを、**一度に移す**ことに変えた（hiz8 承認済み）。理由は次のとおり。

- Workers では `qr.html` へのリクエストが `/qr` へ転送される。今の SW は `qr.html` を保存しているので、オフラインで開けなくなる。
- それを避けるには、すぐに捨てる手直しが必要になる。

### 4.2 hiz8 が決めたこと（2026-12-14）

1. **ホスト:** Cloudflare Workers（静的配信）に移す。Pages は使わない。Cloudflare は、新規の静的サイトには Workers を推奨している。
2. **フレームワーク:** Astro（静的出力）に移す。
3. **URL:** `/qr` の形にする。
   - `.html` 付きの URL と末尾の `/` は、拡張子も `/` もない形へ転送する。
   - トップページは `/`。
4. **CSP:** HTTP ヘッダーだけで送る。メタタグの CSP は削除する。
   - 開発サーバー（`astro dev`）は CSP なしで動かす。
   - CSP・ヘッダー・オフラインのテストは、すべてビルド結果に対して実行する。
5. **`/sw.js` の CSP:** ページ用とは別の `default-src 'none'; connect-src 'self'` にする。
   - SVG ページの `img-src 'self' data:` も、同じくページ単位で差し替える。
6. **lean-qr:** npm の依存（版は固定）として `import` し、バンドルする。
   - 「`js/vendor/` に改変せずに置く」という規則は廃止する。
   - MIT ライセンスの文面は、配信物に別のファイルとして含める。
7. **移行は一度に行う:** 前項「移行の進め方」のとおり。

### 4.3 配信とヘッダー（Cloudflare Workers）

- **`wrangler.jsonc`:** Worker のスクリプトは置かず、静的ファイルだけを配信する。
  - `assets.directory: "./dist"`
  - `assets.html_handling: "drop-trailing-slash"`
  - `assets.not_found_handling: "404-page"`
  - 404 ページの見た目はビルダーに任せる。今のデザインの最小の 1 ページでよい。
- **`_headers`:** ビルド時に作り、`dist/_headers` に置く。CSP の元になる定義は 1 か所（例: `src/site-policy.js`）に置く。
  - **全パス（`/*`）に付けるもの:**
    - ページ用の CSP: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types kozo-sw`
      - 今の CSP に `frame-ancestors 'none'` を加えたもの。
    - `Referrer-Policy: no-referrer`
    - `X-Content-Type-Options: nosniff`
  - **`/sw.js`:** `! Content-Security-Policy` でページ用の CSP を外し、`default-src 'none'; connect-src 'self'` を付ける。
  - **`/svg`:** 同じく外してから、`img-src 'self' data:` を含む CSP を付ける。
    - ページ用の CSP を外さずに付けると、2 つの CSP が両方とも適用され、`data:` が禁止されたままになる。
  - **`/_astro/*`:** `Cache-Control: public, max-age=31536000, immutable`
- **Cloudflare の設定:** スクリプトやビーコンを挿入する機能（Web Analytics など）は使わない。プライバシーのテストを、プレビュー URL に対しても実行できるようにする（§4.7）。

### 4.4 ディレクトリ構成

```
astro.config.mjs        Astro の設定（§4.5）
wrangler.jsonc          Workers の設定（§4.3）
integrations/           ビルドの最後に sw.js と _headers を作る Astro インテグレーション
src/
  pages/                1 ファイル = 1 URL（index.astro, qr.astro, json.astro, …）
  layouts/Shell.astro   <head>・ヘッダー・フッター（今の .k-shell）
  components/           繰り返し使う部品（Segmented, CopyButton, Field, Checkbox, Chip, Disclosure など）
  tools.js              ツールの登録: slug・表示名・一行説明（唯一の一覧）
  site-policy.js        CSP などのヘッダーの定義
  lib/                  DOM を使わない計算モジュール（今の json-format.js など。oracle の対象）
  scripts/              各ツールの UI と、共通の UI ヘルパー（announce.js, segmented.js など）
  service-worker.js     SW の本体（一覧とキャッシュ名は、ビルド時に流し込む）
  styles/site.css       デザインシステム（reset, base, components）
  styles/tools/<tool>.css  ツールごとの CSS
public/                 原則として空。ハッシュの付かないファイルをページから参照しない（§4.6）
tests/  scripts/  docs/ 開発用（配信しない）
```

- **ルートの静的ファイルの削除:** ルートの `*.html`、`sw.js`、`css/`、`js/`、`.nojekyll`、`scripts/sw-version.mjs` は、移行が終われば削除する。
- **lean-qr のライセンス文面:** 次の 3 つを満たすようにする。
  - `node_modules/lean-qr/LICENSE` の文面を、配信物に含める（例: `dist/licenses/lean-qr.txt`）。
  - ビルド時にコピーし、ファイル名にハッシュは付けない。
  - ページからは参照しない。
- **ツールの登録（`src/tools.js`）:** 次のものの唯一の元にする。
  - トップページの一覧
  - テストが対象にするページ
  
  登録とページのファイルが一致しているかは、テストで確かめる（§4.7）。

### 4.5 Astro の設定と書き方

- **`astro.config.mjs`:**
  - `output: 'static'`
  - `trailingSlash: 'never'`
  - `compressHTML: false`（書いたとおりの HTML を出す。移行の前後で `<main>` の中身を比べられるようにするため。設計者の判断）
  - `build.format: 'file'`
  - `build.inlineStylesheets: 'never'`
  - `vite.build.assetsInlineLimit: 0`
  - `devToolbar.enabled: false`
- **レイアウト（`Shell.astro`）:**
  - `title`、ホームかどうか、ページの `<script>` と CSS を受け取る。
  - ページのスクリプトは、本文の中の `<script>` として出力する。試作では、ページの最後の `</html>` の後ろに出力されたので、これを避ける。
- **スクリプト:** 今の `js/*.js` を、`src/scripts/`（UI）と `src/lib/`（計算）へ移す。
  - `import` のパスを直す以外は変えない。
  - Astro が処理する `<script>`（属性なし）から読み込む。
  - Astro のスクリプトは既定で TypeScript として扱われるが、読み込む先は `.js` のままにする。
- **CSS:**
  - `site.css` から `@layer tools` の部分を `styles/tools/<tool>.css` に分け、各ページが自分の CSS だけを読み込む。
  - 出力される CSS の順序が変わってもレイヤーの順序が崩れないよう、各ツールの CSS の先頭にも `@layer reset, base, components, tools;` を置く。
- **部品:** 部品（`components/`）は、同じ HTML の繰り返しをまとめるためのもの。
  - 出力される HTML と属性（`aria-*`、`autocomplete="off"` など）は、今と同じにする。
  - どこまで部品にするかは、ビルダーに任せる。
- **サイト内のリンク:** `/`、`/qr` のようにルートからのパスで書く。

### 4.6 Service Worker

今の SW の設計を引き継ぐ。変えるのは、一覧とキャッシュ名を手で書かず、ビルドで作る点。

- **ビルド時に作る（インテグレーションの `astro:build:done`）:**
  - `PRECACHE_URLS`: `dist` のすべてのファイル。ただし次のものは除く。
    - `sw.js`、`_headers`、`_redirects`
    - ライセンスの文面
    - 404 ページ
  - HTML は、配信される URL の形で並べる（`index.html` → `/`、`qr.html` → `/qr`）。
  - `PAGES`: `dist` の HTML から作る（404 ページを除く）。
  - `CACHE_NAME`: `kozo-tools-app-` ＋ 次のものの SHA-256 の先頭 12 桁。
    - プリキャッシュするファイルのパスと中身
    - `dist/_headers` の中身

    `_headers` を含める理由（設計者の判断）: キャッシュした応答にはヘッダー（CSP）が残る。CSP だけを変えたデプロイで `sw.js` が変わらないと、新しい SW がインストールされず、再訪した人には古い CSP の付いた応答が出続ける。今は CSP が HTML の中にあるので、CSP を変えれば必ず SW も入れ替わる。この保証を引き継ぐ。
- **振る舞い（今と同じ）:**
  - インストール時に、`cache: 'reload'` で一式を取り直して保存する。1 つでも失敗すれば入れ替えない。保存が終われば `skipWaiting()` する。
  - 有効化時に、自分の古いキャッシュ（`/^kozo-tools-app-[0-9a-f]{12}$/`）だけを消し、`clients.claim()` する。
  - ナビゲーションには、`PAGES` に含まれるパス名に対してだけ、キャッシュから答える。クエリは無視する。
  - **新しく加える振る舞い（設計者の判断）:** ナビゲーションのパス名が `/index.html`、`/index`、`/<x>.html`、`/<x>/` で、その正規の形（`/`、`/<x>`）が `PAGES` にあれば、SW が正規の形への 307 の転送を返す（クエリは引き継ぐ）。オンラインでサーバーが行う転送（§4.3）を、オフラインでも同じにするため。
  - サブリソースには、プリキャッシュしたパスに対してだけ、キャッシュから答える。キャッシュにないときだけネットワークから取る。
  - GET 以外のリクエストと、他のオリジンへのリクエストには関与しない。
- **プリキャッシュの取得:** 転送されない正規の URL（`/qr`）で行う。転送された応答（`redirected`）をナビゲーションに使うとエラーになるため。
- **「この版が知らないページ」の判定を外す:** 今の SW は、この版が知らないページ（`PAGES` にないページ）からの読み込みにはネットワークで答えている。新しい構成では、この判定をやめる。
  - 版の一貫性は、ページが参照するファイルがすべてハッシュ付き（`/_astro/` 配下）であることで保証する。
  - 新しい版のページは、名前の違うファイルを参照するので、古いキャッシュとは混ざらない。
  - この前提を、ビルド結果のテストで守る（§4.7）。
- **SW の登録:** 今の `sw-register.js`（Trusted Types の `kozo-sw` ポリシー、セキュアコンテキストのときだけ登録）を変えずに使う。
  - 開発サーバーには `sw.js` がないので、登録は静かに失敗する。開発中に古いキャッシュが残ることはない。
- **古いキャッシュの判定:** 新しいオリジンは他のサイトと共有しない。それでも、キャッシュを消す対象は自分の名前の形に限る（将来の別の用途に備えるため）。

### 4.7 テスト

今の分担（Node で動くものは Vitest、ブラウザが要るものは Playwright、計算モジュールは oracle）は変えない。

- **Playwright の配信:** ビルド結果を `wrangler dev` で配信し、それに対して実行する。
  - `webServer` は `npm run build` の後に `wrangler dev` を起動する。
  - `baseURL` は `http://127.0.0.1:<port>/` にする。
  - テストの中のパスは `./qr.html` から `./qr` に直す。
  - 本番と同じ `_headers` と `html_handling` で確かめるのが狙い。今の `tests/static-server.mjs` は使わなくなる。
- **デプロイの再現:** 「新しい SW がすぐに入れ替わる」テストは、今は Cookie で `CACHE_NAME` を差し替えている。同じことを新しい構成でもできるようにする。
  - SW の更新確認は Playwright のルーティングを通らないので、配信の側で差し替える必要がある。
  - 方法はビルダーに任せる。例: テストのときだけ使う wrangler の設定で、`/sw.js` だけを小さな Worker に通して差し替える（`run_worker_first`）。
- **ビルド結果のテスト（新設、Vitest、`dist` を読むだけ）:**
  - すべての HTML に、インラインの `<script>`（`src` のないもの）、`<style>`、`style=` 属性、`on*=` 属性がない。
  - HTML が参照するスクリプト・CSS・画像は、すべて `/_astro/` 配下でハッシュ付き。他のオリジンへの参照もない。
  - `src/tools.js` に登録したツールと `src/pages/` のページが一致する。トップページの一覧には、登録した順に全ツールが並ぶ。
  - `dist/sw.js` の `PRECACHE_URLS` と `PAGES` が `dist` の中身と一致し、`CACHE_NAME` が §4.6 のハッシュ（プリキャッシュするファイルと `dist/_headers`）と一致する。`_headers` だけを変えても `CACHE_NAME` が変わることも確かめる。
  - `dist/_headers` で、各パスに付く CSP が期待どおりである。
    - 期待する CSP は、テストの中に文字列として書く。`src/site-policy.js` から読み込むと、同じ定義どうしを比べることになるので避ける。
  - lean-qr のライセンス文面が `dist` に含まれ、パッケージの `LICENSE` と一致する。
- **Playwright のプライバシーのテスト:** ページの一覧を `src/tools.js` から作る。
  - 各ページの CSP は、メタタグではなく応答ヘッダーで確かめる（ページごとの期待値は、今と同じく文字列で書く）。
  - オフラインでの応答にも同じ CSP が付くことを確かめる。
  - `/qr.html` が `/qr` へ転送されることを確かめる。
- **Playwright のオフラインのテスト:** 同じくページの一覧を `src/tools.js` から作り、ツールごとに書いていたブロックを繰り返し処理にまとめる。
  - 「この版が知らないページにはネットワークで答える」というテストは、§4.6 の前提に合わせて次の 2 つに置き換える。
    - 新しい版のページが、古い版のキャッシュのファイルを使わない。
    - ナビゲーションは `PAGES` だけを横取りする。
- **プレビュー URL に対する実行:** プライバシーのテストを、環境変数でプレビュー URL などの外部の `baseURL` に対しても実行できるようにする。Cloudflare 側でスクリプトが挿入されていないことの確認に使う。
- **ツールごとのテスト:** 計算モジュールの単体テスト、oracle、各ツールの Playwright のテストは、`import` のパスと URL を直すだけで中身は変えない。
  - 合わせて、`test:oracles` の `--source`、`eslint.config.mjs` の対象パス、`lint:oracles` を新しい場所に合わせる。

### 4.8 CI とデプロイ

- **Cloudflare 側（Workers Builds と GitHub の連携）:**
  - `master` への push で本番にデプロイする。
  - PR のブランチではプレビューを作り、PR にプレビュー URL をコメントする。
  - ビルドのコマンドは `npm ci && npm run build`。
- **GitHub 側（GitHub Actions）:** PR と `master` で `npm test` を実行する（単体テスト、ビルド、e2e、ビルド結果のテスト）。
  - `master` へのマージの条件にするかどうか（ブランチ保護）は、hiz8 が後で決めてよい。
  - 時間がかかるため、oracle（`npm run test:oracles`）は CI の対象外にし、今と同じく手元で実行する。
- **Worker 名:** `kozo`（hiz8 の決定、2026-12-15）。新しい URL は `https://kozo.<アカウントのサブドメイン>.workers.dev/` になる。
- **連携の時期と移行中のブランチ（設計者の提案。hiz8 が変えてよい）:**
  - Cloudflare とリポジトリの連携は段階 1 で行い、本番ブランチは `master` にする。
  - 移行は 1 本のブランチ・1 本の PR で進め、その間 `master` への他の変更は止める。移行中の `master` は旧構成なので、連携した後に `master` へ push すると本番のビルドが失敗するため。
  - 段階 1 の「本番へのデプロイ」は、移行のブランチから `wrangler deploy` を手で実行して確かめる。新しい URL はまだ案内しないので、誰も訪れない。
- **npm scripts:**
  - `dev`: `astro dev`
  - `build`: `astro build`
  - `preview`: ビルドしてから `wrangler dev`
  - `test`、`test:unit`、`test:e2e`、`test:oracles`、`lint:oracles`
  - `start` と `update-sw` は廃止する。

### 4.9 GitHub Pages からの移行

今の SW は `kozotools.github.io` に残る。また、GitHub Pages は `master` のルートを公開している。新しい URL に完成版が載ってから旧サイトを案内に替えるよう、次の順で行う。

1. **旧サイトを `master` から切り離す:** `master` の今の状態から `gh-pages` ブランチを作る（中身は今のまま）。GitHub Pages の公開元を `gh-pages` のルートに切り替え、反映されたことを確かめる。
   - これで `master` を置き換えても、旧サイトは今のまま動く。
2. **移行をマージする:** 移行のブランチを `master` にマージし、Cloudflare が本番にデプロイする。新しい URL で全ツールが動くことを確かめる。
3. **停止用の SW と移転の案内を出す:** `gh-pages` の `sw.js` を停止用の SW（kill switch）に差し替える。停止用の SW は、`CLAUDE.md` に書いてある手順どおりに作る。
   - インストール時に `skipWaiting()` する。
   - 有効化時に自分のキャッシュを消し、`unregister()` して、開いているページを読み込み直す。

   同時に、各ページ（`index.html`, `qr.html`, …）を、新しい URL へのリンクだけを置いたページに差し替える。
   - CSP は今と同じにする。スクリプトは置かない。
   - 新しいページへの自動の転送（meta refresh）はしない。最小限の案内にとどめる（設計者の判断）。
4. **GitHub Pages を止める:** `gh-pages` は、少なくとも 3 か月は公開したままにする。その後、GitHub Pages を止めてよい（設計者の提案。hiz8 が変えてよい）。

### 4.10 `CLAUDE.md` の更新

移行と同じ変更で、次の項目を新しい構成に書き直す。

- **Project Overview:** ホスト、URL、ビルドがあること。
- **プライバシーの規則:**
  - CSP をヘッダーで送ること。
  - `/sw.js` と `/svg` の CSP。
  - メタタグの規則は削除する。
  - lean-qr を依存として取り込み、ライセンスの文面を配信すること。
  - インラインのスクリプトとスタイルを禁止することは、ビルド結果のテストで守ること。
- **Architecture:** ファイルの場所。ツールごとの説明は、中身は変えずに場所だけを直す。
- **Updating the Service Worker:** 手作業をなくし、§4.6 の前提を書く。古い SW に合わせた制約の項は削除する。
- **Development と Tests:** 新しいコマンド、wrangler、ビルド結果のテスト。
- **新しいツールを追加する手順:** 短いチェックリストにする。

## 5. ビルダーに任せること

- **部品化の範囲:** どこまでを `components/` にするか。出力される HTML は今と同じに保つ。
- **ファイル名:** インテグレーションと補助スクリプトのファイル名と分け方。
- **デプロイの再現:** テストで新しい SW の入れ替わりを再現する方法（§4.7）。
- **404 ページ:** 見た目と文言。最小限にする。
- **ライセンス文面の置き方:** 配置の方法。§4.4 の条件は守る。
- **CI:** GitHub Actions のワークフローの細部。Playwright のブラウザのキャッシュなど。
- **作業の順序:** 各ツールを移す順序と、コミットの分け方。

## 6. 段階と完了条件

1. **土台と QR:**
   - Astro・wrangler・インテグレーション（SW と `_headers`）・`Shell`・`tools.js`・トップページ・QR を作る。
   - 次のテストを新しい構成で通す。
     - ビルド結果のテスト
     - QR・プライバシー・オフラインの e2e
   - hiz8 の Cloudflare アカウントで、次の 3 点を確かめる。§3 で未確認とした点を、ここで確かめる。
     - 本番へのデプロイ（移行のブランチから `wrangler deploy` を手で実行する。§4.8）
     - PR ごとのプレビュー
     - プレビュー URL へのプライバシーのテスト
2. **残りのツールの移行:** 残りの 8 ツールを移し、ツールごとに今の e2e・単体テスト・oracle を通す。
3. **後片付け:**
   - CI を整える。
   - ルートの古いファイルを削除する。
   - `CLAUDE.md` を更新する。
   - `npm test` を全部通す。
   - `npm run test:oracles` を新しい場所で実行し、移行前と同じ結果になることを確かめる。
4. **切り替え:** §4.9 の手順を順に行う。

**完了の条件:**

- 新しい URL で、全ツールがオンライン・オフラインの両方で今と同じに動く。
- 全テスト（oracle を含む）が通る。
- `kozotools.github.io/kozo-tools/` の古い SW が自分自身を解除する。

# QR コード生成のローカルファースト化 設計書

- 作成日: 2026-12-06
- 対象: Kozo Tools（https://kozotools.github.io/kozo-tools/）
- 状態: 承認済み（依頼者が、計画と実装の判断をすべて設計者の推奨に一任した）

## 1. 目的と背景

Kozo Tools を「ローカルファースト」のユーティリティサイトとして作り直す。その第一歩として、既存の QR コード生成（QR KOZO）を対応させる。今後は JSON の整形・ソートや、2 色のコントラストチェッカーなどを追加する予定。

方針の優先順位（依頼者の言葉）:

1. **プライバシー（最優先）**: サーバーにデータを送らずに目的を達成できること。
2. **オフライン対応**と**パフォーマンス**: これらを実現する手段として、オフラインファーストを採る。

## 2. 現状の調査結果（要点）

- フォームの QR 生成は qrcodejs 1.0.0 でブラウザ内処理しており、入力は外部に送られていない。ただし次の 2 点の問題がある。
  - 外部 CDN を 4 件使っている（Pure.css、Google Fonts、jQuery、qrcodejs）。オフラインでは動かず、Google Fonts の読み込みで閲覧者の IP アドレスなどが Google に送られる。
  - qrcodejs に不具合がある（jsQR でデコードして確認済み）。
    - 「𠮷」や絵文字（サロゲートペア文字）を含むと、エラーにならないまま中身が化けた QR になる。例: `𠮷野家` → `������野家`
    - 入力によっては `code length overflow` で生成に失敗する。例: `QR 小僧 😀`
    - 日本語を含むと先頭に UTF-8 BOM が付く。
- ブックマークレット「Dokodemo QR KOZO」は、選択テキストまたは閲覧中ページの URL を `api.qrserver.com` に送っている。
- 置き換え先の lean-qr 2.7.4 は、日本語 250 文字、ASCII 600 文字、`𠮷野家で🍣` のいずれもデコード結果が一致した。サイズは ESM 版 `index.mjs` 単体で 6.9KB、他ファイルへの依存はない。
- Chromium での事前検証結果。
  - `<meta>` の CSP で `connect-src` を絞ると、外部への `fetch` がブロックされる。
  - `form-action 'none'` は、フォームの通常送信（`?text=...` を付けた GET）をブロックする。
  - `require-trusted-types-for 'script'` を有効にすると、`navigator.serviceWorker.register('sw.js')` に文字列を渡すと TypeError になる。Trusted Types ポリシーで `TrustedScriptURL` を作れば登録できる。
  - Service Worker を入れると、オフラインでの再読み込みが成功する。

## 3. ゴール / 非ゴール / アンチゴール

### ゴール

- 入力したテキストが、どのサーバー（自サイトの GitHub Pages を含む）にも送られない。
- 他のドメインへの通信がゼロになる（CDN、フォント、API のいずれもなし）。
- 一度アクセスすれば、その後はオフラインでも QR を生成できる。
- 日本語、絵文字、「𠮷」などを含むテキストでも、正しくデコードできる QR を生成する。
- 現行の操作（入力 → Enter またはボタン → QR 表示）を維持する。
- 外部ライブラリを lean-qr だけにし、軽くする。

### 非ゴール（今回はやらない）

- QR 画像のダウンロード、コピー、共有。
- 入力中のリアルタイム生成、誤り訂正レベルなどの設定 UI。
- PWA としてのインストール（Web App Manifest とアイコン）。
- JSON 整形、コントラストチェッカーなど他のツールの追加。複数ツールを前提にしたナビゲーションやページ構成の整備もしない。
- ビルドツールの導入。

### アンチゴール（技術的に動いても失敗とみなすこと）

- 入力内容が、ネットワークリクエスト（URL、クエリ、ボディ、リファラーのいずれか）に含まれる。
- 入力内容が、端末内のストレージ、URL、閲覧履歴に残る。対象は localStorage、sessionStorage、IndexedDB、Cache Storage、クエリ文字列、フラグメント。
- 他のドメインへのリクエストが 1 件でも発生する。
- 化けた QR を、エラーを出さずに表示する。

## 4. 制約

- ホスティングは GitHub Pages（`https://kozotools.github.io/kozo-tools/`）。
  - レスポンスヘッダーは設定できない。CSP は `<meta http-equiv>` で与える。
  - サブパス配下で公開されるため、パスはすべて相対パスにする。
  - HTTPS なので Service Worker を使える。
- ビルド不要、パッケージマネージャー不要の構成は維持する。ただし開発時のテスト用ツール（後述）は例外とする。
- UI は日本語（`<html lang="ja">`）。
- lean-qr は MIT ライセンス。リポジトリに LICENSE を同梱する。

## 5. 検討した進め方（Approaches）

| 案 | 内容 | トレードオフ |
|---|---|---|
| A. 最小変更 | jQuery、Pure.css、Lato をリポジトリに同梱し、qrcodejs を lean-qr に替え、Service Worker を追加する | 変更が少なく見た目も不変。ただし jQuery（gzip 後 30KB）が QR フォームのためだけに残る |
| **B. 依存を外して軽くする（採用）** | jQuery と Pure.css をやめ、素の JS と CSS で書き直す。フォントはシステムフォント。lean-qr を同梱し、Service Worker と CSP を追加する | 最も軽い。CSP で「送信しない」を仕組みで保証できる。見た目は Lato がシステムフォントに変わり、ローディング演出がなくなる |
| C. ビルドツール導入 | Vite と PWA プラグインなどで、プリキャッシュとバージョン管理を自動化する | ツールが増えたときに楽。ただしビルドが必要になり、QR 1 つには過剰。手作業が負担になった時点で再検討する |

**依頼者は B を選択した。** プライバシーとパフォーマンスの両方に最も合い、ブックマークレットを削除すれば jQuery の役割がほぼなくなるため。

あわせて、依頼者の要望で **Modern Web Guidance**（https://developer.chrome.com/docs/modern-web-guidance）を活用し、最新のブラウザ機能を使って実装する。

## 6. 依頼者が決めたこと

- 進め方は B。
- ブックマークレット機能（Dokodemo QR KOZO、Cookie KOZO）は廃止する。
- 残すのはフォームでの QR 生成だけ。それ以外（ブックマークレット、取説 GIF、ダイアログ）は削除する。
- Modern Web Guidance を活用する。

## 7. 設計

### 7.1 ファイル構成（変更後）

```
index.html                 ページ本体（CSP を <meta> で指定）
sw.js                      Service Worker（サイトのルート直下。スコープを /kozo-tools/ 全体にするため）
css/main.css               自前の CSS（Pure.css は使わない）
js/main.js                 ES モジュール。フォーム処理と QR 描画
js/sw-register.js          ES モジュール。Trusted Types ポリシーと Service Worker 登録
js/vendor/lean-qr.js       lean-qr 2.7.4 の index.mjs をそのまま同梱（改変しない）
js/vendor/lean-qr.LICENSE  lean-qr の MIT ライセンス
.nojekyll                  GitHub Pages で Jekyll の変換を止め、リポジトリのファイルをそのまま配信する
```

- lean-qr の拡張子を `.js` にするのは、GitHub Pages が `.mjs` を JavaScript の MIME タイプで返す保証がないため。モジュールスクリプトは、MIME タイプが JavaScript でないと読み込まれない。中身は `index.mjs` のままで、ES モジュールとして読み込む。
- 開発用ファイル（`package.json`、`tests/`、`docs/`）も GitHub Pages で公開される。リポジトリ自体が公開されているので問題はない。ただし、Service Worker がキャッシュするのは実行時に使うファイルだけとする。

削除するもの:
- `img/`（取説 GIF）
- ブックマークレットの 2 セクション
- ダイアログ、マスク、ローダー（スピナー）のマークアップ、CSS、JS
- jQuery、Pure.css、Google Fonts、qrcodejs の読み込み

`js/main.js` と `js/sw-register.js` を分けるかどうかは実装者の判断でよい。

### 7.2 ページ構成とフォーム

ページの構成:

```
┌────────────────────────────────────────┐  ← 上端に青い線（#049DBF、現行を踏襲）
│            Kozo Tools (仮)             │
│                                        │
│               QR KOZO                  │
│  入力内容はこの端末の中だけで処理され、   │
│  どこにも送信されません。                │
│  URL またはテキスト                     │
│  [______________________________] [生成]│
│                                        │
│            ┌──────────┐                │
│            │ ▓▓ QR ▓▓ │                │
│            └──────────┘                │
│        QR コードを生成しました          │  ← 状態メッセージ（aria-live）
│                                        │
│        ©2014 Kozo Tools / hiz.         │
└────────────────────────────────────────┘
```

- フォームは `<form>` で包み、送信は `submit` イベントで受けて `preventDefault()` し、ブラウザ内で生成する。`action` は付けない。万一 JS なしで送信されても、CSP の `form-action 'none'` がブロックする。
- Enter キーでの送信は、ブラウザ標準の暗黙送信に任せ、`keydown`/`keypress` のハンドラーは書かない。Modern Web Guidance の `ime-safe-enter-submit` によると、標準の暗黙送信は IME の変換確定の Enter では送信されないため、日本語入力でも誤送信しない。
- 入力欄:
  - `<label for>` でラベルを関連付ける（placeholder をラベル代わりにしない）。
  - `type="text"`、`inputmode="url"`、`autocapitalize="none"`、`autocorrect="off"`、`spellcheck="false"`、`enterkeyhint="go"`、`required`。
  - URL 以外のテキストも QR にできる現行の挙動を維持するため、`type="url"` は使わない。モバイルでは `inputmode` で URL 用のキーボードを出す。
  - `autocomplete="off"` を付け、入力内容がブラウザのフォーム履歴に保存されないようにする（アンチゴール対策）。
- ボタンは `<button type="submit">生成</button>`。現行の「Send」は、何も送信しないツールでは誤解を招くため改める。
- 未入力で送信したときは、Modern Web Guidance の `required-field-feedback` と `accessible-error-announcement` に従う。`:user-invalid` によるスタイルと `aria-invalid` を同期させ、操作の後にだけエラーを示す。
- 生成結果と失敗は、`aria-live="polite"`（または `role="status"`）の領域で知らせる。
- `<noscript>` で「この機能には JavaScript が必要です」と表示する。

### 7.3 QR 生成と描画

- `lean-qr` の `generate(text)` で生成する。誤り訂正レベルは lean-qr の既定に任せる。既定では最小 L で、同じサイズに収まる範囲で自動的に引き上げられる。
- `<canvas>` に描画する。lean-qr の `toCanvas` を使ってよい。
  - 周囲に 4 モジュール分の余白（クワイエットゾーン）を入れる。
  - 表示サイズは 250px 以上とする（最終レビュー後に変更）。
    - 1 モジュールを端末の整数ピクセルで描き、CSS の表示サイズはそこから決める。密な QR ほど大きく表示する。
    - 固定サイズへの非整数倍の拡大だと、モジュールの幅がばらつき、密な QR が画面越しに読み取れなくなるため（検証済み）。
- 色は、ダークモードでも常に「白地に黒」とする。読み取りアプリとの相性のため。
- アクセシビリティ: canvas に `role="img"` と `aria-label`（例: 「入力したテキストの QR コード」）を付ける。
- 容量超過など lean-qr が例外を投げた場合は、QR を消してエラーメッセージを表示する（化けた QR を出さない）。
- 生成は、送信のたびに前の結果を置き換える。空の入力では生成しない。
- 入力内容はどこにも保存しない（7.6 参照）。

### 7.4 CSP とプライバシー保護

`<head>` の最初の子要素として、次の `<meta>` を置く。

```html
<meta http-equiv="Content-Security-Policy" content="
  default-src 'none';
  script-src 'self';
  style-src 'self';
  img-src 'self';
  worker-src 'self';
  connect-src 'none';
  base-uri 'none';
  form-action 'none';
  require-trusted-types-for 'script';
  trusted-types kozo-sw">
```

- インラインの script、style、イベントハンドラー属性は使わない。
- `connect-src 'none'` について。ページ自身は `fetch` しない。Service Worker のスクリプト取得は `worker-src` の管轄。`'none'` で Service Worker の登録や更新に支障がないかは、実装時に確認する。支障があれば `'self'` に緩めてよい。
- favicon は、同一オリジンにファイルを置くか、置かないかのどちらかにする。`data:` URL の favicon は、`img-src` に `data:` を足す必要が出るため使わない。どちらにするかは実装者の判断でよい。
- `<meta name="referrer" content="no-referrer">` を置く。
- `<meta>` で指定する CSP の限界: `frame-ancestors`（クリックジャッキング対策）と違反レポートは使えない。ヘッダーを設定できない GitHub Pages では受け入れる。このツールには、クリックジャッキングで悪用できる操作がない。
- Trusted Types: DOM の操作は `textContent` と `createElement` などで行い、HTML 文字列のシンク（`innerHTML` など）は使わない。ポリシーは Service Worker 登録用の `kozo-sw` だけとする。
  - `createScriptURL` は `./sw.js` 以外を受け付けない。
  - 未対応ブラウザ向けに、Modern Web Guidance `trusted-types` の tinyfill（`trustedTypes` がなければ `createPolicy: (n, r) => r`）を使う。
- 参考: Modern Web Guidance は、外部通信を許可リストで制限する新機能 connection-allowlists（`restrict-outbound-connections`）を「単一エンジンのみの不安定な機能」として既定で非表示にしている。依頼者が明示的に指定していないため、本設計では使わず、標準の CSP で代替する。

### 7.5 Service Worker（オフライン対応）

- `sw.js` をサイトのルート直下に置き、`js/sw-register.js` から登録する。
  - 登録時の URL は Trusted Types ポリシー経由で渡す。
  - 登録するのは `'serviceWorker' in navigator` のときだけとする。
  - localhost、`127.0.0.1`、HTTPS 以外（`file://` など）では登録しない。ブラウザも登録を拒否する。
- キャッシュ戦略（最終レビュー後に変更）: **版ごとにまとめてプリキャッシュ ＋ キャッシュ優先**。
  - `CACHE_NAME` は、実行時のファイルの内容のハッシュ（`kozo-tools-app-<12 桁>`）とする。`npm run update-sw` で更新し、テストで不一致を検出する。
  - 新しい版は `skipWaiting()` で待たずに入れ替わる。
  - 古いキャッシュの削除は、自サイトの版の名前（`/^kozo-tools-app-[0-9a-f]{12}$/`）に限る。
  - 変更の理由: 当初の案（以下、ファイルごとの stale-while-revalidate）では、1 回の表示で古い版と新しい版のファイルが混ざった。ファイルを追加した更新でオフライン時に動かなくなることを、最終レビューで確認した。
- 当初の案（不採用）: **インストール時にプリキャッシュ ＋ stale-while-revalidate**。
  - `install` で、サイトのファイル一式（`./`、`index.html`、CSS、JS、vendor）をバージョン付きのキャッシュ（例: `kozo-tools-v1`）に保存する。初回アクセス直後から、オフラインで動く。
  - `fetch` では、同一オリジンの GET だけを扱う。キャッシュがあれば即座に返し、裏でネットワークから取り直してキャッシュを更新する。更新内容は次回の読み込みで反映される。
  - ナビゲーション（ページ遷移）のリクエストは、**アプリの URL（スコープの `./` と `./index.html`。クエリは無視する）に限って**キャッシュの `./` で応答する。
    - スコープ内の他のパス（`docs/` など。将来のツールのページも含む）は横取りせず、ネットワークに任せる。
    - クエリやフラグメントは付かない想定だが、付いた場合も `./` を返す。
    - キャッシュのキーに入力内容が入ることはない（入力は URL に載らないため）。
  - `activate` で、古いバージョンのキャッシュを削除する。
  - この戦略を選んだ理由: キャッシュ優先＋手動バージョン更新は、更新のたびのバージョン上げを忘れると利用者が古い版に固定される。ビルドのない構成では、その事故が起きやすい。stale-while-revalidate なら、ファイルの中身を変えるだけで更新が届く。キャッシュのバージョンを上げる必要があるのは、ファイルを増減させたときだけ。
- プリキャッシュの一覧は `sw.js` 内に手書きする。一覧の漏れはテストで検出する（7.8）。
- `skipWaiting` や `clients.claim` を使うかどうかは実装者の判断でよい。

### 7.6 データの扱い

- 入力内容は、JS の変数と DOM（入力欄、canvas）にだけ存在させる。
  - localStorage、sessionStorage、IndexedDB、Cookie、Cache Storage、URL（クエリやフラグメント）、`history.pushState` には書かない。
  - `autocomplete="off"` でフォーム履歴にも残さない（7.2）。
- 解析ツールなど、第三者のスクリプトは入れない。

### 7.7 CSS

- 自前の `css/main.css` に、Modern Web Guidance の `css` と `dark-mode` に沿って書く。
  - `@layer`（例: `reset, base, components`）で整理する。
  - デザイントークンは `:root` のカスタムプロパティにする。
  - `<meta name="color-scheme" content="light dark">` と `:root { color-scheme: light dark; }` を指定する。
  - 色は `light-dark()` で切り替える。`light-dark()` に未対応のブラウザ向けには、`prefers-color-scheme` で切り替える代替を用意する（ガイドの指示）。
  - フォーカスは `:focus-visible` と `outline` で示す。
  - タップ領域は 48px 以上にする。iOS で拡大されないよう、入力欄の文字サイズは `max(1rem, 1em)` にする。
- フォントはシステムフォント（`system-ui, sans-serif` を基本）。Lato と Google Fonts はやめる。
- 現行の雰囲気（上端の青い線 `#049DBF`、中央寄せ、細めの見出し）を踏襲する。
- ローディング演出（スピナーと白いフェード）は廃止する。現行では表示を意図的に 0.3〜0.6 秒遅らせており、パフォーマンスの方針に反するため。

### 7.8 テスト

- 開発時だけ使う `package.json` を追加する。devDependencies は `@playwright/test` と、デコード検証用の `jsqr`。サイト自体はビルド不要のまま。
- テストは Playwright（Chromium）で、ローカルの静的サーバー越しに行う。最低限、次を確認する。
  1. QR の往復確認: ASCII の URL、日本語、`𠮷野家で🍣` で生成し、canvas の画像を jsQR でデコードして入力と一致する。BOM も付かない。
  2. 他ドメインへのリクエストが 0 件: ページ読み込みから生成までの全リクエストが、同一オリジンで完結する。
  3. 入力内容がネットワークに出ない: 生成操作の前後で、入力文字列を URL やボディに含むリクエストがない。
  4. CSP 違反がない（`securitypolicyviolation` が発生しない）。
  5. Enter とボタンのどちらでも生成でき、ページ遷移が起きない。
  6. 未入力での送信と、容量超過の入力でエラーが表示され、QR が表示されない。
  7. オフライン: 一度読み込んだ後、オフラインにして再読み込みし、QR を生成できる。
  8. プリキャッシュの一覧と、実行時に使うファイル一式（`index.html`、`css/`、`js/` のうち LICENSE 以外、および `./`）が一致している。
- ストレージに何も残らないこと（localStorage などが空であること）も確認するのが望ましい。

### 7.9 ブラウザ対応（Baseline）

- 目標は **Baseline Widely available** とする（Modern Web Guidance の既定）。`CLAUDE.md` に「This project's Baseline target is Baseline Widely available.」と明記する。
- それより新しい機能（Trusted Types など）は、未対応のブラウザでも壊れない使い方（プログレッシブエンハンスメント）に限る。

### 7.10 Modern Web Guidance の使い方

- 実装中は、プラグインをインストールせず、CLI で該当ガイドを読んで従う（`npx modern-web-guidance@latest retrieve <id>`）。
- 主に参照するガイド: `forms`、`ime-safe-enter-submit`、`required-field-feedback`、`accessible-error-announcement`、`accessibility`、`css`、`dark-mode`、`security`、`trusted-types`、`privacy`、`performance`。
- 不安定な機能（volatile）として非表示にされたガイドは開放しない（`set-allow-volatile-features` は実行しない）。

### 7.11 ドキュメント

- `CLAUDE.md` を更新する。
  - 新しい構成。
  - 開発方法: ES モジュールと Service Worker のため、`file://` で直接開くのではなく、ローカルの静的サーバー（例: `python3 -m http.server`）で開く。
  - テストの実行方法。
  - Baseline の目標。
  - Service Worker のプリキャッシュ一覧とキャッシュバージョンを更新する条件。
  - プライバシー方針（外部通信ゼロ、入力を保存しない）。

## 8. 実装者に任せること

- `js/` 内のファイル分割、関数の構成。
- CSS の具体的な値（余白、文字サイズ、ダークモードの配色）。ただし 7.7 の方針の範囲内で決める。
- canvas の描画方法の細部（`toCanvas` を使うか、自前で描くか）。
- `skipWaiting` と `clients.claim` の採否、キャッシュ名の形式。
- favicon の扱い。
- テストのファイル構成と、静的サーバーの起動方法。

## 9. 決定の出どころ（設計者の判断として置いたもの）

以下は依頼者が明示していない点で、設計者が判断した。依頼者は判断を設計者に一任しているため、確定とする。

- 入力欄を `type="text"` と `inputmode="url"` にし、URL 以外も受け付ける。
- ボタン名を「Send」から「生成」に変える。
- 入力欄の近くに、プライバシーの一文（「入力内容はこの端末の中だけで処理され、どこにも送信されません」）を加える。
- ローディング演出の廃止と、Lato からシステムフォントへの変更。
- `file://` で直接開く開発方法をやめ、ローカルサーバーを前提にする。
- Service Worker を stale-while-revalidate にする。
- 開発専用の `package.json`（Playwright と jsQR）を追加する。
- Baseline の目標を Widely available にする。
- `.nojekyll` を置き、lean-qr を `.js` の拡張子で同梱する。
- 以前のブックマークレットを保存済みの利用者への告知は、ページには載せない。ページにはフォームだけを残す方針のため。代わりに、PR の説明に記載する。

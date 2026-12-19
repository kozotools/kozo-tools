# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Kozo Tools is a Japanese-language, **local-first** utility site. Every tool runs entirely in the browser: user input is never sent to any server or stored anywhere. There is no backend.

The site is built with Astro (static output) into `dist/` and served as static assets by Cloudflare Workers (Worker `kozo`, `https://kozo.hiz.workers.dev/`). Only the build output is served; the sources, tests and docs are not. The former GitHub Pages site (`https://kozotools.github.io/kozo-tools/`, published from the branch `gh-pages`) was cut over on 2026-12-16 as §4.9 of `docs/superpowers/specs/2026-12-14-astro-cloudflare-migration-design.md` describes: each of its pages is now only a relocation notice with a link to the new URL, and its `sw.js` is a kill switch. Keep `gh-pages` published until at least 2027-03-16; after that GitHub Pages may be stopped. `gh-pages` and `master` are separate sites: never merge one into the other.

It has a top page (`/`, a list of the tools) and nine tools, one page each: the QR code generator (QR, `/qr`), the JSON formatter/key sorter (JSON, `/json`), the two-color contrast checker (Contrast, `/contrast`), the password generator (Password, `/password`), the text diff checker (Diff, `/diff`), the URL encoder/decoder (URL, `/url`), the SVG to Data URL converter (SVG, `/svg`), the golden/silver ratio calculator (Ratio, `/ratio`) and the Unix timestamp converter (Timestamp, `/timestamp`). Tool names have no "KOZO": abbreviations in capitals, other words with a capital first letter (decision by hiz8, 2026-12-13).

Design: follow the Kozo Tools design system (redesign adopted by hiz8, 2026-12-13): keep pages simple and minimal, with as little explanatory text as possible; show a control only when it is needed.
- Light theme only (dark mode was removed; `color-scheme: light`).
- No execute buttons: results follow the input, and empty input shows nothing (no error).
- Results are announced through a visually hidden `role="status"` only on commit (`change`), 500 ms later; any `input` cancels it (`src/scripts/announce.js`).
- Each tool page has a header with a "Kozo Tools" link to the top page and the tool name as `h1`; there is no navigation between tools. Only the top page's footer has the privacy line.
- Use the design tokens in `src/styles/site.css` (custom properties), never literal values. Main controls are `--size-control` high, secondary ones `--size-control-s`. Operable controls have a 1px `--border` outline; read-only results have no border and the `--surface-result` fill.

This project's Baseline target is Baseline Widely available.

Features newer than that target (e.g. Trusted Types) may only be used as progressive enhancement: the site must keep working where they are unsupported.

## Privacy rules (do not break)

- **No cross-origin requests at all**: no CDN, web fonts, analytics or APIs. A library comes from npm as a dependency pinned to an exact version and is bundled by the build; its license text ships with the site (`LICENSE_COPIES` in `integrations/offline.mjs` copies lean-qr's to `dist/licenses/lean-qr.txt`, unhashed, not precached and not referenced by any page). Cloudflare features that inject scripts or beacons (Web Analytics and the like) stay off.
- **Never store or transmit input**: no localStorage/sessionStorage/IndexedDB/cookies, no input in URLs (query or fragment) or history; form fields use `autocomplete="off"`.
- The CSP is sent as an HTTP header. `src/site-policy.js` is its only definition; the build writes it into `dist/_headers`. Pages carry no CSP `<meta>` (a build test checks this).
  - Pages (`/*`): `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types kozo-sw`.
  - Exception: `/svg` has `img-src 'self' data:`, only so its preview `<img>` can show the converted Data URL. An SVG loaded as an image runs no scripts and loads nothing (decision by hiz8, 2026-12-09). Every other page keeps `img-src 'self'`. `_headers` first removes the page CSP (`! Content-Security-Policy`) and then adds this one; adding it alone would apply both and still block `data:`.
  - `/sw.js` gets its own CSP, `default-src 'none'; connect-src 'self'` (removed and replaced the same way): a header CSP also applies to the worker script, and the page CSP's `connect-src 'none'` would block the precache.
  - `connect-src 'none'`: the page never fetches.
  - `form-action 'none'`: a form submission can never send input to a server, even if JS fails.
  - `require-trusted-types-for 'script'; trusted-types kozo-sw`: no HTML string sinks (`innerHTML`, `document.write`, ...); build DOM with `createElement`/`textContent`. `kozo-sw` is the only policy, used to register the Service Worker.
  - Every path also gets `Referrer-Policy: no-referrer` and `X-Content-Type-Options: nosniff`. `_headers` sets no `Cache-Control`, so every response, hashed files under `/_astro/` included, gets Cloudflare's default `public, max-age=0, must-revalidate`.
  - No long-lived `Cache-Control` on `/_astro/*` (decision by hiz8, 2026-12-16): `_headers` rules match by path, so such a rule would also mark the 404 for a missing hashed file as `immutable`, and a browser could keep that 404 for a year. Do not add one back without solving that; after the first visit the Service Worker serves the files cache-first anyway.
- No inline `<script>`, `<style>`, `style=` or `on*=` attributes in the output. `astro.config.mjs` keeps Astro from inlining (`build.inlineStylesheets: 'never'`, `vite.build.assetsInlineLimit: 0`), and `tests/build/output.test.mjs` checks every built page.
- The dev server (`astro dev`) runs without a CSP. The CSP, the headers and offline use are tested only against the build output (`wrangler dev`).
- Known exception, NEL (decision by hiz8, 2026-12-15): on `*.workers.dev` Cloudflare adds `Report-To` and `NEL` response headers (endpoint `a.nel.cloudflare.com`, `success_fraction` 0). A browser that supports NEL reports network failures for the site there (the page URL, referrer, method, status, server IP, error type; never user input). This is accepted for now; it is to be turned off when the site moves to a custom domain (the setting is per zone).

## Hosting and deployment

- `wrangler.jsonc`: the production Worker `kozo`. No Worker script, only static assets: `assets.directory: "./dist"`, `html_handling: "drop-trailing-slash"`, `not_found_handling: "404-page"`, and `"send_metrics": false` (no wrangler usage metrics). `"dependencies_instrumentation": { "enabled": false }` keeps `wrangler deploy` and `wrangler versions upload` from sending the npm dependency list to Cloudflare, which `send_metrics` does not stop (decision by hiz8, 2026-12-16); `wrangler dev` never collects it, so the test config does not need it. The empty top-level `"previews": {}` block is needed by `npx wrangler preview`.
- URLs: the top page is `/`, each tool `/<slug>`. `/qr.html`, `/qr/`, `/index.html` and `/index` are redirected (307) to `/qr` and `/`, keeping the query. An unknown path gets `src/pages/404.astro` with status 404 and the page CSP. Links inside the site are root paths (`/qr`).
- Workers Builds (Cloudflare's GitHub integration): the production branch is `master`; the build command is `npm ci && npm run build`; Node comes from `.node-version` (24). Other branches run `npx wrangler preview`. Preview URLs look like `<deployment-id>-kozo.hiz.workers.dev` and `<branch>-kozo.hiz.workers.dev` and are public.
- Known difference, preview 404 (decision by hiz8, 2026-12-15): on Workers preview URLs an unknown path returns a bare 404 without the 404 page and without the `_headers` headers, so the privacy tests `an unknown URL gets the 404 page with the page CSP` and `a missing file under /_astro/ gets the 404 page, revalidated, never immutable` fail there. Production serves the 404 page with the page CSP, and every privacy test passes against production. The tests are kept as they are.
- Checking a deployed site: `KOZO_BASE_URL=https://… npx playwright test tests/privacy.spec.mjs` runs the privacy tests against a deployment (it starts no local server). The offline and per-tool specs are for the local `wrangler dev` server only.
- Cloudflare login, manual deploys (`wrangler login`, `wrangler deploy`) and dashboard settings are done by hiz8 locally, not in a coding session.
- CI (`.github/workflows/test.yml`): on pull requests and pushes to `master`, with Node from `.node-version`: `npm ci`, `npx playwright install --with-deps chromium`, `npm test`. The oracles are not run in CI (too slow); run them locally.

## Architecture

| Path | Role |
|---|---|
| `astro.config.mjs` | Astro config: `output: 'static'`, `trailingSlash: 'never'`, `compressHTML: false` (HTML comes out as written), `build.format: 'file'` (`qr.astro` → `qr.html` → `/qr`), `build.inlineStylesheets: 'never'`, `vite.build.assetsInlineLimit: 0`, `devToolbar.enabled: false`; registers `integrations/offline.mjs` |
| `wrangler.jsonc` | Production Worker `kozo` (static assets only) |
| `.node-version` | `24` (CI and Workers Builds) |
| `integrations/offline.mjs` | Astro integration run at `astro:build:done`: writes `dist/_headers` and `dist/sw.js`, copies license texts. Its logic is exported as pure functions (`renderHeaders`, `precacheList`, `cacheName`, `renderServiceWorker`) |
| `src/site-policy.js` | CSP and response headers (the only definition) |
| `src/tools.js` | `TOOLS`: the tool registry (`slug`, `name`, one-line `description`), in top-page order. The top page and the tests' page lists (`tests/helpers/tools.mjs`) come from it; the Service Worker's lists come from the built pages in `dist`. Two tests also hold a fixed copy of the list as their expected value (see Adding a tool) |
| `src/service-worker.js` | Service Worker template (see Offline) |
| `src/layouts/Shell.astro` | `<head>`, header and footer of every page |
| `src/components/*.astro` | Markup repeated in two or more tools |
| `src/pages/*.astro` | `index.astro`, `404.astro` and one `<slug>.astro` per tool |
| `src/scripts/*.js` | Each page's UI script and the shared UI helpers |
| `src/lib/*.js` | DOM-free computation modules (owned by the oracles) |
| `src/styles/site.css` | The design system |
| `src/styles/tools/<slug>.css` | One tool's own CSS |

### Pages, layout and components

- `src/layouts/Shell.astro` (props `title`, `home`): imports `src/styles/site.css`; writes the `<head>` (charset, viewport, `color-scheme: light`, `referrer` `no-referrer`, and the title `<Name> - Kozo Tools`, or `Kozo Tools` on the top page), the `.k-shell` body, the header (the top page: the site name as `h1`; a tool: a "Kozo Tools" link to `/` and the tool name as `h1`) and the footer (the privacy line only on the top page). The page's `<main>` and its `<script>` go in the slot, so the script is output inside `<body>`.
- Each tool page `src/pages/<slug>.astro` imports `Shell`, its components and its CSS if it has any (`import '../styles/tools/<slug>.css'`), and loads its UI with `<script>import '../scripts/<slug>.js';</script>`. Use a `<script>` without attributes: Astro then bundles it into a hashed module under `/_astro/` (an attribute such as `is:inline` would leave an inline script).
- `src/pages/index.astro`: the top page. Lists `TOOLS` as `ul.k-words`; each link's `aria-describedby` points to its visually hidden one-line description. Loads `src/scripts/home.js`.
- `src/pages/404.astro`: the minimal 404 page (no script, not precached).
- Inline SVG icons: Astro rewrites a self-closing SVG child (`<path/>` → `<path></path>`), so pages emit such icons from a constant string with `<Fragment set:html={icon} />` (Contrast's swap icon, Password's refresh icon). This is build-time output of a constant, not a runtime HTML sink, so the Trusted Types rule is unaffected.
- Components: add one only for markup repeated in two or more tools, with props only for what varies; the HTML and attributes it emits (`aria-*`, `autocomplete="off"`, ...) are the same as hand-written markup.
  - `src/components/CopyButton.astro` (props `for` → `commandfor`, `variant` → classes after `k-button`, optional `label` → `aria-label`): the `span.k-copy` with the copy button and its `.copy-tip` (`src/scripts/copy-button.js`). Used by JSON, Password, URL and SVG.
  - `src/components/Segmented.astro` (props `id`, `label` → `aria-label`, `options` `[{ value, label }]`, optional `class` after `k-segmented`): a Segmented control (`src/scripts/segmented.js`) whose first option starts pressed, one button per line. Used by JSON, Diff, URL, SVG and Timestamp.

### Scripts and computation modules

- `src/scripts/home.js`: Shows the description of the hovered or focused tool in `#tool-desc` (`aria-hidden`, since the links already describe themselves).
- `src/scripts/qr.js`: QR UI. Draws the QR code on `#qr-canvas` with lean-qr (the npm package, bundled) on every `input`.
  - Always black on white, with a 4-module quiet zone.
  - Each module is a whole number of device pixels and the CSS size follows from that (at least 250px), so dense codes stay scannable on screen.
  - The form's submit (Enter in the one text field) is cancelled and only redraws. Do not add Enter `keydown` handlers.
  - Empty or whitespace-only input shows nothing. Text too long for a QR code is an input error in `#qr-status` (`aria-invalid` + `aria-describedby`).
- `src/scripts/field-feedback.js`: Shared by Contrast, Password, Ratio and Timestamp. Syncs `aria-invalid`/`aria-describedby` with `:user-invalid`, plus an optional custom error. A field whose value was set by script (never `:user-invalid`) shows its error while it has `data-show-error` and is invalid; CSS matches the same condition.
- `src/scripts/segmented.js`: Segmented control (one of 2–4 `button[data-value]` with `aria-pressed`). `bindSegmented(group, onChange)` never moves focus. The pressed button is bold, so each button's `data-label` (a copy of its text) reserves both its normal and its bold width in CSS (bold is not always wider: in some fonts a space is wider at the normal weight), and a selection never changes the widths; change a label only with `setSegmentLabel(button, label)`, which keeps both in step.
- `src/scripts/announce.js`: `createAnnouncer(region)`: `later(message)` announces 500 ms later (a repeated message gets a trailing NBSP so VoiceOver reads it again), `cancel()` drops a pending one.
- `src/scripts/live-update.js`: `liveUpdate(run)`: runs at once for inputs up to 20,000 characters and 250 ms after typing pauses for larger ones (JSON, Diff, URL, SVG); `flush()` runs a pending update before a commit is announced.
- `src/scripts/auto-height.js`: Below 48rem, multi-line fields start at 6 lines and grow with their content up to min(16 lines, 60dvb) (`field-sizing: content` in CSS). Only where `field-sizing` is unsupported, `autoHeight()` sets the height by script, and `fitHeight(field)` is called after a script changes a value.
- `src/lib/json-format.js`: DOM-free JSON parser and serializer (unit-tested in Node by `tests/unit/json-format.test.mjs`). Not `JSON.parse`, because that would change the data:
  - number literals are kept exactly as written (`12345678901234567890`, `1.50`, `1E5`);
  - duplicate keys are all kept, and reported;
  - objects are arrays of entries, so `__proto__` is plain data.
  - Key sorting is recursive, stable, and by UTF-16 code unit (locale-independent): entries are grouped by key and the distinct keys are sorted with the default `sort()`, so no comparator (and no engine difference in how one is used) is involved. Arrays keep their order.
  - Syntax errors are `JSONSyntaxError` with an index; the UI shows line/column (in code points), selects the spot and scrolls to it.
  - The index never points past the first unreadable character. An input that ends inside an unclosed `{`, `[` or `"` (including inside an escape such as `\u12`) points at its opening; a trailing comma points at the comma. The message names the character at the index as `「x」` (one code point), 改行, タブ, `制御文字 U+XXXX` or `空白文字 U+XXXX` (decisions by hiz8, 2026-12-08).
  - Strings are read with a loop plus a single-character-class regex (`PLAIN_CHARS`), never one big alternation regex: that overflows V8's regex stack on strings of ~10M characters.
  - Nesting is capped at `MAX_DEPTH` (1000) and reported as a `JSONSyntaxError`, so no browser hits its own stack limit (whose error type differs: `RangeError` in Chromium, `InternalError` in Firefox).
  - Write invisible characters as escapes (`'\uFEFF'`, `'\u00A0'`), never literally.
- `src/scripts/json.js`: JSON UI. Formats on every `input` (`src/scripts/live-update.js`); there is no submit button. Indent is a Segmented control (2 / 4 / タブ / 1 行) and "キーを並べ替え" a checkbox, both in the result header; changing them re-renders from the kept parse tree (never re-parses or moves focus). A syntax error is an input error (`aria-invalid` + `aria-describedby` to the status) with line/column, and the 「エラーの位置へ」 text button selects the spot and scrolls to it. The copy button comes from `src/scripts/copy-button.js`.
- `src/lib/contrast-ratio.js`: DOM-free WCAG 2.x math (unit-tested in Node by `tests/unit/contrast-ratio.test.mjs`).
  - Reads the browser's sRGB serialization (`color(srgb r g b / a)`, or legacy `rgb()`/`rgba()`; a missing `none` component counts as 0), clamps out-of-gamut values and rounds to 8 bits before computing. The out-of-gamut note shows when a channel rounded to 8 bits (`round(v × 255)`) falls outside 0–255 (decision by hiz8, 2026-12-08).
  - Relative luminance uses the 0.04045 threshold. A translucent foreground is composited over the background with 8-bit channels and an 8-bit alpha (as painted), so engines that serialize 50% as `0.5` or `0.501961` agree.
  - The ratio is shown **truncated** to two decimals (4.499 → `4.49:1`), never rounded up into a pass. A tiny epsilon keeps exact thresholds from failing on floating-point error.
  - Criteria: text AA 4.5 / AAA 7 (SC 1.4.3 / 1.4.6), large text AA 3 / AAA 4.5, UI components and graphics AA 3 (SC 1.4.11, no AAA).
- `src/scripts/contrast.js`: Contrast UI. Layout: [picker + text] ⇄ (icon button) [picker + text]; the preview card and the ratio side by side, the ratio followed by the text AA/AAA verdicts; the full WCAG table in a 「判定の内訳（WCAG 2.x）」 disclosure. Below 36rem the fields stack with the swap button to their right.
  - Any CSS color the browser understands is accepted: it is set on hidden probe elements through the CSSOM (not blocked by CSP), then converted with `color-mix(in srgb, X, X)` and read back from `getComputedStyle`. Never parse colors with a canvas readback: Safari/Firefox/Brave fingerprinting protection adds noise to it.
  - The probes set `forced-color-adjust: none`; otherwise forced colors mode turns every color into `CanvasText`.
  - Only colors fixed by the input itself are accepted. Rejected: CSS-wide keywords, and (after decoding CSS escapes, so `v\61 r(` is caught) `var()`, `env()`, `attr()`, `if()`, `light-dark()`, `currentcolor`, system colors and `-webkit-`/`-moz-`/`-internal-` keywords. As a backstop the color is resolved in two probes with different inherited `color` and `color-scheme`, and rejected if the results differ. The color-mix argument is the probe's re-serialized specified value, never the raw input.
  - The background must be opaque (custom validity). An empty or whitespace-only field shows no result and no error; other errors use `setCustomValidity`. Errors follow `:user-invalid` via `src/scripts/field-feedback.js`; after a swap, fields get `data-show-error` so a moved-in error is shown.
  - Results update on every `input` (text or `<input type="color">`, kept in sync), but are announced through one visually hidden `role="status"` only on `change` (commit) and swap, 500 ms later so they don't talk over focus changes. Any `input` cancels a pending announcement. On an error, the committed field's error is announced first.
  - There is no submit path: two text fields and no submit button block implicit submission, and Enter commits through `change`.
  - The preview is painted with the computed 8-bit colors via custom properties (`style.setProperty`), with `forced-color-adjust: none`. Pass/fail is shown with text and a decorative icon, not color alone.
- `src/scripts/copy-button.js`: Shared copy button (JSON, Password, URL and SVG; markup from `src/components/CopyButton.astro`). `<button command="--copy" commandfor="<id>">` followed by a `.copy-tip` `role="status"` (shown over the content below the button, so nothing moves); copies the target's `value` with the Async Clipboard API. Uses Invoker Commands with a click fallback (only one of them is registered). Whenever a tool replaces the target's value it calls `resetCopy(target)`, so a new value never looks copied while the clipboard still holds the old one. A button without a target (Ratio's results) uses `copyText(button, read)` and `resetCopyButton(button)`; `read` is called again after the write, and a changed value shows no confirmation.
- `src/lib/password-gen.js`: DOM-free password generator (unit-tested in Node by `tests/unit/password-gen.test.mjs`).
  - Randomness comes only from `crypto.getRandomValues`, never `Math.random`.
  - Characters are picked by rejection sampling (`randomIndex`): 32-bit values at or above the largest multiple of n are redrawn, so there is no modulo bias.
  - "Each selected kind at least once" redraws the **whole** password until it holds every kind, so every valid password is equally likely (placing one of each kind and shuffling would not be).
  - Kinds: A–Z, a–z, 0–9 and the 32 ASCII symbols. The symbol list is editable (ASCII symbols only). "Exclude ambiguous" removes `0Oo1lI` from letters and digits only.
  - Strength is the exact entropy `log2(number of possible passwords)` (inclusion-exclusion with BigInt for "each kind"), floored. Labels: <50 弱い, 50 普通, 80 強い, 128 とても強い.
  - A count just below a power of two (common with "each kind") rounds up to that power in floating point; `log2BigInt` keeps the result below it, so the floored strength is never one bit too high.
- `src/scripts/password.js`: Password UI. The result row is the read-only password, an icon button 作り直す (the form's submit) and the primary コピー; the strength meter shows a word only, never bits. 文字数 is a number field and 使う文字 four chips (`.k-chips--fill`); 使う記号 and the two option checkboxes are in a 「詳細設定」 disclosure.
  - Generates one password on load (not announced), on 作り直す and on each option `change`.
  - Invalid settings (length outside 4–128, bad symbol list, no kind selected) clear the password. Field errors follow `:user-invalid` via `src/scripts/field-feedback.js`. The "no kind" error is shown at once, and the fieldset's `aria-describedby` points to it only while it is shown (a hidden element referenced by `aria-describedby` is still read).
  - Each generation is announced (length and strength, never the password) through a visually hidden `role="status"`, and so is the first error after an option change (focus stays on the control, whose `aria-invalid` change is rarely read). A repeated message gets a trailing NBSP so VoiceOver reads it again.
  - Invalid symbol-list characters that are invisible or hard to tell apart (`\p{C}`, `\p{Z}`, `\p{M}`) are shown as `U+XXXX`.
  - The meter's `max`/`low`/`high`/`optimum` come from `STRENGTHS`, never from HTML.
  - The result textarea looks like a one-line value and wraps long passwords; without `field-sizing: content` it is sized to its content by script (and on width changes).
- `src/lib/text-diff.js`: DOM-free text diff (unit-tested in Node by `tests/unit/text-diff.test.mjs`).
  - Lines split on `\n` only (textarea values are already normalized). A final newline does not add a line; a difference only there is reported separately (`finalNewlineDiffers`).
  - Line diff: Myers O(ND), linear-space middle snake, iterative (no recursion). Lines are interned to integers first.
  - Work is capped (`LINE_BUDGET`); past it, the remaining ranges become "delete all, insert all" (valid but not minimal, `exact: false`), so huge, very different inputs never hang the page.
  - Within each change, the k-th deleted and k-th inserted lines are paired and diffed by word (`Intl.Segmenter`, which also splits Japanese; regex fallback). Pairs sharing under 30% are shown as whole-line changes, and so are pairs longer than `INLINE_MAX_LENGTH` (checked before splitting into words).
  - "Ignore whitespace" removes all whitespace from the comparison keys (like `diff -w`). In word diffs it skips whitespace tokens, computes the 30% share without them, and does not mark a change run whose words only gained or lost spaces (`foo bar` → `foobar`).
  - Never pass an array of unknown size as spread arguments (`push(...list)`): past ~120k elements it throws `RangeError`. Use a loop.
  - `diffSequences` also returns `cost` (diagonals examined). Tests check work with it, not with wall-clock time.
- `src/scripts/diff.js`: Diff UI. Compares on every `input` of either field (`src/scripts/live-update.js`); both fields empty shows nothing. The result header holds the counts (削除 n 行・追加 n 行), a Segmented 左右 / 1 列 and the checkboxes 空白を無視 / 同じ行を省略; option changes never move focus. Below 48rem the table is always one column and the Segmented control is hidden. The result is a `<table>` (side by side or one column) built with `createElement`; changed rows carry a visible `+`/`-` with visually hidden "追加"/"削除", and changed words use `<ins>`/`<del>` with underline/line-through, so nothing relies on color alone. Unchanged lines more than 3 lines from a change are folded by default.
  - Word diffs are computed only for rendered rows, cached per comparison (switching the view or folding never recomputes them), skipped when the line diff is not `exact`, and capped at `INLINE_TOTAL` characters per comparison.
  - At most `MAX_ROWS` (5000) rows are rendered; the rest is summarized in a last row and in the status.
  - The line-number column width comes from `data-digits` mapped in CSS (no `style` attribute). Column headers stay in a visible `<thead>`; only the text inside each `<th>` is `.visually-hidden`, so table semantics survive in every screen reader.
  - Unexpected errors are logged with `console.error` and shown as a generic failure.
- `src/lib/url-codec.js`: DOM-free percent-encoding (unit-tested in Node by `tests/unit/url-codec.test.mjs`).
  - Text is encoded as UTF-8 bytes, each written `%XX` with uppercase hex. Three formats decide which characters stay as they are:
    - `component` (URL の一部): only RFC 3986 unreserved characters (`A–Z a–z 0–9 - . _ ~`), so `! ' ( ) *` are encoded too (unlike `encodeURIComponent`).
    - `uri` (URL 全体): unreserved and reserved characters (`: / ? # [ ] @ ! $ & ' ( ) * + , ; =`), and an existing `%XX` stays as written (never `%25XX`); any other `%` becomes `%25`.
    - `form`: `application/x-www-form-urlencoded` as in the WHATWG URL Standard (alphanumerics and `* - . _`; a space becomes `+`), the same as `URLSearchParams`.
  - Decoding restores every `%XX` (any case) in every format; `form` first turns `+` into a space. Other characters are kept, a lone surrogate included.
  - Errors are `PercentEncodingError` with `index`/`end` (UTF-16 indexes of the range), and nothing is replaced silently: a lone surrogate when encoding; when decoding, a `%` without two hex digits (range: the `%`) or ill-formed UTF-8 (Unicode Table 3-7; range: from the lead byte through the last byte that still fit). The first error in the text wins.
  - The conversion itself is `encodeURIComponent`/`encodeURI`/`decodeURIComponent` plus a fix-up regex (fast on large inputs). Errors are found before calling them (`assertDecodable`, with the lead-byte table `LEADS`), so they never throw `URIError`.
  - These rules and designs are laws adopted by hiz8 (GitHub hiz8), 2026-12-09.
- `src/scripts/url.js`: URL UI. Two editable fields, テキスト and エンコード済み: typing in either rewrites the other on every `input` (`src/scripts/live-update.js`), so there is no direction option. The field typed in last is the source; the format Segmented control (URL の一部 / URL 全体 / フォーム) re-converts from it without moving focus. An empty source empties the other field. An error is shown under the source field with line/column (in code points, via `lineColumn` from `src/lib/json-format.js`) as an input error, the other field is emptied, and 「エラーの位置へ」 selects the range. Each field has a copy text button (`src/scripts/copy-button.js`).
- `src/lib/svg-data-url.js`: DOM-free SVG to Data URL conversion (unit-tested in Node by `tests/unit/svg-data-url.test.mjs`).
  - Leading and trailing XML whitespace (space, tab, CR, LF) is removed: whitespace before an XML declaration makes the SVG unreadable. Nothing left → `null`.
  - The body is UTF-8 (lone surrogates become U+FFFD, as `TextEncoder` does). The MIME type is `image/svg+xml` with no `charset`.
  - URL encoding keeps only `A–Z a–z 0–9`, space and `-._~!$'()*+,;=:@/?` as is and writes every other character as the `%XX` of its UTF-8 bytes (uppercase hex), so the result can go as is into a double-quoted HTML attribute, a CSS `url("…")` and an HTML `<style>`: `%` and `#` (URL syntax), `"`, `&`, `\`, `<`, `>` (HTML/CSS), tabs, newlines and control characters (removed when a URL is parsed), and all non-ASCII. Quotes are never swapped and whitespace is never collapsed: the Data URL reads back as exactly the trimmed input. Unsafe runs go to `encodeURIComponent` in one `replace`.
  - Base64 is RFC 4648 (`+/`, padded). The binary string for `btoa` is built in 0x8000-byte pieces (argument count limit).
  - `cssURL` wraps a Data URL in `url("…")`; the URL never holds `"`, `\` or a newline.
- `src/scripts/svg.js`: SVG UI. Left: the SVG field with a 「ファイルを選ぶ」 text button; right: the preview frame (aligned with the top of the SVG field) and the result (aligned with its bottom), with Segmented URL / Base64 and Data URL / CSS controls.
  - Converts on every `input` (`src/scripts/live-update.js`). The file button opens the hidden file input; a chosen file is read locally (`File.text()`), put into the textarea and converted at once; the file input is then cleared.
  - Changing an option re-converts without moving focus.
  - The preview is the result's Data URL in an `<img>`. Its `decode()` decides the status: a result that cannot be shown as an image gets a warning (the Data URL is still shown). The status is set once, after the preview settles; an older render that settles late is dropped.
  - Empty or whitespace-only input shows nothing (no error).
- `src/lib/ratio-calc.js`: DOM-free golden/silver ratio math (unit-tested in Node by `tests/unit/ratio-calc.test.mjs`).
  - The golden ratio is φ = (1 + √5) / 2; the silver ratio is 1 : √2 (大和比, the A paper ratio), not 1 : (1 + √2).
  - For each ratio r, a length a gives two results: `long` a × r and `short` a ÷ r (no split into r : 1; decision by hiz8, 2026-12-09).
  - Each result is the **true value** rounded to the chosen decimals (0–`MAX_DECIMALS`, 10), never a floating-point product: `(Number(text) * φ).toFixed(d)` gets the last digit wrong for about 1.6% of inputs. The input is read as a decimal integer and scale, every factor is (p + √s) / t, and rounding uses a BigInt integer square root. The true value is irrational for a > 0, so it is never exactly halfway.
  - `parseLength` accepts digits with at most one `.` (full-width digits and `．` are read as ASCII, surrounding whitespace is ignored), at least one and at most `MAX_DIGITS` (30) digits. No sign, exponent or thousands separator. Errors: `empty`, `invalid`, `too-long`.
- `src/scripts/ratio.js`: Ratio UI. 長さ and 小数点以下 (a number field, 0–10, suffix 「桁」) side by side; the results table and the figure side by side. Results update on every `input`; they are announced through a visually hidden `role="status"` only on commit (`change`, Enter, or a decimals change), 500 ms later, and any `input` cancels a pending announcement. With two fields Enter does not submit, so an Enter `keydown` (ignored while an IME is composing) commits; change and Enter announce once. An empty length shows no result and no error; other errors use `setCustomValidity` (decimals use `min`/`max`/`step`/`required`) and follow `:user-invalid` via `src/scripts/field-feedback.js`.
  - Each result is a `<button>` (dotted underline, so it reads as interactive; the shown one gets a tint and a solid underline). Hovering, focusing or clicking it shows it in the figure beside the table, which keeps showing the last one picked (golden `long` at first) and follows new input. It draws the ratio rectangle (long side across, `aspect-ratio` from `--ratio`, gray fill and a 1px black border, never blue) with the input and the result on its sides. The shape uses floating-point ratios (visual only); every label is the input or a `calculate` result. An invalid length hides the figure and disables the buttons.
  - Clicking a result (or Enter/Space on it) also copies its text with `copyText`. The `.copy-tip` after it shows over the space to the number's left (absolute, so the table never changes width); only the last copied result shows it, and a result whose value changes is reset. The buttons' `aria-describedby` points to a visually hidden 「押すとコピーします。」 (their name stays the number).
- `src/lib/unix-time.js`: DOM-free Unix timestamp ⇔ date conversion (unit-tested in Node by `tests/unit/unix-time.test.mjs`).
  - Instants are BigInt nanoseconds since the epoch, never floating point, so fractional timestamps (`1700000000.123456789`) round-trip exactly. Precision is capped at nanoseconds (`precision` error past it; trailing zeros do not count).
  - Units: `s` and `ms`. `detectUnit(text)` tells them apart by the integer digits (leading zeros not counted): up to 11 is `s`, 12–14 is `ms`, more is `'unknown'`; text that is not a number gives `null` (decision by hiz8, 2026-12-13). Timestamps are written with only the decimals needed (`1700000000.5`, `-0.000001`); the current time (`nowTimestamp`) is floored to the unit.
  - Dates are years 0001–9999 in the zone shown (`range` error otherwise), proleptic Gregorian, no leap seconds, written `YYYY-MM-DD HH:mm:ss[.fraction]` with only the fraction digits needed.
  - Date input: `YYYY-MM-DD`, `YYYY/MM/DD` or `YYYY年M月D日`, optionally `T` or whitespace and `H:mm[:ss[.fraction]]` (`,` also accepted as the decimal mark), optionally an offset (`Z`, `UTC`, `GMT`, `±HH:MM`, `±HHMM`, `±HH`, up to 23:59), which wins over the chosen zone. Full-width characters are read through NFKC, U+2212 as `-`, surrounding whitespace is ignored. A date or time that does not exist (`2023-02-29`, `24:00`, `:60`) is a `date` error.
  - A zone is `{ offsetAt(epochMs) }` (UTC offset in ms): `UTC`, or `LOCAL` (read from `Date`'s local getters). A local time that occurs twice resolves to the earlier instant; one skipped by a DST gap is read with the offset before the gap (like `Date` and Temporal's `'compatible'`), using the offsets one day before and after as candidates.
- `src/scripts/timestamp.js`: Timestamp UI. Two text fields side by side (stacked on a phone): タイムスタンプ (with a 現在時刻 text button, and the detected unit 秒/ミリ秒 as a suffix inside the field) and 日時 (with a quiet Segmented zone switch: この端末（zone name from `Intl.DateTimeFormat().resolvedOptions().timeZone`）or UTC). There is no unit option: the unit comes from `detectUnit` on the timestamp field, and a date is written in the last detected unit (seconds at first).
  - Typing in either field rewrites the other on every `input`. The field typed in last is the source: changing the zone re-reads its text and rewrites the other field. On load and after 現在時刻, both fields show the current time and a zone change keeps that instant (reformatting both).
  - An empty source empties the other field without an error. An invalid source empties the other field. Errors use `setCustomValidity` (no `required`, so an emptied derived field never shows one) and follow `:user-invalid` via `src/scripts/field-feedback.js`.
  - Announcements go through one visually hidden `role="status"` only on `change`, a zone change or 現在時刻, 500 ms later; any `input` cancels a pending one. Two text fields and no submit button block implicit submission.
- `src/scripts/sw-register.js`: Registers `./sw.js` (`/sw.js`, since every page is at the root) through the `kozo-sw` Trusted Types policy (with a tinyfill for unsupported browsers). Only runs in secure contexts; a failed registration is silent. Every page script imports it.

### Styles

- `src/styles/site.css`: Own stylesheet, imported by `Shell.astro`. Declares the layers `reset, base, components, tools` and holds the design system: its tokens as custom properties and its components as `k-` classes (Shell, Field, Button, Copy, Segmented, Checkbox, Chip, Disclosure, Status, ToolWords) in `reset`, `base` and `components`. It has no `@layer tools` block (a build test checks this). Light only, system font stack.
- `src/styles/tools/<slug>.css`: one tool's own rules, imported by its page only. Each file starts with the same `@layer reset, base, components, tools;` line (so the layer order holds whatever order the CSS is output in) and puts its rules in `@layer tools`. A tool without rules of its own has no file (Timestamp has none).

## Offline (Service Worker)

The build makes the Service Worker; nothing is maintained by hand (there is no `update-sw` step and no hand-written file list).

- At `astro:build:done`, `integrations/offline.mjs` fills the three placeholders of `src/service-worker.js` and writes `dist/sw.js`:
  - `PRECACHE_URLS`: every file in `dist` except `sw.js`, `_headers`, `_redirects`, `licenses/` and `404.html`, with HTML listed by its served URL (`index.html` → `/`, `qr.html` → `/qr`).
  - `PAGES`: the precached HTML pages (`/`, `/qr`, ...).
  - `CACHE_NAME`: `kozo-tools-app-` + the first 12 hex digits of SHA-256 over each precached file's path and contents plus `dist/_headers`. Cached responses keep their headers (the CSP), so a deploy that changes only `_headers` must still change `sw.js`, or returning users would keep the old CSP.
- Behaviour:
  - Install fetches the whole set with `cache: 'reload'`, at the canonical (unredirected) URLs, into one versioned cache; if any request fails, nothing is replaced. Then `skipWaiting()`: a new version takes over at once.
  - Activate deletes only its own old caches (`/^kozo-tools-app-[0-9a-f]{12}$/`), then `clients.claim()`.
  - Navigations to a pathname in `PAGES` are answered from the cache (the query is ignored). `/index.html`, `/index`, `/<x>.html` and `/<x>/` whose canonical form (`/`, `/<x>`) is in `PAGES` get a 307 redirect to it, keeping the query, as the server does online. Other paths (`/nope`) are not intercepted.
  - Requests for a precached path are served **cache-first** (the network only if the entry is missing), so a page never mixes files from two versions. Non-GET and cross-origin requests are left alone.
  - Every page is precached, so all tools work offline after visiting any one of them.
- The assumption that keeps versions apart: every file a page references is a hashed file under `/_astro/` (checked by `tests/build/output.test.mjs`). A page from a later deploy references different names, so it never picks up an older cache's files, and the Service Worker needs no "page it does not know" check. Do not make a page reference an unhashed file (`public/` stays empty).
- The 404 page and the license texts are not precached.
- On `astro dev` there is no `sw.js`, so registration fails silently and no cache is left behind.
- How an update reaches users: on the first visit after a deploy, the page still comes from the old cache while the browser installs the new Service Worker, which takes over immediately. The new version appears on the next load.
- Kill switch, if the site ever moves (custom domain, new path) or the SW must be retired: deploy a `sw.js` without a `fetch` handler that calls `skipWaiting()` on install and, on activate, in this order:
  - lists the open clients (`clients.matchAll({ type: 'window' })`), before unregistering,
  - deletes its own caches,
  - calls `self.registration.unregister()`,
  - reloads the listed clients (`client.navigate(client.url)`), started but **not awaited**.

  A failing step must not stop the later ones. Never await `navigate()` there: when `unregister()` fails, the reloads wait for the activation to finish while the activation waits for the reloads, and the open tabs hang (measured in Chromium, 2026-12-16). The `sw.js` on the branch `gh-pages` is a working example. Deploy it **before** moving the site.

## Adding a tool

1. `src/pages/<slug>.astro`: the tool's `<main>` inside `<Shell title="<Name>">`, using the components where they fit, and `<script>import '../scripts/<slug>.js';</script>`.
2. `src/scripts/<slug>.js` (importing `./sw-register.js`), and, if the tool computes something, a DOM-free module in `src/lib/`.
3. `src/styles/tools/<slug>.css`, only if the tool has rules of its own (starting with the `@layer reset, base, components, tools;` line, rules in `@layer tools`), imported by the page.
4. One entry in `src/tools.js` (`slug`, `name`, `description`). The top page and the generic privacy and offline tests follow from it; the Service Worker's lists follow from the built page.
5. Tests: `tests/<slug>.spec.mjs` (ending with `works offline after visiting the top page`), unit tests in `tests/unit/` for the computation module, and the fixed tool lists in `tests/build/output.test.mjs` (`every tool is registered`) and `tests/diff.spec.mjs` (`the top page links to every tool in order`). If you write an oracle for the computation module, add the module to `--source` in `test:oracles`. Describe the tool in this file.

## Development

```bash
npm run dev       # astro dev: quick UI work only (no CSP, no Service Worker; CSS is injected by script)
npm run build     # astro build → dist/ (with dist/_headers and dist/sw.js)
npm run preview   # build, then wrangler dev with wrangler.jsonc (the production setup, local)
```

- With `npm run preview` the Service Worker runs. After a rebuild, reload twice, or enable "Update on reload" or "Bypass for network" in DevTools (Application > Service workers).
- Telemetry: the npm scripts that run `astro` (`dev`, `build`, `preview`, `test:build`) and Playwright's web server set `ASTRO_TELEMETRY_DISABLED=1`; when running `astro` directly, set it by hand. Wrangler's metrics are off through `"send_metrics": false` in `wrangler.jsonc` and `tests/wrangler.test.jsonc`, so a direct `npx wrangler …` call (`dev`, `deploy`, `preview`) with either config sends no usage metrics; `"dependencies_instrumentation": { "enabled": false }` in `wrangler.jsonc` also keeps `deploy` and `versions upload` from sending the npm dependency list (decision by hiz8, 2026-12-16); `preview` and Playwright's web server also set `WRANGLER_SEND_METRICS=false` (an explicit `WRANGLER_SEND_METRICS` takes precedence over the config).
- Node `>=22.23.4` (`engines` in `package.json`, required by Astro 7.5.1); CI and Workers Builds use Node 24 (`.node-version`).
- Dependencies are pinned to exact versions (`-E`). `@tanstack/oracles` and its lint plugin are 0.0.x previews: upgrade them deliberately, together, and rerun `npm run test:oracles`. `npm ci` / `npm install` from the lockfile work with npm 10.9, but adding or upgrading Vitest with npm 10.9 crashes (`Cannot read properties of null (reading 'edgesOut')`); use `npx npm@11 install -D -E <pkg>` for that.
- npm 11 and install scripts (decision by hiz8, 2026-12-15): npm 11 blocks dependency install scripts (it warns about `esbuild` and `workerd`). No `allowScripts` is configured, on purpose: the build, `wrangler dev` and the tests work without them.
- `.gitignore` covers `dist/`, `.wrangler/` and `.astro/`; never commit them.

## Tests

`package.json` is only for development, building and testing (Astro and wrangler; Vitest for Node tests and the oracles, with fast-check, `@tanstack/oracles` and ESLint; Playwright + jsQR for browser tests). lean-qr is the only runtime dependency, bundled into the QR page.

```bash
npm ci
npx playwright install chromium
npm test                # test:unit, then test:build, then test:e2e (extra args go to Playwright: npm test -- --grep foo)
npm run test:unit       # Vitest, Node only
npm run test:build      # astro build, then Vitest over dist/
npm run test:e2e        # Playwright, Chromium (builds and serves dist with wrangler dev)
npm run test:oracles    # oracles + gap check over the DOM-free computation modules (about 2 minutes)
npm run lint:oracles    # lint for the oracle files (and the probe form in src/)
```

Three Vitest configs and Playwright, split by what a test needs (plus the oracles, below):

- **Vitest unit** (`tests/unit/*.test.mjs`, `vitest.unit.config.mjs`): anything that runs in Node without a DOM, i.e. the DOM-free computation modules and the integration's pure functions. Put new tests here whenever possible. Run it only through `npm run test:unit`: a bare `npx vitest` (or an editor extension) loads `vitest.config.ts`, which runs only the oracle files.
- **Vitest build** (`tests/build/*.test.mjs`, `vitest.build.config.mjs`): reads the build output in `dist/` (helpers in `tests/build/helpers.mjs`). `npm run test:build` builds first.
- **Playwright** (`tests/*.spec.mjs`, `playwright.config.mjs`): only what needs a real browser. Its web server runs `npx astro build && npx wrangler dev -c tests/wrangler.test.jsonc --port 4173 --ip 127.0.0.1`, so the tests run against the build output with the production `_headers`, `html_handling` and 404 handling. Playwright always builds and starts its own server (`reuseExistingServer: false`), so a run never tests an older build: if port 4173 is already in use the run fails, and you stop the leftover server by its PID. jsdom/happy-dom cannot stand in for the browser, because these tests depend on the CSP and Trusted Types being enforced, the Service Worker and Cache API (offline use), `:user-invalid` and native form validation, the browser's CSS color parsing (`color-mix()` / `getComputedStyle`), canvas pixels and screenshots at a given DPR, the clipboard, forced colors, IME composition events, layout (`field-sizing`), Invoker Commands and screen reader announcements in live regions. Vitest Browser Mode would still drive the same Chromium through Playwright, without the context-level control (offline, routes, cookies, request log) these tests use.
  - `tests/wrangler.test.jsonc` serves the same `dist` as production but routes `/sw.js` (only) through the test Worker `tests/sw-cache-override.mjs`. If the cookie `kozo-test-sw-cache` holds a valid cache name, that Worker rewrites `CACHE_NAME` in the `sw.js` it serves (fetched without conditional headers, served without the ETag, other headers kept), so the tests can simulate a deploy; otherwise it passes the file through.
  - With `KOZO_BASE_URL` set, Playwright starts no server and runs against that site (see Hosting and deployment).
- Moving a large amount of data out of a page with `page.evaluate` is slow when it is an array of numbers (it is sent as JSON): send pixels as a base64 string (see `tests/helpers/qr.mjs`).
- Helpers: `tests/helpers/tools.mjs` (`TOOLS` and `PAGE_PATHS` from `src/tools.js`), `tests/helpers/page.mjs` (`openApp` records requests and CSP violations, `getViolations`), `tests/helpers/service-worker.mjs` (`openControlled`: opens the top page, waits for the Service Worker and reloads under its control), `tests/helpers/qr.mjs` (QR decoding with jsQR).

- `tests/unit/offline-build.test.mjs`: Unit tests of `integrations/offline.mjs` (Vitest): the `_headers` blocks and their order (no `/_astro/` block and no `Cache-Control`), the precache and page lists, the cache name (stable, order-independent, changed by one byte, a rename or the headers alone) and filling the Service Worker template.
- `tests/build/output.test.mjs`: The build output: no inline scripts, styles, `style` or `on*` attributes; every file a page loads is a hashed file under `/_astro/` (any attribute form; every page loads a stylesheet and every page but the 404 a module script); outside `_astro/`, `dist` holds exactly the pages, `sw.js`, `_headers` and the licenses; no absolute or protocol-relative URL in `_astro/` or `sw.js`; no CSP `<meta>`; registered tools and pages match; the top page lists every tool in order with its description; the exact list of registered tools; the lean-qr license; `site.css` keeps only the design system.
- `tests/build/offline.test.mjs`: `dist/sw.js` lists exactly the precachable files and pages, `CACHE_NAME` is the hash of the precached files and `_headers`, and `dist/_headers` matches the expected policy. Independently of the generator, read from `dist/sw.js`: every `/_astro/` file and every URL a page references is precached, every page is in both lists, and `sw.js`, `_headers`, the 404 page and the licenses are in neither; the `/*`, `/sw.js` and `/svg` blocks of `_headers` are checked against literal lines, and `_headers` has no `Cache-Control` and no `immutable`.
- `tests/privacy.spec.mjs`: For every page (from `src/tools.js`): no cross-origin requests, no CSP violations, and the exact CSP, `Referrer-Policy` and `X-Content-Type-Options` headers. Also the CSP of cached responses, the CSP of `sw.js`, that `sw.js` and the hashed files a page loads are served with `Cache-Control: public, max-age=0, must-revalidate` (never `immutable`), that a missing file under `/_astro/` gets the 404 page with the page headers and the same `Cache-Control`, the `.html`/index/trailing-slash redirects, the 404 page with the page CSP, that legacy tools are gone, the top page (tool list, descriptions on hover/focus, privacy line, light under a dark preference), that only the top page's footer has the privacy line and that a native form submission would carry no input. Runs against a deployment with `KOZO_BASE_URL`.
- `tests/offline.spec.mjs`: Service Worker registration (from every page, same scope and script), offline use of the top page and every tool (from `src/tools.js`, with no failed request), offline navigation with a query and to `.html`/index/trailing-slash URLs, network-only pages and hashed files the version does not know, not hijacking unknown paths, cache-first serving, takeover by a new version and cache cleanup. Local server only (it reads `dist/sw.js`).
- Each tool's own spec except QR's ends with `works offline after visiting the top page` (the tool works offline after only the top page was opened, including the `.html` and query redirects); QR's offline use is in `tests/offline.spec.mjs`.
- `tests/qr.spec.mjs`: QR round-trips decoded with jsQR (ASCII, Japanese, emoji and rare kanji), drawing while typing, announcements only on commit, empty input, overflow and the light theme. Also checks that:
  - input never reaches any request or storage;
  - dense codes decode from a screenshot of what is actually displayed, at DPR 1 and 2.
- `tests/unit/json-format.test.mjs`: Unit tests of the JSON parser/serializer (Vitest).
- `tests/json.spec.mjs`: JSON UI: formatting while typing, options (Segmented indent, sort; re-render without moving focus), Segmented buttons keeping their widths whichever is selected, number preservation, duplicate-key warning, syntax error position and 「エラーの位置へ」 (selection, scrolling), clearing errors on edit, empty input, deep nesting, deferred formatting of large inputs, announcements only on commit, side-by-side layout and phone height growth, copy (native and fallback), `autocomplete="off"` on every control, and that input never reaches any request, URL or storage.
- `tests/unit/contrast-ratio.test.mjs`: Unit tests of the contrast math (Vitest): luminance, known pairs, truncation, thresholds, parsing, clamping, compositing.
- `tests/contrast.spec.mjs`: Contrast UI: default result and verdicts, the WCAG disclosure, CSS color syntaxes, translucent and out-of-gamut colors, opaque-background and invalid-color errors (`:user-invalid`, `aria-invalid`/`aria-describedby`), rejected page-dependent values, empty fields, layout (swap button between the fields, beside them on a phone; preview and ratio side by side), picker sync, swap, announcements only on commit, `autocomplete="off"`, and that input never reaches any request, URL or storage.
- `tests/unit/password-gen.test.mjs`: Unit tests of the password generator (Vitest): rejection sampling, uniformity, "each kind", character sets, symbol parsing, exact counts and entropy.
- `tests/password.spec.mjs`: Password UI: generation on load/作り直す/option change, the strength word, announcements, each kind and ambiguous exclusion, chips, the 詳細設定 disclosure, symbol list, length/symbol/kind errors, copy (native and fallback), `crypto.getRandomValues` only, `autocomplete="off"`, and that passwords never reach any request, URL or storage.
- `tests/unit/text-diff.test.mjs`: Unit tests of the diff (Vitest): minimality against an LCS on random inputs, the budget fallback, line splitting, final newline, ignoring whitespace, speed on large inputs, word-level changes (English and Japanese).
- `tests/diff.spec.mjs`: Diff UI: the top page's tool list, comparing while typing, side-by-side and one-column output (always one column on a narrow screen), changed words, options without moving focus, ignoring whitespace, folding, identical texts and final newline, empty input, large inputs, announcements only on commit, `autocomplete="off"`, and that input never reaches any request, URL or storage.
- `tests/unit/url-codec.test.mjs`: Unit tests of the percent-encoding (Vitest): the characters each format keeps, UTF-8 bytes in uppercase hex, `+` in form data (and against `URLSearchParams`), existing escapes in whole URLs, decoding, round trips, error ranges for stray `%` and ill-formed UTF-8 (overlong, surrogates, past U+10FFFF, truncated), lone surrogates, large inputs.
- `tests/url.spec.mjs`: URL UI: both directions while typing, each format, a format change re-converting from the field typed last without moving focus, error position and 「エラーの位置へ」, lone surrogates, empty input, deferred conversion of large inputs, announcements only on commit, copying either field, `autocomplete="off"`, and that input never reaches any request, URL or storage.
- `tests/unit/svg-data-url.test.mjs`: Unit tests of the SVG conversion (Vitest): which characters are encoded, Base64 padding, trimming, lone surrogates, reading back with `fetch`, the CSS form, large inputs and the 0x8000-byte boundary.
- `tests/svg.spec.mjs`: SVG UI: URL-encoded and Base64/CSS output, the preview (size, `#`/`%`/newlines/Japanese, no scripts or loads) and its alignment with the SVG field, options without moving focus, the not-an-image warning, empty and whitespace-only input, reading a file, deferred conversion of large inputs, announcements only on commit, copy, `autocomplete="off"`, and that input never reaches any request, URL or storage.
- `tests/unit/ratio-calc.test.mjs`: Unit tests of the ratio math (Vitest): known values against high-precision decimals, a case where floating point rounds wrong, parsing (full-width digits, rejected forms, `MAX_DIGITS`) and the decimals range.
- `tests/ratio.spec.mjs`: Ratio UI: default result, live updates, full-width input, decimals (number field 0–10, re-render without moving focus), exact long inputs, invalid/too-long/decimals errors (`:user-invalid`, `aria-invalid`/`aria-describedby`), empty input, announcements only on commit, the figure (hover, keyboard focus, labels, proportions, hidden on invalid input), copying a result (click and keyboard, one confirmation at a time, reset on a new value, failure), Enter submitting nothing, `autocomplete="off"`, and that input never reaches any request, URL or storage.
- `tests/unit/unix-time.test.mjs`: Unit tests of the timestamp conversion (Vitest): seconds and milliseconds, unit detection by digits, exact fractions and negatives, full-width input, rejected forms, the 0001–9999 range per zone, date formats and offsets, nonexistent dates, round trips, and DST in a local zone (`process.env.TZ = 'America/New_York'`) against `Date`.
- `tests/timestamp.spec.mjs`: Timestamp UI (Playwright `timezoneId` and a fixed clock): the current time on load, side-by-side layout, both directions while typing, the detected unit (秒/ミリ秒, too many digits), the zone switch (reformat vs. re-read the typed field, focus kept, button widths kept), errors (`:user-invalid`, `aria-invalid`/`aria-describedby`, the other field emptied), empty fields, 現在時刻, announcements only on commit, a DST zone, `autocomplete="off"`, and that input never reaches any request, URL or storage.
- `tests/json-format.oracle.test.ts`: Oracles for `src/lib/json-format.js` (run with Vitest through the gap check, never by `test:unit` or Playwright): it accepts exactly what `JSON.parse` accepts (after one leading BOM, nesting up to 1000) and throws `JSONSyntaxError` otherwise; the error index never points past the first character at which the text stops being readable as JSON, points at the innermost unclosed `{`/`[`/`"` when the input ends and at the comma before a closing bracket (decisions by hiz8, 2026-12-08); the message names the character at the index in the decided form; the output equals the document re-laid-out like `JSON.stringify` with literals, duplicate keys and order kept (keys sorted by UTF-16 code unit, stably, with `sortKeys`); `duplicateKeys`; and `lineColumn`.
- `tests/password-gen.oracle.test.ts`: Oracles for `src/lib/password-gen.js`, called as the UI calls it (`buildCharsets` → `generatePassword`, `Math.floor(entropyBits)` → `strengthLabel`) with an injected `fill`: `randomIndex` rejection sampling; passwords of the given length from the selected characters only (each kind with `requireEach`); every password equally likely (all `k^L` value sequences give different passwords, for small alphabets); `requireEach` redraws the whole password; the floored strength and its label against an exact count; `parseSymbols`; `buildCharsets` (empty kinds dropped); and the `RangeError`s for impossible settings.
- `tests/text-diff.oracle.test.ts`: Oracles for `src/lib/text-diff.js`, called as the UI calls it (`diffLines` with `ignoreWhitespace`, `diffInline` per changed pair): `splitLines`; a line diff that lists every line once, in order, joins only lines with equal keys and is minimal (against an LCS by dynamic programming), with deletes before inserts and the `finalNewlineDiffers` rule; `diffSequences` with a budget (a valid script, `exact` exactly when `cost` stayed within the budget, minimal and identical to an unbudgeted run when exact, work never far past the budget); and word diffs (split at word boundaries, minimal, at least 30% shared, `null` over `INLINE_MAX_LENGTH`, whitespace-only changes unmarked when ignoring whitespace). Pairs that reach `INLINE_BUDGET` are not generated: one such call raises the gap check's per-test work budget so much that every looping mutant takes many minutes.
- `tests/contrast-ratio.oracle.test.ts`: Oracles for `src/lib/contrast-ratio.js`, called in the UI's order (`parseSRGB` → `toRGB8` → `contrastRatio` → `formatRatio`/`evaluate`/`summarize`, `toHex`): painted colors (clamp, 8-bit channels, 8-bit alpha compositing) and the translucent/out-of-gamut notes; the WCAG 2.x ratio, independent of argument order; the ratio shown truncated to two decimals and every verdict agreeing with the shown value; parsing the browser's `color(srgb …)`/`rgb()`/`rgba()` serializations; and summaries that are equal exactly when the verdicts are.
- `tests/ratio-calc.oracle.test.ts`: Oracles for `src/lib/ratio-calc.js`, called as the UI calls it (`parseLength` → `calculate`): every result is the true value rounded to the chosen decimals, checked exactly against φ and √2 as roots of x² = x + 1 and x² = 2 (never a floating-point model), written with exactly d decimals and no extra leading zero; `parseLength` reads full-width digits and point, trims, and accepts 1–30 digits with at most one point (`empty`/`too-long`/`invalid` otherwise), compared by value; and `calculate` throws `RangeError` exactly for decimals outside the integers 0–10 (decisions by hiz8, 2026-12-09).
- `tests/url-codec.oracle.test.ts`: Oracles for `src/lib/url-codec.js` (`encode`/`decode`), on texts built from pieces (ASCII, non-ASCII, lone surrogates, `%XX`, a character's UTF-8 escapes or a cut of them, boundary lead and continuation bytes, `%` without hex, hex without `%`) with mixed-case hex: the characters each format keeps and uppercase `%XX` of UTF-8 bytes (component, uri with existing escapes, form with `+`); decoding succeeds exactly for well-formed UTF-8 (the shortest encoding of a scalar value, Unicode D92) and returns the text with escapes replaced (`+` first in form); the error range and message of the first invalid spot (maximal subpart); round trips for component and form; and `RangeError` for any other format.
- `tests/svg-data-url.oracle.test.ts`: Oracles for `src/lib/svg-data-url.js`, called as the UI calls it (`svgToDataURL(text, encoding)`, `cssURL`): the Data URL read back by Node's `fetch` (the Fetch Standard's data: URL processor) is `image/svg+xml` with the UTF-8 of the trimmed input; the exact URL-encoded form (safe characters as is, everything else `%XX` uppercase); the exact Base64 form (RFC 4648, padded, with a work bound and a history at the 0x8000-byte boundary); and the CSS `url("…")` form.

### Oracles: scope (decision by hiz8 (GitHub hiz8), 2026-12-08)

- Oracles cover only the **DOM-free computation modules** of each tool (`src/lib/json-format.js`, `src/lib/contrast-ratio.js`, `src/lib/password-gen.js`, `src/lib/text-diff.js`, `src/lib/url-codec.js`, `src/lib/svg-data-url.js`, `src/lib/ratio-calc.js`, and the same kind of module for each new tool). The UI, privacy, offline use and anything that needs a browser stay in Playwright. `src/lib/unix-time.js` has no oracle yet.
- Keep each tool's computation in such a module, with pure exported functions and injectable randomness, so it can be owned by an oracle.
- Oracle files are `tests/*.oracle.test.ts` (TypeScript only for the tests: the site stays plain JavaScript and there is no `tsc` run). `vitest.config.ts` includes only them; `vitest.unit.config.mjs` includes only `tests/unit/*.test.mjs`, `vitest.build.config.mjs` only `tests/build/*.test.mjs`, and Playwright only matches `*.spec.mjs`.
- When adding an oracle for a new module, add the module to `--source` in the `test:oracles` script. The `--source` paths and the `owns` entries are `src/lib/…`. On `gap` lines the gap check prints mutant ids without the leading `src/` (`lib/json-format.js:M70`), while its `function …` lines and report keys show `src/lib/json-format.js`.
- Keep each oracle test light: the gap check lets a mutant run 100 times the calls of the heaviest unmutated test in its file before cutting it, so one heavy history makes every looping mutant slow.

<!-- BEGIN @tanstack/oracles (template 4) -->

## Oracle tests

This repository tests its design with `@tanstack/oracles`. An oracle
captures the code's design as laws and enforces them against an independent
model. Work oracle first, production second.

**Who owns what.** The laws belong to the people who maintain this
repository: what the code promises, the authority for each promise, and its
limits. Propose a law, but do not adopt or change one without their
approval. The production code that the oracles own is yours. Whenever you
change it, do a good job, not a minimal or lazy one: the fast, small,
elegant version, as an optimizing compiler for the oracle would write it.
Anything that keeps every oracle passing is allowed, so a big refactor is
fine when it makes the code better; the oracle is the review. Keep it in
proportion to the task: improve the code the work touches, and when you see
a larger win elsewhere, offer it instead of turning the task into a long
optimization project.

**How the work goes.**

- **Probe first.** Before you propose anything, call the real code with
  small scripts and show what they print. Every law and every finding comes
  with a probe that can be rerun.
- **Propose the laws, then build only the approved ones.** Each law is a
  "For every …" sentence with where its promise is written: the docs, a
  test, or a maintainer's decision. A question nobody has decided is fine:
  state it as a limit.
- **Red first, like TDD, but the oracle goes red.** A bug becomes a law and
  a history that fail on the unchanged code. Then fix production at once,
  and show the run going green.
- **Never weaken or quarantine an oracle:** no skip, no `test.fails`, no
  loosened expectation, no switch that turns a check off.
- **Build the strongest model the laws need.** Compare every observable
  result they speak about. The model states the rule a user relies on,
  never the code's algorithm, even when the docs describe that algorithm.
  Give each law a calibration: a wrong answer the check must reject.
- **Run the oracles only through the gap check, never Vitest alone.** It
  prints each test file's result first, then each gap as it is judged, and
  ends with one `oracle-gaps: done` line. A run
  can take minutes: start it in the background with output to a log at a
  path of its own (never a fixed path under `/tmp`), and read the new lines
  every few seconds, acting on a failure first. Stop a
  run only by the process ID you recorded, never by name.
- **Green is not done.** A gap is a change to the owned code that no law
  notices. There are no equivalent mutants: never call one equivalent.
  Widen the histories or the check until the oracle sees it, and keep going
  until a bug or a design question turns up.
- **Report classes of bugs:** the rule broken, and the measured share of
  generated inputs that break it. Never call one minor.

**Skills.**

- To explore an area of the code (or the whole repository), find where an
  oracle would help, or propose a new one, read
  `node_modules/@tanstack/oracles/skills/oracles-explore/SKILL.md` in full
  and follow it.
- Before you create or change an oracle, or change production code that an
  oracle owns, read `node_modules/@tanstack/oracles/skills/oracles-design/SKILL.md`
  in full and follow it.
- Before you review oracle work, read
  `node_modules/@tanstack/oracles/skills/oracles-review/SKILL.md` in full.
- Before you act on review findings, read
  `node_modules/@tanstack/oracles/skills/oracles-evaluate-review/SKILL.md` in
  full.
- Lint each oracle file and each changed production file after you edit it
  (`npm run lint:oracles`). Fix every report. Do not disable a rule.
- Oracle files: `tests/*.oracle.test.ts`. Gap check: `npm run test:oracles`
  (`oracle-gaps --package . --source <modules> --seed 1`).

<!-- END @tanstack/oracles -->

## Modern Web Guidance

Follow Chrome's Modern Web Guidance (https://developer.chrome.com/docs/modern-web-guidance) when writing HTML/CSS/JS. Read the relevant guide with the CLI, for example:

```bash
npx modern-web-guidance@latest search "form validation"
npx modern-web-guidance@latest retrieve "forms,required-field-feedback"
npx modern-web-guidance@latest legacy-scan .
```

Do not enable volatile or origin-trial guidance unless the user explicitly asks for that feature.

# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Kozo Tools is a Japanese-language, **local-first** utility site hosted on GitHub Pages (`https://kozotools.github.io/kozo-tools/`). Every tool runs entirely in the browser: user input is never sent to any server or stored anywhere. The site has no build step and no backend.

Currently it provides five tools, one page each: the QR code generator (QR KOZO, `index.html`), the JSON formatter/key sorter (JSON KOZO, `json.html`), the two-color contrast checker (CONTRAST KOZO, `contrast.html`), the password generator (PASSWORD KOZO, `password.html`) and the text diff checker (DIFF KOZO, `diff.html`).

Design: follow the original site's look; keep pages simple and minimal, with as little explanatory text as possible.

This project's Baseline target is Baseline Widely available.

Features newer than that target (e.g. Trusted Types) may only be used as progressive enhancement: the site must keep working where they are unsupported.

## Privacy rules (do not break)

- **No cross-origin requests at all**: no CDN, web fonts, analytics or APIs. Vendor any library into `js/vendor/` (unmodified, with its LICENSE).
- **Never store or transmit input**: no localStorage/sessionStorage/IndexedDB/cookies, no input in URLs (query or fragment) or history; form fields use `autocomplete="off"`.
- The CSP is a `<meta http-equiv>` tag that must stay the **first child of `<head>`** (GitHub Pages cannot set headers):
  - `default-src 'none'` with only `'self'` for scripts, styles, images and workers.
  - `connect-src 'none'`: the page never fetches.
  - `form-action 'none'`: a form submission can never send input to a server, even if JS fails.
  - `require-trusted-types-for 'script'; trusted-types kozo-sw`: no HTML string sinks (`innerHTML`, `document.write`, ...); build DOM with `createElement`/`textContent`. `kozo-sw` is the only policy, used to register the Service Worker.
  - No inline `<script>`, `<style>`, `style=` or `on*=` attributes.
- Meta-delivered CSP cannot enforce `frame-ancestors` or reporting; this is accepted.

## Architecture

- One HTML file per tool at the repository root (`index.html`, `json.html`, `contrast.html`, `password.html`, `diff.html`), each with the same CSP and a `.site-nav` linking all tools (`aria-current="page"` on its own link). Keeping pages at the root keeps every relative path (`css/`, `js/`, `./sw.js`) identical across pages.
- `index.html`: QR KOZO. Loads `css/site.css` and the `js/main.js` module.
- `json.html`: JSON KOZO. Loads `css/site.css` and the `js/json.js` module.
- `contrast.html`: CONTRAST KOZO. Loads `css/site.css` and the `js/contrast.js` module.
- `password.html`: PASSWORD KOZO. Loads `css/site.css` and the `js/password.js` module.
- `diff.html`: DIFF KOZO. Loads `css/site.css` and the `js/diff.js` module.
- `js/main.js`: ES module. Wires the form and draws the QR code on `#qr-canvas` with lean-qr.
  - Always black on white, with a 4-module quiet zone.
  - Each module is a whole number of device pixels and the CSS size follows from that (at least 250px), so dense codes stay scannable on screen.
  - Enter is left to native implicit form submission, which is IME-safe. Do not add Enter `keydown` handlers.
  - Empty input is handled by `required` + `pattern`. `aria-invalid`/`aria-describedby` are synced with `:user-invalid` (`js/field-feedback.js`).
- `js/field-feedback.js`: Shared by every tool except DIFF KOZO. Syncs `aria-invalid`/`aria-describedby` with `:user-invalid`, plus an optional custom error (JSON syntax errors). A field whose value was set by script (never `:user-invalid`) shows its error while it has `data-show-error` and is invalid; CSS matches the same condition.
- `js/json-format.js`: DOM-free JSON parser and serializer (unit-tested in Node by `tests/unit/json-format.test.mjs`). Not `JSON.parse`, because that would change the data:
  - number literals are kept exactly as written (`12345678901234567890`, `1.50`, `1E5`);
  - duplicate keys are all kept, and reported;
  - objects are arrays of entries, so `__proto__` is plain data.
  - Key sorting is recursive, stable, and by UTF-16 code unit (locale-independent). Arrays keep their order.
  - Syntax errors are `JSONSyntaxError` with an index; the UI shows line/column (in code points), selects the spot and scrolls to it.
  - Strings are read with a loop plus a single-character-class regex (`PLAIN_CHARS`), never one big alternation regex: that overflows V8's regex stack on strings of ~10M characters.
  - Nesting is capped at `MAX_DEPTH` (1000) and reported as a `JSONSyntaxError`, so no browser hits its own stack limit (whose error type differs: `RangeError` in Chromium, `InternalError` in Firefox).
  - Write invisible characters as escapes (`'\uFEFF'`, `'\u00A0'`), never literally.
- `js/json.js`: JSON KOZO UI. The submit button or Ctrl/⌘+Enter formats (plain Enter stays a newline; ignored while an IME is composing). Changing an option re-renders the shown result from its kept parse tree (it never re-parses the input or moves focus). Any error is shown as an input error (`aria-invalid` + `aria-describedby` to the status) and cleared when the input changes. The copy button comes from `js/copy-button.js`.
- `js/contrast-ratio.js`: DOM-free WCAG 2.x math (unit-tested in Node by `tests/unit/contrast-ratio.test.mjs`).
  - Reads the browser's sRGB serialization (`color(srgb r g b / a)`, or legacy `rgb()`/`rgba()`; a missing `none` component counts as 0), clamps out-of-gamut values and rounds to 8 bits before computing.
  - Relative luminance uses the 0.04045 threshold. A translucent foreground is composited over the background with 8-bit channels and an 8-bit alpha (as painted), so engines that serialize 50% as `0.5` or `0.501961` agree.
  - The ratio is shown **truncated** to two decimals (4.499 → `4.49:1`), never rounded up into a pass. A tiny epsilon keeps exact thresholds from failing on floating-point error.
  - Criteria: text AA 4.5 / AAA 7 (SC 1.4.3 / 1.4.6), large text AA 3 / AAA 4.5, UI components and graphics AA 3 (SC 1.4.11, no AAA).
- `js/contrast.js`: CONTRAST KOZO UI.
  - Any CSS color the browser understands is accepted: it is set on hidden probe elements through the CSSOM (not blocked by CSP), then converted with `color-mix(in srgb, X, X)` and read back from `getComputedStyle`. Never parse colors with a canvas readback: Safari/Firefox/Brave fingerprinting protection adds noise to it.
  - The probes set `forced-color-adjust: none`; otherwise forced colors mode turns every color into `CanvasText`.
  - Only colors fixed by the input itself are accepted. Rejected: CSS-wide keywords, and (after decoding CSS escapes, so `v\61 r(` is caught) `var()`, `env()`, `attr()`, `if()`, `light-dark()`, `currentcolor`, system colors and `-webkit-`/`-moz-`/`-internal-` keywords. As a backstop the color is resolved in two probes with different inherited `color` and `color-scheme`, and rejected if the results differ. The color-mix argument is the probe's re-serialized specified value, never the raw input.
  - The background must be opaque (custom validity). A fully empty field uses `required`; whitespace-only and other errors use `setCustomValidity`. Errors follow `:user-invalid` via `js/field-feedback.js`; after a swap, fields get `data-show-error` so a moved-in error is shown.
  - Results update on every `input` (text or `<input type="color">`, kept in sync), but are announced through one visually hidden `role="status"` only on `change` (commit) and swap, 500 ms later so they don't talk over focus changes. Any `input` cancels a pending announcement. On an error, the committed field's error is announced first.
  - There is no submit path: two text fields and no submit button block implicit submission, and Enter commits through `change`.
  - The preview is painted with the computed 8-bit colors via custom properties (`style.setProperty`), with `forced-color-adjust: none`. Pass/fail is shown with text and a decorative icon, not color alone.
- `js/copy-button.js`: Shared copy button (JSON and password tools). `<button command="--copy" commandfor="<id>">` followed by a `.copy-tip` `role="status"`; copies the target's `value` with the Async Clipboard API. Uses Invoker Commands with a click fallback (only one of them is registered). Whenever a tool replaces the target's value it calls `resetCopy(target)`, so a new value never looks copied while the clipboard still holds the old one.
- `js/password-gen.js`: DOM-free password generator (unit-tested in Node by `tests/unit/password-gen.test.mjs`).
  - Randomness comes only from `crypto.getRandomValues`, never `Math.random`.
  - Characters are picked by rejection sampling (`randomIndex`): 32-bit values at or above the largest multiple of n are redrawn, so there is no modulo bias.
  - "Each selected kind at least once" redraws the **whole** password until it holds every kind, so every valid password is equally likely (placing one of each kind and shuffling would not be).
  - Kinds: A–Z, a–z, 0–9 and the 32 ASCII symbols. The symbol list is editable (ASCII symbols only). "Exclude ambiguous" removes `0Oo1lI` from letters and digits only.
  - Strength is the exact entropy `log2(number of possible passwords)` (inclusion-exclusion with BigInt for "each kind"), floored. Labels: <50 弱い, 50 普通, 80 強い, 128 とても強い.
- `js/password.js`: PASSWORD KOZO UI.
  - Generates one password on load (not announced), on submit and on each option `change`.
  - Invalid settings (length outside 4–128, bad symbol list, no kind selected) clear the password. Field errors follow `:user-invalid` via `js/field-feedback.js`. The "no kind" error is shown at once, and the fieldset's `aria-describedby` points to it only while it is shown (a hidden element referenced by `aria-describedby` is still read).
  - Each generation is announced (length and strength, never the password) through a visually hidden `role="status"`, and so is the first error after an option change (focus stays on the control, whose `aria-invalid` change is rarely read). A repeated message gets a trailing NBSP so VoiceOver reads it again.
  - Invalid symbol-list characters that are invisible or hard to tell apart (`\p{C}`, `\p{Z}`, `\p{M}`) are shown as `U+XXXX`.
  - The meter's `max`/`low`/`high`/`optimum` come from `STRENGTHS`, never from HTML.
  - Without `field-sizing: content`, the result textarea is sized to its content by script (and on width changes); it stays `resize: vertical`.
- `js/text-diff.js`: DOM-free text diff (unit-tested in Node by `tests/unit/text-diff.test.mjs`).
  - Lines split on `\n` only (textarea values are already normalized). A final newline does not add a line; a difference only there is reported separately (`finalNewlineDiffers`).
  - Line diff: Myers O(ND), linear-space middle snake, iterative (no recursion). Lines are interned to integers first.
  - Work is capped (`LINE_BUDGET`); past it, the remaining ranges become "delete all, insert all" (valid but not minimal, `exact: false`), so huge, very different inputs never hang the page.
  - Within each change, the k-th deleted and k-th inserted lines are paired and diffed by word (`Intl.Segmenter`, which also splits Japanese; regex fallback). Pairs sharing under 30% are shown as whole-line changes, and so are pairs longer than `INLINE_MAX_LENGTH` (checked before splitting into words).
  - "Ignore whitespace" removes all whitespace from the comparison keys (like `diff -w`). In word diffs it skips whitespace tokens, computes the 30% share without them, and does not mark a change run whose words only gained or lost spaces (`foo bar` → `foobar`).
  - Never pass an array of unknown size as spread arguments (`push(...list)`): past ~120k elements it throws `RangeError`. Use a loop.
  - `diffSequences` also returns `cost` (diagonals examined). Tests check work with it, not with wall-clock time.
- `js/diff.js`: DIFF KOZO UI. The submit button or Ctrl/⌘+Enter compares (IME-safe, as in JSON KOZO). Changing an option re-renders from the compared snapshot, not the edited inputs, and never moves focus. The result is a `<table>` (side by side or one column) built with `createElement`; changed rows carry a visible `+`/`-` with visually hidden "追加"/"削除", and changed words use `<ins>`/`<del>` with underline/line-through, so nothing relies on color alone. Unchanged lines more than 3 lines from a change are folded by default.
  - Word diffs are computed only for rendered rows, cached per comparison (switching the view or folding never recomputes them), skipped when the line diff is not `exact`, and capped at `INLINE_TOTAL` characters per comparison.
  - At most `MAX_ROWS` (5000) rows are rendered; the rest is summarized in a last row and in the status.
  - The line-number column width comes from `data-digits` mapped in CSS (no `style` attribute). Column headers stay in a visible `<thead>`; only the text inside each `<th>` is `.visually-hidden`, so table semantics survive in every screen reader.
  - Unexpected errors are logged with `console.error` and shown as a generic failure.
- `js/sw-register.js`: Registers `sw.js` through the `kozo-sw` Trusted Types policy (with a tinyfill for unsupported browsers). Only runs in secure contexts.
- `sw.js`: Service Worker for offline use.
  - Installs the runtime files as one versioned cache (`CACHE_NAME = kozo-tools-app-<content hash>`), then serves them **cache-first**, so a page never mixes files from two versions.
  - A new version installs in the background, calls `skipWaiting()` and takes over at once.
  - Answers navigations from the cache only for the tool pages listed in `PAGES` (`./`, `./index.html`, `./index`, `./json.html`, `./json`, `./contrast.html`, `./contrast`, `./password.html`, `./password`, `./diff.html`, `./diff`); other paths in scope go to the network. Every page is precached, so all tools work offline after visiting any one of them.
  - Answers subresource requests from the cache only when the requesting client is one of its `PAGES`. A page it does not know (e.g. a tool added by a later deploy, before the new SW takes over) gets every file from the network, so it never mixes new HTML with old CSS/JS.
  - On activate it deletes only its own old caches (`/^kozo-tools-app-[0-9a-f]{12}$/`); the origin is shared with other `kozotools.github.io` sites.
- `scripts/sw-version.mjs`: Dev script that computes `CACHE_NAME` from the runtime files' contents (`npm run update-sw` writes it into `sw.js`).
- `js/vendor/lean-qr.js`: lean-qr 2.7.4 (`index.mjs` from npm, unmodified; `.js` extension so GitHub Pages serves a JavaScript MIME type). License in `js/vendor/lean-qr.LICENSE`.
- `css/site.css`: Own stylesheet (named `main.css` until the JSON tool was added; renamed so the previous Service Worker, which serves `main.css` from its cache to any page, could not pair the new `json.html` with the old stylesheet) using `@layer`, custom properties, `color-scheme`/`light-dark()` (with a `prefers-color-scheme` fallback) and the system font stack.
- `.nojekyll`: Makes GitHub Pages serve the repository files as-is.

### Updating the Service Worker (required on every change to the site)

- After changing **any** runtime file (`index.html`, anything under `css/` or `js/`), run `npm run update-sw`. It rewrites `CACHE_NAME` in `sw.js` from the files' contents. Without it, returning users keep the old version.
  - The test `cache name matches the content hash of the runtime files` fails until you run it.
- When adding, removing or renaming a runtime file, also update `PRECACHE_URLS` in `sw.js`.
- SWs deployed before the JSON tool (cache `kozo-tools-app-f15082e1d596`) serve their precached files to **any** page by path. A change that a new page depends on must not live only in a file those SWs cached (`index.html`, `css/main.css`, `js/main.js`, `js/sw-register.js`, `js/vendor/lean-qr.js`). The test `precache list matches the shipped runtime files` checks this.
- Runtime files are the root `*.html` pages and everything under `css/` and `js/` (except `*.LICENSE`). When adding a tool page, also add it to `PAGES` in `sw.js` and to every page's `.site-nav`.
- How the update reaches users: on the first visit after a deploy, the page still comes from the old cache while the browser installs the new Service Worker, which takes over immediately. The new version appears on the next load.
- Kill switch, if the site ever moves (custom domain, new path) or the SW must be retired: deploy a `sw.js` that calls `skipWaiting()` on install and, on activate:
  - deletes its own caches,
  - calls `self.registration.unregister()`,
  - reloads open clients (`client.navigate(client.url)`).

  Deploy it **before** moving the site.

## Development

ES modules and the Service Worker do not work from `file://`, so serve the site over HTTP:

```bash
npm start   # node tests/static-server.mjs → http://127.0.0.1:4173/kozo-tools/
```

The dev server serves the repository under `/kozo-tools/`, like GitHub Pages. Always use relative paths.

The Service Worker also runs on the dev server. After editing, run `npm run update-sw` and reload twice, or enable "Update on reload" or "Bypass for network" in DevTools (Application > Service workers).

The dev server is a test utility. If the cookie `kozo-test-sw-cache` holds a valid cache name, the server rewrites `CACHE_NAME` in the `sw.js` it serves, so the tests can simulate a deploy.

## Tests

`package.json` exists only for development and testing (Vitest for Node tests, Playwright + jsQR for browser tests); the site itself does not use it.

```bash
npm install
npx playwright install chromium
npm test            # test:unit, then test:e2e (extra args go to Playwright: npm test -- --grep foo)
npm run test:unit   # Vitest, Node only (about 1 s)
npm run test:e2e    # Playwright, Chromium (about 30 s)
```

Vitest 4 (Vite 8) needs Node `^20.19.0 || >=22.12.0` (`engines` in `package.json`). `npm ci` / `npm install` from the lockfile work with npm 10.9, but adding or upgrading Vitest with npm 10.9 crashes (`Cannot read properties of null (reading 'edgesOut')`); use `npx npm@11 install -D -E <pkg>` for that.

Two runners, split by whether a test needs a real browser:

- **Vitest** (`tests/unit/*.test.mjs`, `vitest.unit.config.mjs`): anything that runs in Node without a DOM, i.e. the DOM-free computation modules and checks that only read files. Put new tests here whenever possible. Run it only through `npm run test:unit`: a bare `npx vitest` (or an editor extension) does not load this config and also collects the Playwright `*.spec.mjs` files, which fail outside Playwright.
- **Playwright** (`tests/*.spec.mjs`, `playwright.config.mjs`): only what needs a real browser. jsdom/happy-dom cannot stand in for it, because these tests depend on the meta CSP and Trusted Types being enforced, the Service Worker and Cache API (offline use), `:user-invalid` and native form validation, the browser's CSS color parsing (`color-mix()` / `getComputedStyle`), canvas pixels and screenshots at a given DPR, the clipboard, forced colors, IME composition events, layout (`field-sizing`), Invoker Commands and screen reader announcements in live regions. Vitest Browser Mode would still drive the same Chromium through Playwright, without the context-level control (offline, routes, cookies, request log) these tests use.
- Moving a large amount of data out of a page with `page.evaluate` is slow when it is an array of numbers (it is sent as JSON): send pixels as a base64 string (see `tests/helpers/qr.mjs`).

- `tests/privacy.spec.mjs`: For every page: no cross-origin requests, no CSP violations and the exact CSP. Also that legacy tools are gone.
- `tests/qr.spec.mjs`: QR round-trips decoded with jsQR (ASCII, Japanese, emoji and rare kanji), validation, overflow and dark mode. Also checks that:
  - input never reaches any request or storage;
  - dense codes decode from a screenshot of what is actually displayed, at DPR 1 and 2.
- `tests/unit/json-format.test.mjs`: Unit tests of the JSON parser/serializer (Vitest).
- `tests/json.spec.mjs`: JSON KOZO UI: formatting, options (re-render without re-parse), number preservation, duplicate-key warning, syntax error position and scrolling, clearing errors on edit, IME composition, required input, deep nesting, copy (native and fallback, accessible name), `autocomplete="off"` on every control, and that input never reaches any request, URL or storage.
- `tests/unit/contrast-ratio.test.mjs`: Unit tests of the contrast math (Vitest): luminance, known pairs, truncation, thresholds, parsing, clamping, compositing.
- `tests/contrast.spec.mjs`: CONTRAST KOZO UI: default result, CSS color syntaxes, translucent and out-of-gamut colors, opaque-background and invalid-color errors (`:user-invalid`, `aria-invalid`/`aria-describedby`), rejected page-dependent values, picker sync, swap, announcements only on commit, `autocomplete="off"`, and that input never reaches any request, URL or storage.
- `tests/unit/password-gen.test.mjs`: Unit tests of the password generator (Vitest): rejection sampling, uniformity, "each kind", character sets, symbol parsing, exact counts and entropy.
- `tests/password.spec.mjs`: PASSWORD KOZO UI: generation on load/submit/option change, announcements, each kind and ambiguous exclusion, symbol list, length/symbol/kind errors, copy (native and fallback), `crypto.getRandomValues` only, `autocomplete="off"`, and that passwords never reach any request, URL or storage.
- `tests/unit/text-diff.test.mjs`: Unit tests of the diff (Vitest): minimality against an LCS on random inputs, the budget fallback, line splitting, final newline, ignoring whitespace, speed on large inputs, word-level changes (English and Japanese).
- `tests/diff.spec.mjs`: DIFF KOZO UI: navigation, side-by-side and one-column output, changed words, options (re-render from the snapshot without moving focus), ignoring whitespace, folding, identical texts and final newline, empty input, IME composition, large inputs, `autocomplete="off"`, and that input never reaches any request, URL or storage.
- `tests/offline.spec.mjs`: Service Worker registration (from every page), offline use of every tool, navigation scope, network-only files for pages it does not know, cache-first serving, takeover by a new version and cache cleanup.
- `tests/unit/sw-version.test.mjs`: The precache list matches the shipped runtime files and `CACHE_NAME` matches their content hash (Vitest, reads files only).

## Modern Web Guidance

Follow Chrome's Modern Web Guidance (https://developer.chrome.com/docs/modern-web-guidance) when writing HTML/CSS/JS. Read the relevant guide with the CLI, for example:

```bash
npx modern-web-guidance@latest search "form validation"
npx modern-web-guidance@latest retrieve "forms,required-field-feedback"
npx modern-web-guidance@latest legacy-scan .
```

Do not enable volatile or origin-trial guidance unless the user explicitly asks for that feature.

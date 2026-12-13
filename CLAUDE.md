# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Kozo Tools is a Japanese-language, **local-first** utility site hosted on GitHub Pages (`https://kozotools.github.io/kozo-tools/`). Every tool runs entirely in the browser: user input is never sent to any server or stored anywhere. The site has no build step and no backend.

It has a top page (`index.html`, a list of the tools) and nine tools, one page each: the QR code generator (QR, `qr.html`), the JSON formatter/key sorter (JSON, `json.html`), the two-color contrast checker (Contrast, `contrast.html`), the password generator (Password, `password.html`), the text diff checker (Diff, `diff.html`), the URL encoder/decoder (URL, `url.html`), the SVG to Data URL converter (SVG, `svg.html`), the golden/silver ratio calculator (Ratio, `ratio.html`) and the Unix timestamp converter (Timestamp, `timestamp.html`). Tool names have no "KOZO": abbreviations in capitals, other words with a capital first letter (decision by hiz8, 2026-12-13).

Design: follow the Kozo Tools design system (redesign adopted by hiz8, 2026-12-13): keep pages simple and minimal, with as little explanatory text as possible; show a control only when it is needed.
- Light theme only (dark mode was removed; `color-scheme: light`).
- No execute buttons: results follow the input, and empty input shows nothing (no error).
- Results are announced through a visually hidden `role="status"` only on commit (`change`), 500 ms later; any `input` cancels it (`js/announce.js`).
- Each tool page has a header with a "Kozo Tools" link to the top page and the tool name as `h1`; there is no navigation between tools. Only the top page's footer has the privacy line.
- Main controls are 48px high (`--size-control`), secondary ones 40px (`--size-control-s`). Operable outlines are 1px `#8c8c8c`; read-only results have no border and a `#f6f8f8` fill.

This project's Baseline target is Baseline Widely available.

Features newer than that target (e.g. Trusted Types) may only be used as progressive enhancement: the site must keep working where they are unsupported.

## Privacy rules (do not break)

- **No cross-origin requests at all**: no CDN, web fonts, analytics or APIs. Vendor any library into `js/vendor/` (unmodified, with its LICENSE).
- **Never store or transmit input**: no localStorage/sessionStorage/IndexedDB/cookies, no input in URLs (query or fragment) or history; form fields use `autocomplete="off"`.
- The CSP is a `<meta http-equiv>` tag that must stay the **first child of `<head>`** (GitHub Pages cannot set headers):
  - `default-src 'none'` with only `'self'` for scripts, styles, images and workers.
  - Exception: `svg.html` has `img-src 'self' data:`, only so its preview `<img>` can show the converted Data URL. An SVG loaded as an image runs no scripts and loads nothing (decision by hiz8, 2026-12-09). Every other page keeps `img-src 'self'`.
  - `connect-src 'none'`: the page never fetches.
  - `form-action 'none'`: a form submission can never send input to a server, even if JS fails.
  - `require-trusted-types-for 'script'; trusted-types kozo-sw`: no HTML string sinks (`innerHTML`, `document.write`, ...); build DOM with `createElement`/`textContent`. `kozo-sw` is the only policy, used to register the Service Worker.
  - No inline `<script>`, `<style>`, `style=` or `on*=` attributes.
- Meta-delivered CSP cannot enforce `frame-ancestors` or reporting; this is accepted.

## Architecture

- One HTML file per page at the repository root (`index.html`, `qr.html`, `json.html`, `contrast.html`, `password.html`, `diff.html`, `url.html`, `svg.html`, `ratio.html`, `timestamp.html`), each with the same CSP (except `img-src` on `svg.html`). Every page uses the `.k-shell` layout from `css/site.css`. Keeping pages at the root keeps every relative path (`css/`, `js/`, `./sw.js`) identical across pages.
- `index.html`: the top page. Loads `css/site.css` and the `js/home.js` module. Lists the tools as `ul.k-words` (left-aligned, 20px light links); each link's `aria-describedby` points to its visually hidden one-line description.
- `js/home.js`: Shows the description of the hovered or focused tool in `#tool-desc` (`aria-hidden`, since the links already describe themselves).
- `qr.html`: QR. Loads `css/site.css` and the `js/qr.js` module.
- `json.html`: JSON. Loads `css/site.css` and the `js/json.js` module.
- `contrast.html`: Contrast. Loads `css/site.css` and the `js/contrast.js` module.
- `password.html`: Password. Loads `css/site.css` and the `js/password.js` module.
- `diff.html`: Diff. Loads `css/site.css` and the `js/diff.js` module.
- `url.html`: URL. Loads `css/site.css` and the `js/url.js` module.
- `svg.html`: SVG. Loads `css/site.css` and the `js/svg.js` module.
- `ratio.html`: Ratio. Loads `css/site.css` and the `js/ratio.js` module.
- `timestamp.html`: Timestamp. Loads `css/site.css` and the `js/timestamp.js` module.
- `js/qr.js`: QR UI (named `main.js` until the top page was added; renamed so old Service Workers, which serve `js/main.js` from their cache to any page, cannot pair `qr.html` with the old script). Draws the QR code on `#qr-canvas` with lean-qr on every `input`.
  - Always black on white, with a 4-module quiet zone.
  - Each module is a whole number of device pixels and the CSS size follows from that (at least 250px), so dense codes stay scannable on screen.
  - The form's submit (Enter in the one text field) is cancelled and only redraws. Do not add Enter `keydown` handlers.
  - Empty or whitespace-only input shows nothing. Text too long for a QR code is an input error in `#qr-status` (`aria-invalid` + `aria-describedby`).
- `js/field-feedback.js`: Shared by Contrast, Password, Ratio and Timestamp. Syncs `aria-invalid`/`aria-describedby` with `:user-invalid`, plus an optional custom error. A field whose value was set by script (never `:user-invalid`) shows its error while it has `data-show-error` and is invalid; CSS matches the same condition.
- `js/segmented.js`: Segmented control (one of 2–4 `button[data-value]` with `aria-pressed`). `bindSegmented(group, onChange)` never moves focus.
- `js/announce.js`: `createAnnouncer(region)`: `later(message)` announces 500 ms later (a repeated message gets a trailing NBSP so VoiceOver reads it again), `cancel()` drops a pending one.
- `js/live-update.js`: `liveUpdate(run)`: runs at once for inputs up to 20,000 characters and 250 ms after typing pauses for larger ones (JSON, Diff, URL, SVG); `flush()` runs a pending update before a commit is announced.
- `js/auto-height.js`: Below 48rem, multi-line fields start at 6 lines and grow with their content up to min(16 lines, 60dvb) (`field-sizing: content` in CSS). Only where `field-sizing` is unsupported, `autoHeight()` sets the height by script, and `fitHeight(field)` is called after a script changes a value.
- `js/json-format.js`: DOM-free JSON parser and serializer (unit-tested in Node by `tests/unit/json-format.test.mjs`). Not `JSON.parse`, because that would change the data:
  - number literals are kept exactly as written (`12345678901234567890`, `1.50`, `1E5`);
  - duplicate keys are all kept, and reported;
  - objects are arrays of entries, so `__proto__` is plain data.
  - Key sorting is recursive, stable, and by UTF-16 code unit (locale-independent): entries are grouped by key and the distinct keys are sorted with the default `sort()`, so no comparator (and no engine difference in how one is used) is involved. Arrays keep their order.
  - Syntax errors are `JSONSyntaxError` with an index; the UI shows line/column (in code points), selects the spot and scrolls to it.
  - The index never points past the first unreadable character. An input that ends inside an unclosed `{`, `[` or `"` (including inside an escape such as `\u12`) points at its opening; a trailing comma points at the comma. The message names the character at the index as `「x」` (one code point), 改行, タブ, `制御文字 U+XXXX` or `空白文字 U+XXXX` (decisions by hiz8, 2026-12-08).
  - Strings are read with a loop plus a single-character-class regex (`PLAIN_CHARS`), never one big alternation regex: that overflows V8's regex stack on strings of ~10M characters.
  - Nesting is capped at `MAX_DEPTH` (1000) and reported as a `JSONSyntaxError`, so no browser hits its own stack limit (whose error type differs: `RangeError` in Chromium, `InternalError` in Firefox).
  - Write invisible characters as escapes (`'\uFEFF'`, `'\u00A0'`), never literally.
- `js/json.js`: JSON UI. Formats on every `input` (`js/live-update.js`); there is no submit button. Indent is a Segmented control (2 / 4 / タブ / 1 行) and "キーを並べ替え" a checkbox, both in the result header; changing them re-renders from the kept parse tree (never re-parses or moves focus). A syntax error is an input error (`aria-invalid` + `aria-describedby` to the status) with line/column, and the 「エラーの位置へ」 text button selects the spot and scrolls to it. The copy button comes from `js/copy-button.js`.
- `js/contrast-ratio.js`: DOM-free WCAG 2.x math (unit-tested in Node by `tests/unit/contrast-ratio.test.mjs`).
  - Reads the browser's sRGB serialization (`color(srgb r g b / a)`, or legacy `rgb()`/`rgba()`; a missing `none` component counts as 0), clamps out-of-gamut values and rounds to 8 bits before computing. The out-of-gamut note shows when a channel rounded to 8 bits (`round(v × 255)`) falls outside 0–255 (decision by hiz8, 2026-12-08).
  - Relative luminance uses the 0.04045 threshold. A translucent foreground is composited over the background with 8-bit channels and an 8-bit alpha (as painted), so engines that serialize 50% as `0.5` or `0.501961` agree.
  - The ratio is shown **truncated** to two decimals (4.499 → `4.49:1`), never rounded up into a pass. A tiny epsilon keeps exact thresholds from failing on floating-point error.
  - Criteria: text AA 4.5 / AAA 7 (SC 1.4.3 / 1.4.6), large text AA 3 / AAA 4.5, UI components and graphics AA 3 (SC 1.4.11, no AAA).
- `js/contrast.js`: Contrast UI. Layout: [picker + text] ⇄ (icon button) [picker + text]; the preview card and the ratio side by side, the ratio followed by the text AA/AAA verdicts; the full WCAG table in a 「判定の内訳（WCAG 2.x）」 disclosure. Below 36rem the fields stack with the swap button to their right.
  - Any CSS color the browser understands is accepted: it is set on hidden probe elements through the CSSOM (not blocked by CSP), then converted with `color-mix(in srgb, X, X)` and read back from `getComputedStyle`. Never parse colors with a canvas readback: Safari/Firefox/Brave fingerprinting protection adds noise to it.
  - The probes set `forced-color-adjust: none`; otherwise forced colors mode turns every color into `CanvasText`.
  - Only colors fixed by the input itself are accepted. Rejected: CSS-wide keywords, and (after decoding CSS escapes, so `v\61 r(` is caught) `var()`, `env()`, `attr()`, `if()`, `light-dark()`, `currentcolor`, system colors and `-webkit-`/`-moz-`/`-internal-` keywords. As a backstop the color is resolved in two probes with different inherited `color` and `color-scheme`, and rejected if the results differ. The color-mix argument is the probe's re-serialized specified value, never the raw input.
  - The background must be opaque (custom validity). An empty or whitespace-only field shows no result and no error; other errors use `setCustomValidity`. Errors follow `:user-invalid` via `js/field-feedback.js`; after a swap, fields get `data-show-error` so a moved-in error is shown.
  - Results update on every `input` (text or `<input type="color">`, kept in sync), but are announced through one visually hidden `role="status"` only on `change` (commit) and swap, 500 ms later so they don't talk over focus changes. Any `input` cancels a pending announcement. On an error, the committed field's error is announced first.
  - There is no submit path: two text fields and no submit button block implicit submission, and Enter commits through `change`.
  - The preview is painted with the computed 8-bit colors via custom properties (`style.setProperty`), with `forced-color-adjust: none`. Pass/fail is shown with text and a decorative icon, not color alone.
- `js/copy-button.js`: Shared copy button (JSON, Password, URL and SVG). `<button command="--copy" commandfor="<id>">` followed by a `.copy-tip` `role="status"` (shown over the content below the button, so nothing moves); copies the target's `value` with the Async Clipboard API. Uses Invoker Commands with a click fallback (only one of them is registered). Whenever a tool replaces the target's value it calls `resetCopy(target)`, so a new value never looks copied while the clipboard still holds the old one. A button without a target (Ratio's results) uses `copyText(button, read)` and `resetCopyButton(button)`; `read` is called again after the write, and a changed value shows no confirmation.
- `js/password-gen.js`: DOM-free password generator (unit-tested in Node by `tests/unit/password-gen.test.mjs`).
  - Randomness comes only from `crypto.getRandomValues`, never `Math.random`.
  - Characters are picked by rejection sampling (`randomIndex`): 32-bit values at or above the largest multiple of n are redrawn, so there is no modulo bias.
  - "Each selected kind at least once" redraws the **whole** password until it holds every kind, so every valid password is equally likely (placing one of each kind and shuffling would not be).
  - Kinds: A–Z, a–z, 0–9 and the 32 ASCII symbols. The symbol list is editable (ASCII symbols only). "Exclude ambiguous" removes `0Oo1lI` from letters and digits only.
  - Strength is the exact entropy `log2(number of possible passwords)` (inclusion-exclusion with BigInt for "each kind"), floored. Labels: <50 弱い, 50 普通, 80 強い, 128 とても強い.
  - A count just below a power of two (common with "each kind") rounds up to that power in floating point; `log2BigInt` keeps the result below it, so the floored strength is never one bit too high.
- `js/password.js`: Password UI. The result row is the read-only password, an icon button 作り直す (the form's submit) and the primary コピー; the strength meter shows a word only, never bits. 文字数 is a number field and 使う文字 four chips (`.k-chips--fill`); 使う記号 and the two option checkboxes are in a 「詳細設定」 disclosure.
  - Generates one password on load (not announced), on 作り直す and on each option `change`.
  - Invalid settings (length outside 4–128, bad symbol list, no kind selected) clear the password. Field errors follow `:user-invalid` via `js/field-feedback.js`. The "no kind" error is shown at once, and the fieldset's `aria-describedby` points to it only while it is shown (a hidden element referenced by `aria-describedby` is still read).
  - Each generation is announced (length and strength, never the password) through a visually hidden `role="status"`, and so is the first error after an option change (focus stays on the control, whose `aria-invalid` change is rarely read). A repeated message gets a trailing NBSP so VoiceOver reads it again.
  - Invalid symbol-list characters that are invisible or hard to tell apart (`\p{C}`, `\p{Z}`, `\p{M}`) are shown as `U+XXXX`.
  - The meter's `max`/`low`/`high`/`optimum` come from `STRENGTHS`, never from HTML.
  - The result textarea looks like a one-line value and wraps long passwords; without `field-sizing: content` it is sized to its content by script (and on width changes).
- `js/text-diff.js`: DOM-free text diff (unit-tested in Node by `tests/unit/text-diff.test.mjs`).
  - Lines split on `\n` only (textarea values are already normalized). A final newline does not add a line; a difference only there is reported separately (`finalNewlineDiffers`).
  - Line diff: Myers O(ND), linear-space middle snake, iterative (no recursion). Lines are interned to integers first.
  - Work is capped (`LINE_BUDGET`); past it, the remaining ranges become "delete all, insert all" (valid but not minimal, `exact: false`), so huge, very different inputs never hang the page.
  - Within each change, the k-th deleted and k-th inserted lines are paired and diffed by word (`Intl.Segmenter`, which also splits Japanese; regex fallback). Pairs sharing under 30% are shown as whole-line changes, and so are pairs longer than `INLINE_MAX_LENGTH` (checked before splitting into words).
  - "Ignore whitespace" removes all whitespace from the comparison keys (like `diff -w`). In word diffs it skips whitespace tokens, computes the 30% share without them, and does not mark a change run whose words only gained or lost spaces (`foo bar` → `foobar`).
  - Never pass an array of unknown size as spread arguments (`push(...list)`): past ~120k elements it throws `RangeError`. Use a loop.
  - `diffSequences` also returns `cost` (diagonals examined). Tests check work with it, not with wall-clock time.
- `js/diff.js`: Diff UI. Compares on every `input` of either field (`js/live-update.js`); both fields empty shows nothing. The result header holds the counts (削除 n 行・追加 n 行), a Segmented 左右 / 1 列 and the checkboxes 空白を無視 / 同じ行を省略; option changes never move focus. Below 48rem the table is always one column and the Segmented control is hidden. The result is a `<table>` (side by side or one column) built with `createElement`; changed rows carry a visible `+`/`-` with visually hidden "追加"/"削除", and changed words use `<ins>`/`<del>` with underline/line-through, so nothing relies on color alone. Unchanged lines more than 3 lines from a change are folded by default.
  - Word diffs are computed only for rendered rows, cached per comparison (switching the view or folding never recomputes them), skipped when the line diff is not `exact`, and capped at `INLINE_TOTAL` characters per comparison.
  - At most `MAX_ROWS` (5000) rows are rendered; the rest is summarized in a last row and in the status.
  - The line-number column width comes from `data-digits` mapped in CSS (no `style` attribute). Column headers stay in a visible `<thead>`; only the text inside each `<th>` is `.visually-hidden`, so table semantics survive in every screen reader.
  - Unexpected errors are logged with `console.error` and shown as a generic failure.
- `js/url-codec.js`: DOM-free percent-encoding (unit-tested in Node by `tests/unit/url-codec.test.mjs`).
  - Text is encoded as UTF-8 bytes, each written `%XX` with uppercase hex. Three formats decide which characters stay as they are:
    - `component` (URL の一部): only RFC 3986 unreserved characters (`A–Z a–z 0–9 - . _ ~`), so `! ' ( ) *` are encoded too (unlike `encodeURIComponent`).
    - `uri` (URL 全体): unreserved and reserved characters (`: / ? # [ ] @ ! $ & ' ( ) * + , ; =`), and an existing `%XX` stays as written (never `%25XX`); any other `%` becomes `%25`.
    - `form`: `application/x-www-form-urlencoded` as in the WHATWG URL Standard (alphanumerics and `* - . _`; a space becomes `+`), the same as `URLSearchParams`.
  - Decoding restores every `%XX` (any case) in every format; `form` first turns `+` into a space. Other characters are kept, a lone surrogate included.
  - Errors are `PercentEncodingError` with `index`/`end` (UTF-16 indexes of the range), and nothing is replaced silently: a lone surrogate when encoding; when decoding, a `%` without two hex digits (range: the `%`) or ill-formed UTF-8 (Unicode Table 3-7; range: from the lead byte through the last byte that still fit). The first error in the text wins.
  - The conversion itself is `encodeURIComponent`/`encodeURI`/`decodeURIComponent` plus a fix-up regex (fast on large inputs). Errors are found before calling them (`assertDecodable`, with the lead-byte table `LEADS`), so they never throw `URIError`.
  - These rules and designs are laws adopted by hiz8 (GitHub hiz8), 2026-12-09.
- `js/url.js`: URL UI. Two editable fields, テキスト and エンコード済み: typing in either rewrites the other on every `input` (`js/live-update.js`), so there is no direction option. The field typed in last is the source; the format Segmented control (URL の一部 / URL 全体 / フォーム) re-converts from it without moving focus. An empty source empties the other field. An error is shown under the source field with line/column (in code points, via `lineColumn` from `js/json-format.js`) as an input error, the other field is emptied, and 「エラーの位置へ」 selects the range. Each field has a copy text button (`js/copy-button.js`).
- `js/svg-data-url.js`: DOM-free SVG to Data URL conversion (unit-tested in Node by `tests/unit/svg-data-url.test.mjs`).
  - Leading and trailing XML whitespace (space, tab, CR, LF) is removed: whitespace before an XML declaration makes the SVG unreadable. Nothing left → `null`.
  - The body is UTF-8 (lone surrogates become U+FFFD, as `TextEncoder` does). The MIME type is `image/svg+xml` with no `charset`.
  - URL encoding keeps only `A–Z a–z 0–9`, space and `-._~!$'()*+,;=:@/?` as is and writes every other character as the `%XX` of its UTF-8 bytes (uppercase hex), so the result can go as is into a double-quoted HTML attribute, a CSS `url("…")` and an HTML `<style>`: `%` and `#` (URL syntax), `"`, `&`, `\`, `<`, `>` (HTML/CSS), tabs, newlines and control characters (removed when a URL is parsed), and all non-ASCII. Quotes are never swapped and whitespace is never collapsed: the Data URL reads back as exactly the trimmed input. Unsafe runs go to `encodeURIComponent` in one `replace`.
  - Base64 is RFC 4648 (`+/`, padded). The binary string for `btoa` is built in 0x8000-byte pieces (argument count limit).
  - `cssURL` wraps a Data URL in `url("…")`; the URL never holds `"`, `\` or a newline.
- `js/svg.js`: SVG UI. Left: the SVG field with a 「ファイルを選ぶ」 text button; right: the preview frame (aligned with the top of the SVG field) and the result (aligned with its bottom), with Segmented URL / Base64 and Data URL / CSS controls.
  - Converts on every `input` (`js/live-update.js`). The file button opens the hidden file input; a chosen file is read locally (`File.text()`), put into the textarea and converted at once; the file input is then cleared.
  - Changing an option re-converts without moving focus.
  - The preview is the result's Data URL in an `<img>`. Its `decode()` decides the status: a result that cannot be shown as an image gets a warning (the Data URL is still shown). The status is set once, after the preview settles; an older render that settles late is dropped.
  - Empty or whitespace-only input shows nothing (no error).
- `js/ratio-calc.js`: DOM-free golden/silver ratio math (unit-tested in Node by `tests/unit/ratio-calc.test.mjs`).
  - The golden ratio is φ = (1 + √5) / 2; the silver ratio is 1 : √2 (大和比, the A paper ratio), not 1 : (1 + √2).
  - For each ratio r, a length a gives two results: `long` a × r and `short` a ÷ r (no split into r : 1; decision by hiz8, 2026-12-09).
  - Each result is the **true value** rounded to the chosen decimals (0–`MAX_DECIMALS`, 10), never a floating-point product: `(Number(text) * φ).toFixed(d)` gets the last digit wrong for about 1.6% of inputs. The input is read as a decimal integer and scale, every factor is (p + √s) / t, and rounding uses a BigInt integer square root. The true value is irrational for a > 0, so it is never exactly halfway.
  - `parseLength` accepts digits with at most one `.` (full-width digits and `．` are read as ASCII, surrounding whitespace is ignored), at least one and at most `MAX_DIGITS` (30) digits. No sign, exponent or thousands separator. Errors: `empty`, `invalid`, `too-long`.
- `js/ratio.js`: Ratio UI. 長さ and 小数点以下 (a number field, 0–10, suffix 「桁」) side by side; the results table and the figure side by side. Results update on every `input`; they are announced through a visually hidden `role="status"` only on commit (`change`, Enter, or a decimals change), 500 ms later, and any `input` cancels a pending announcement. With two fields Enter does not submit, so an Enter `keydown` (ignored while an IME is composing) commits; change and Enter announce once. An empty length shows no result and no error; other errors use `setCustomValidity` (decimals use `min`/`max`/`step`/`required`) and follow `:user-invalid` via `js/field-feedback.js`.
  - Each result is a `<button>` (dotted underline, so it reads as interactive; the shown one gets a tint and a solid underline). Hovering, focusing or clicking it shows it in the figure beside the table, which keeps showing the last one picked (golden `long` at first) and follows new input. It draws the ratio rectangle (long side across, `aspect-ratio` from `--ratio`, gray fill and a 1px black border, never blue) with the input and the result on its sides. The shape uses floating-point ratios (visual only); every label is the input or a `calculate` result. An invalid length hides the figure and disables the buttons.
  - Clicking a result (or Enter/Space on it) also copies its text with `copyText`. The `.copy-tip` after it shows over the space to the number's left (absolute, so the table never changes width); only the last copied result shows it, and a result whose value changes is reset. The buttons' `aria-describedby` points to a visually hidden 「押すとコピーします。」 (their name stays the number).
- `js/unix-time.js`: DOM-free Unix timestamp ⇔ date conversion (unit-tested in Node by `tests/unit/unix-time.test.mjs`).
  - Instants are BigInt nanoseconds since the epoch, never floating point, so fractional timestamps (`1700000000.123456789`) round-trip exactly. Precision is capped at nanoseconds (`precision` error past it; trailing zeros do not count).
  - Units: `s` and `ms`. `detectUnit(text)` tells them apart by the integer digits (leading zeros not counted): up to 11 is `s`, 12–14 is `ms`, more is `'unknown'`; text that is not a number gives `null` (decision by hiz8, 2026-12-13). Timestamps are written with only the decimals needed (`1700000000.5`, `-0.000001`); the current time (`nowTimestamp`) is floored to the unit.
  - Dates are years 0001–9999 in the zone shown (`range` error otherwise), proleptic Gregorian, no leap seconds, written `YYYY-MM-DD HH:mm:ss[.fraction]` with only the fraction digits needed.
  - Date input: `YYYY-MM-DD`, `YYYY/MM/DD` or `YYYY年M月D日`, optionally `T` or whitespace and `H:mm[:ss[.fraction]]` (`,` also accepted as the decimal mark), optionally an offset (`Z`, `UTC`, `GMT`, `±HH:MM`, `±HHMM`, `±HH`, up to 23:59), which wins over the chosen zone. Full-width characters are read through NFKC, U+2212 as `-`, surrounding whitespace is ignored. A date or time that does not exist (`2023-02-29`, `24:00`, `:60`) is a `date` error.
  - A zone is `{ offsetAt(epochMs) }` (UTC offset in ms): `UTC`, or `LOCAL` (read from `Date`'s local getters). A local time that occurs twice resolves to the earlier instant; one skipped by a DST gap is read with the offset before the gap (like `Date` and Temporal's `'compatible'`), using the offsets one day before and after as candidates.
- `js/timestamp.js`: Timestamp UI. Two text fields side by side (stacked on a phone): タイムスタンプ (with a 現在時刻 text button, and the detected unit 秒/ミリ秒 as a suffix inside the field) and 日時 (with a quiet Segmented zone switch: この端末（zone name from `Intl.DateTimeFormat().resolvedOptions().timeZone`）or UTC). There is no unit option: the unit comes from `detectUnit` on the timestamp field, and a date is written in the last detected unit (seconds at first).
  - Typing in either field rewrites the other on every `input`. The field typed in last is the source: changing the zone re-reads its text and rewrites the other field. On load and after 現在時刻, both fields show the current time and a zone change keeps that instant (reformatting both).
  - An empty source empties the other field without an error. An invalid source empties the other field. Errors use `setCustomValidity` (no `required`, so an emptied derived field never shows one) and follow `:user-invalid` via `js/field-feedback.js`.
  - Announcements go through one visually hidden `role="status"` only on `change`, a zone change or 現在時刻, 500 ms later; any `input` cancels a pending one. Two text fields and no submit button block implicit submission.
- `js/sw-register.js`: Registers `sw.js` through the `kozo-sw` Trusted Types policy (with a tinyfill for unsupported browsers). Only runs in secure contexts.
- `sw.js`: Service Worker for offline use.
  - Installs the runtime files as one versioned cache (`CACHE_NAME = kozo-tools-app-<content hash>`), then serves them **cache-first**, so a page never mixes files from two versions.
  - A new version installs in the background, calls `skipWaiting()` and takes over at once.
  - Answers navigations from the cache only for the pages listed in `PAGES` (`./`, `./index.html`, `./index`, `./qr.html`, `./qr`, `./json.html`, `./json`, `./contrast.html`, `./contrast`, `./password.html`, `./password`, `./diff.html`, `./diff`, `./url.html`, `./url`, `./svg.html`, `./svg`, `./ratio.html`, `./ratio`, `./timestamp.html`, `./timestamp`); other paths in scope go to the network. Every page is precached, so all tools work offline after visiting any one of them.
  - Answers subresource requests from the cache only when the requesting client is one of its `PAGES`. A page it does not know (e.g. a tool added by a later deploy, before the new SW takes over) gets every file from the network, so it never mixes new HTML with old CSS/JS.
  - On activate it deletes only its own old caches (`/^kozo-tools-app-[0-9a-f]{12}$/`); the origin is shared with other `kozotools.github.io` sites.
- `scripts/sw-version.mjs`: Dev script that computes `CACHE_NAME` from the runtime files' contents (`npm run update-sw` writes it into `sw.js`).
- `js/vendor/lean-qr.js`: lean-qr 2.7.4 (`index.mjs` from npm, unmodified; `.js` extension so GitHub Pages serves a JavaScript MIME type). License in `js/vendor/lean-qr.LICENSE`.
- `css/site.css`: Own stylesheet (named `main.css` until the JSON tool was added; renamed so the previous Service Worker, which serves `main.css` from its cache to any page, could not pair the new `json.html` with the old stylesheet). Layers `reset, base, components, tools`: the design system's tokens as custom properties and its components as `k-` classes (Shell, Field, Button, Copy, Segmented, Checkbox, Chip, Disclosure, Status, ToolWords), then one section per tool. Light only, system font stack.
- `.nojekyll`: Makes GitHub Pages serve the repository files as-is.

### Updating the Service Worker (required on every change to the site)

- After changing **any** runtime file (`index.html`, anything under `css/` or `js/`), run `npm run update-sw`. It rewrites `CACHE_NAME` in `sw.js` from the files' contents. Without it, returning users keep the old version.
  - The test `cache name matches the content hash of the runtime files` fails until you run it.
- When adding, removing or renaming a runtime file, also update `PRECACHE_URLS` in `sw.js`.
- SWs deployed before the JSON tool (cache `kozo-tools-app-f15082e1d596`) serve their precached files to **any** page by path. A change that a new page depends on must not live only in a file those SWs cached (`index.html`, `css/main.css`, `js/main.js`, `js/sw-register.js`, `js/vendor/lean-qr.js`); this is why the QR script moved to `js/qr.js`. The test `precache list matches the shipped runtime files` checks this.
- Runtime files are the root `*.html` pages and everything under `css/` and `js/` (except `*.LICENSE`). When adding a tool page, also add it to `PAGES` in `sw.js` and to the top page's tool list (`index.html`).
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

`package.json` exists only for development and testing (Vitest for Node tests and the oracles, with fast-check, `@tanstack/oracles` and ESLint; Playwright + jsQR for browser tests); the site itself does not use it.

```bash
npm install
npx playwright install chromium
npm test                # test:unit, then test:e2e (extra args go to Playwright: npm test -- --grep foo)
npm run test:unit       # Vitest, Node only (about 1 s)
npm run test:e2e        # Playwright, Chromium (about 30 s)
npm run test:oracles    # oracles + gap check over the DOM-free computation modules (about 2 minutes)
npm run lint:oracles    # lint for the oracle files (and the probe form in js/)
```

Vitest 4 (Vite 8) needs Node `^20.19.0 || >=22.12.0` (`engines` in `package.json`). `npm ci` / `npm install` from the lockfile work with npm 10.9, but adding or upgrading Vitest with npm 10.9 crashes (`Cannot read properties of null (reading 'edgesOut')`); use `npx npm@11 install -D -E <pkg>` for that.

Dev dependencies are pinned to exact versions (`-E`). `@tanstack/oracles` and its lint plugin are 0.0.x previews: upgrade them deliberately, together, and rerun `npm run test:oracles`.

Two runners, split by whether a test needs a real browser (plus the oracles, below):

- **Vitest** (`tests/unit/*.test.mjs`, `vitest.unit.config.mjs`): anything that runs in Node without a DOM, i.e. the DOM-free computation modules and checks that only read files. Put new tests here whenever possible. Run it only through `npm run test:unit`: a bare `npx vitest` (or an editor extension) loads `vitest.config.ts`, which runs only the oracle files.
- **Playwright** (`tests/*.spec.mjs`, `playwright.config.mjs`): only what needs a real browser. jsdom/happy-dom cannot stand in for it, because these tests depend on the meta CSP and Trusted Types being enforced, the Service Worker and Cache API (offline use), `:user-invalid` and native form validation, the browser's CSS color parsing (`color-mix()` / `getComputedStyle`), canvas pixels and screenshots at a given DPR, the clipboard, forced colors, IME composition events, layout (`field-sizing`), Invoker Commands and screen reader announcements in live regions. Vitest Browser Mode would still drive the same Chromium through Playwright, without the context-level control (offline, routes, cookies, request log) these tests use.
- Moving a large amount of data out of a page with `page.evaluate` is slow when it is an array of numbers (it is sent as JSON): send pixels as a base64 string (see `tests/helpers/qr.mjs`).

- `tests/privacy.spec.mjs`: For every page: no cross-origin requests, no CSP violations and the exact CSP. Also that legacy tools are gone, the top page (tool list, descriptions on hover/focus, privacy line, light under a dark preference) and that only the top page's footer has the privacy line.
- `tests/qr.spec.mjs`: QR round-trips decoded with jsQR (ASCII, Japanese, emoji and rare kanji), drawing while typing, announcements only on commit, empty input, overflow and the light theme. Also checks that:
  - input never reaches any request or storage;
  - dense codes decode from a screenshot of what is actually displayed, at DPR 1 and 2.
- `tests/unit/json-format.test.mjs`: Unit tests of the JSON parser/serializer (Vitest).
- `tests/json.spec.mjs`: JSON UI: formatting while typing, options (Segmented indent, sort; re-render without moving focus), number preservation, duplicate-key warning, syntax error position and 「エラーの位置へ」 (selection, scrolling), clearing errors on edit, empty input, deep nesting, deferred formatting of large inputs, announcements only on commit, side-by-side layout and phone height growth, copy (native and fallback), `autocomplete="off"` on every control, and that input never reaches any request, URL or storage.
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
- `tests/timestamp.spec.mjs`: Timestamp UI (Playwright `timezoneId` and a fixed clock): the current time on load, side-by-side layout, both directions while typing, the detected unit (秒/ミリ秒, too many digits), the zone switch (reformat vs. re-read the typed field, focus kept), errors (`:user-invalid`, `aria-invalid`/`aria-describedby`, the other field emptied), empty fields, 現在時刻, announcements only on commit, a DST zone, `autocomplete="off"`, and that input never reaches any request, URL or storage.
- `tests/offline.spec.mjs`: Service Worker registration (from every page), offline use of the top page and every tool, navigation scope, network-only files for pages it does not know, cache-first serving, takeover by a new version and cache cleanup.
- `tests/unit/sw-version.test.mjs`: The precache list matches the shipped runtime files and `CACHE_NAME` matches their content hash (Vitest, reads files only).
- `tests/json-format.oracle.test.ts`: Oracles for `js/json-format.js` (run with Vitest through the gap check, never by `test:unit` or Playwright): it accepts exactly what `JSON.parse` accepts (after one leading BOM, nesting up to 1000) and throws `JSONSyntaxError` otherwise; the error index never points past the first character at which the text stops being readable as JSON, points at the innermost unclosed `{`/`[`/`"` when the input ends and at the comma before a closing bracket (decisions by hiz8, 2026-12-08); the message names the character at the index in the decided form; the output equals the document re-laid-out like `JSON.stringify` with literals, duplicate keys and order kept (keys sorted by UTF-16 code unit, stably, with `sortKeys`); `duplicateKeys`; and `lineColumn`.
- `tests/password-gen.oracle.test.ts`: Oracles for `js/password-gen.js`, called as the UI calls it (`buildCharsets` → `generatePassword`, `Math.floor(entropyBits)` → `strengthLabel`) with an injected `fill`: `randomIndex` rejection sampling; passwords of the given length from the selected characters only (each kind with `requireEach`); every password equally likely (all `k^L` value sequences give different passwords, for small alphabets); `requireEach` redraws the whole password; the floored strength and its label against an exact count; `parseSymbols`; `buildCharsets` (empty kinds dropped); and the `RangeError`s for impossible settings.
- `tests/text-diff.oracle.test.ts`: Oracles for `js/text-diff.js`, called as the UI calls it (`diffLines` with `ignoreWhitespace`, `diffInline` per changed pair): `splitLines`; a line diff that lists every line once, in order, joins only lines with equal keys and is minimal (against an LCS by dynamic programming), with deletes before inserts and the `finalNewlineDiffers` rule; `diffSequences` with a budget (a valid script, `exact` exactly when `cost` stayed within the budget, minimal and identical to an unbudgeted run when exact, work never far past the budget); and word diffs (split at word boundaries, minimal, at least 30% shared, `null` over `INLINE_MAX_LENGTH`, whitespace-only changes unmarked when ignoring whitespace). Pairs that reach `INLINE_BUDGET` are not generated: one such call raises the gap check's per-test work budget so much that every looping mutant takes many minutes.
- `tests/contrast-ratio.oracle.test.ts`: Oracles for `js/contrast-ratio.js`, called in the UI's order (`parseSRGB` → `toRGB8` → `contrastRatio` → `formatRatio`/`evaluate`/`summarize`, `toHex`): painted colors (clamp, 8-bit channels, 8-bit alpha compositing) and the translucent/out-of-gamut notes; the WCAG 2.x ratio, independent of argument order; the ratio shown truncated to two decimals and every verdict agreeing with the shown value; parsing the browser's `color(srgb …)`/`rgb()`/`rgba()` serializations; and summaries that are equal exactly when the verdicts are.
- `tests/ratio-calc.oracle.test.ts`: Oracles for `js/ratio-calc.js`, called as the UI calls it (`parseLength` → `calculate`): every result is the true value rounded to the chosen decimals, checked exactly against φ and √2 as roots of x² = x + 1 and x² = 2 (never a floating-point model), written with exactly d decimals and no extra leading zero; `parseLength` reads full-width digits and point, trims, and accepts 1–30 digits with at most one point (`empty`/`too-long`/`invalid` otherwise), compared by value; and `calculate` throws `RangeError` exactly for decimals outside the integers 0–10 (decisions by hiz8, 2026-12-09).

- `tests/url-codec.oracle.test.ts`: Oracles for `js/url-codec.js` (`encode`/`decode`), on texts built from pieces (ASCII, non-ASCII, lone surrogates, `%XX`, a character's UTF-8 escapes or a cut of them, boundary lead and continuation bytes, `%` without hex, hex without `%`) with mixed-case hex: the characters each format keeps and uppercase `%XX` of UTF-8 bytes (component, uri with existing escapes, form with `+`); decoding succeeds exactly for well-formed UTF-8 (the shortest encoding of a scalar value, Unicode D92) and returns the text with escapes replaced (`+` first in form); the error range and message of the first invalid spot (maximal subpart); round trips for component and form; and `RangeError` for any other format.
- `tests/svg-data-url.oracle.test.ts`: Oracles for `js/svg-data-url.js`, called as the UI calls it (`svgToDataURL(text, encoding)`, `cssURL`): the Data URL read back by Node's `fetch` (the Fetch Standard's data: URL processor) is `image/svg+xml` with the UTF-8 of the trimmed input; the exact URL-encoded form (safe characters as is, everything else `%XX` uppercase); the exact Base64 form (RFC 4648, padded, with a work bound and a history at the 0x8000-byte boundary); and the CSS `url("…")` form.

### Oracles: scope (decision by hiz8 (GitHub hiz8), 2026-12-08)

- Oracles cover only the **DOM-free computation modules** of each tool (`js/json-format.js`, `js/contrast-ratio.js`, `js/password-gen.js`, `js/text-diff.js`, `js/url-codec.js`, `js/svg-data-url.js`, `js/ratio-calc.js`, and the same kind of module for each new tool). The UI, privacy, offline use and anything that needs a browser stay in Playwright.
- Keep each tool's computation in such a module, with pure exported functions and injectable randomness, so it can be owned by an oracle.
- Oracle files are `tests/*.oracle.test.ts` (TypeScript only for the tests: the site stays plain JavaScript and there is no `tsc` run). `vitest.config.ts` includes only them; `vitest.unit.config.mjs` includes only `tests/unit/*.test.mjs`, and Playwright only matches `*.spec.mjs`.
- When adding an oracle for a new module, add the module to `--source` in the `test:oracles` script.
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

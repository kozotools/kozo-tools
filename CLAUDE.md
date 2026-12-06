# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Kozo Tools is a Japanese-language, **local-first** utility site hosted on GitHub Pages (`https://kozotools.github.io/kozo-tools/`). Every tool runs entirely in the browser: user input is never sent to any server or stored anywhere. The site has no build step and no backend.

Currently it provides one tool: the QR code generator (QR KOZO). More tools (JSON formatting/sorting, a color contrast checker, ...) are planned.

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

- `index.html`: Page markup and the CSP. Loads `css/main.css` and the `js/main.js` module.
- `js/main.js`: ES module. Wires the form and draws the QR code on `#qr-canvas` with lean-qr (always black on white, 4-module quiet zone, scaled by CSS with `image-rendering: pixelated`).
  - Enter is left to native implicit form submission, which is IME-safe. Do not add Enter `keydown` handlers.
  - Empty input is handled by `required` + `pattern`. `aria-invalid`/`aria-describedby` are synced with `:user-invalid`.
- `js/sw-register.js`: Registers `sw.js` through the `kozo-sw` Trusted Types policy (with a tinyfill for unsupported browsers). Only runs in secure contexts.
- `sw.js`: Service Worker for offline use.
  - Precaches the runtime files, then serves them stale-while-revalidate.
  - Answers navigations from the cache only for the app URL (`./`, `./index.html`); other paths in scope go to the network.
  - On activate it deletes only its own old caches (`kozo-tools-*`); the origin is shared with other `kozotools.github.io` sites.
- `js/vendor/lean-qr.js`: lean-qr 2.7.4 (`index.mjs` from npm, unmodified; `.js` extension so GitHub Pages serves a JavaScript MIME type). License in `js/vendor/lean-qr.LICENSE`.
- `css/main.css`: Own stylesheet using `@layer`, custom properties, `color-scheme`/`light-dark()` (with a `prefers-color-scheme` fallback) and the system font stack.
- `.nojekyll`: Makes GitHub Pages serve the repository files as-is.

### Updating the Service Worker

- Changing the contents of existing files needs **no** change to `sw.js`: users get the update on their next visit.
- Adding, removing or renaming a runtime file (anything under `index.html`, `css/`, `js/`): update `PRECACHE_URLS` **and** bump `CACHE_NAME` (`kozo-tools-vN`) in `sw.js`. The test `precache list matches the shipped runtime files` fails when the list is out of date.

## Development

ES modules and the Service Worker do not work from `file://`, so serve the site over HTTP:

```bash
npm start   # node tests/static-server.mjs → http://127.0.0.1:4173/kozo-tools/
```

The dev server serves the repository under `/kozo-tools/`, like GitHub Pages. Always use relative paths.

## Tests

`package.json` exists only for development and testing (Playwright + jsQR); the site itself does not use it.

```bash
npm install
npx playwright install chromium
npm test
```

- `tests/privacy.spec.mjs`: No cross-origin requests, no CSP violations, the exact CSP, and that legacy tools are gone.
- `tests/qr.spec.mjs`: QR round-trips decoded with jsQR (ASCII, Japanese, emoji and rare kanji), validation, overflow and dark mode. Also checks that input never reaches any request or storage.
- `tests/offline.spec.mjs`: Service Worker registration, offline use, navigation scope, cache cleanup and the precache list.

## Modern Web Guidance

Follow Chrome's Modern Web Guidance (https://developer.chrome.com/docs/modern-web-guidance) when writing HTML/CSS/JS. Read the relevant guide with the CLI, for example:

```bash
npx modern-web-guidance@latest search "form validation"
npx modern-web-guidance@latest retrieve "forms,required-field-feedback"
npx modern-web-guidance@latest legacy-scan .
```

Do not enable volatile or origin-trial guidance unless the user explicitly asks for that feature.

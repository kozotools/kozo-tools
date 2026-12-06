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
- `js/main.js`: ES module. Wires the form and draws the QR code on `#qr-canvas` with lean-qr.
  - Always black on white, with a 4-module quiet zone.
  - Each module is a whole number of device pixels and the CSS size follows from that (at least 250px), so dense codes stay scannable on screen.
  - Enter is left to native implicit form submission, which is IME-safe. Do not add Enter `keydown` handlers.
  - Empty input is handled by `required` + `pattern`. `aria-invalid`/`aria-describedby` are synced with `:user-invalid`.
- `js/sw-register.js`: Registers `sw.js` through the `kozo-sw` Trusted Types policy (with a tinyfill for unsupported browsers). Only runs in secure contexts.
- `sw.js`: Service Worker for offline use.
  - Installs the runtime files as one versioned cache (`CACHE_NAME = kozo-tools-app-<content hash>`), then serves them **cache-first**, so a page never mixes files from two versions.
  - A new version installs in the background, calls `skipWaiting()` and takes over at once.
  - Answers navigations from the cache only for the app URL (`./`, `./index.html`); other paths in scope go to the network.
  - On activate it deletes only its own old caches (`/^kozo-tools-app-[0-9a-f]{12}$/`); the origin is shared with other `kozotools.github.io` sites.
- `scripts/sw-version.mjs`: Dev script that computes `CACHE_NAME` from the runtime files' contents (`npm run update-sw` writes it into `sw.js`).
- `js/vendor/lean-qr.js`: lean-qr 2.7.4 (`index.mjs` from npm, unmodified; `.js` extension so GitHub Pages serves a JavaScript MIME type). License in `js/vendor/lean-qr.LICENSE`.
- `css/main.css`: Own stylesheet using `@layer`, custom properties, `color-scheme`/`light-dark()` (with a `prefers-color-scheme` fallback) and the system font stack.
- `.nojekyll`: Makes GitHub Pages serve the repository files as-is.

### Updating the Service Worker (required on every change to the site)

- After changing **any** runtime file (`index.html`, anything under `css/` or `js/`), run `npm run update-sw`. It rewrites `CACHE_NAME` in `sw.js` from the files' contents. Without it, returning users keep the old version.
  - The test `cache name matches the content hash of the runtime files` fails until you run it.
- When adding, removing or renaming a runtime file, also update `PRECACHE_URLS` in `sw.js`. The test `precache list matches the shipped runtime files` checks this.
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

`package.json` exists only for development and testing (Playwright + jsQR); the site itself does not use it.

```bash
npm install
npx playwright install chromium
npm test
```

- `tests/privacy.spec.mjs`: No cross-origin requests, no CSP violations, the exact CSP, and that legacy tools are gone.
- `tests/qr.spec.mjs`: QR round-trips decoded with jsQR (ASCII, Japanese, emoji and rare kanji), validation, overflow and dark mode. Also checks that:
  - input never reaches any request or storage;
  - dense codes decode from a screenshot of what is actually displayed, at DPR 1 and 2.
- `tests/offline.spec.mjs`: Service Worker registration, offline use, navigation scope, cache-first serving, takeover by a new version, cache cleanup, the precache list and the content-hash cache name.

## Modern Web Guidance

Follow Chrome's Modern Web Guidance (https://developer.chrome.com/docs/modern-web-guidance) when writing HTML/CSS/JS. Read the relevant guide with the CLI, for example:

```bash
npx modern-web-guidance@latest search "form validation"
npx modern-web-guidance@latest retrieve "forms,required-field-feedback"
npx modern-web-guidance@latest legacy-scan .
```

Do not enable volatile or origin-trial guidance unless the user explicitly asks for that feature.

# Testing details

How the test setup works (moved out of CLAUDE.md). Where to put a test and how to run the suites is in CLAUDE.md.

## Why Playwright, and how it serves the site

- Playwright's web server runs `npx astro build && npx wrangler dev -c tests/wrangler.test.jsonc --port 4173 --ip 127.0.0.1`, so the tests run against the build output with the production `_headers`, `html_handling` and 404 handling. It always builds and starts its own server (`reuseExistingServer: false`), so a run never tests an older build: if port 4173 is already in use the run fails, and you stop the leftover server by its PID.
- jsdom/happy-dom cannot stand in for the browser: the tests depend on the CSP and Trusted Types being enforced, the Service Worker and Cache API, `:user-invalid` and native form validation, the browser's CSS color parsing (`color-mix()` / `getComputedStyle`), canvas pixels and screenshots at a given DPR, the clipboard, forced colors, IME composition events, `field-sizing`, Invoker Commands and live-region announcements. Vitest Browser Mode would still drive the same Chromium through Playwright, without the context-level control (offline, routes, cookies, request log) these tests use.
- `tests/wrangler.test.jsonc` serves the same `dist` as production but routes `/sw.js` (only) through the test Worker `tests/sw-cache-override.mjs`. If the cookie `kozo-test-sw-cache` holds a valid cache name, that Worker rewrites `CACHE_NAME` in the `sw.js` it serves (fetched without conditional headers, served without the ETag, other headers kept), so the tests can simulate a deploy; otherwise it passes the file through.
- With `KOZO_BASE_URL` set, Playwright starts no server and runs against that site (see `docs/hosting.md`).
- Run the unit tests only through `npm run test:unit`: a bare `npx vitest` (or an editor extension) loads `vitest.config.ts`, which runs only the oracle files.

## Helpers

- `tests/helpers/tools.mjs`: `TOOLS` and `PAGE_PATHS` from `src/tools.js`.
- `tests/helpers/page.mjs`: `openApp` (opens a page and records its requests and CSP violations), `getViolations`, and `expectInputNotLeaked` (no marker in any request, the page URL or storage).
- `tests/helpers/service-worker.mjs`: `openControlled` opens the top page, waits for the Service Worker and reloads under its control.
- `tests/helpers/qr.mjs`: QR decoding with jsQR.
- Moving a large amount of data out of a page with `page.evaluate` is slow when it is an array of numbers (it is sent as JSON): send pixels as a base64 string (see `tests/helpers/qr.mjs`).

## Oracles and the gap check

- The `--source` paths of `test:oracles` and the `owns` entries are `src/lib/…`. On `gap` lines the gap check prints mutant ids without the leading `src/` (`lib/json-format.js:M70`), while its `function …` lines and report keys show `src/lib/json-format.js`.
- Keep each oracle test light: the gap check lets a mutant run 100 times the calls of the heaviest unmutated test in its file before cutting it, so one heavy history makes every looping mutant slow.
- `tests/text-diff.oracle.test.ts` does not generate pairs that reach `INLINE_BUDGET`: one such call raises the gap check's per-test work budget so much that every looping mutant takes many minutes.
- `@tanstack/oracles` and its lint plugin are 0.0.x previews: upgrade them deliberately, together, and rerun `npm run test:oracles`. On an upgrade, the block between the `@tanstack/oracles` markers in CLAUDE.md is replaced from the package's template.

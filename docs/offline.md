# Offline (Service Worker)

How the Service Worker is built, serves the site and is updated or retired (moved out of CLAUDE.md). Read it before changing `src/service-worker.js`, `integrations/offline.mjs` or anything that changes which files a page loads.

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

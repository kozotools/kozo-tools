# Hosting, headers and tooling

Details of the deployment, the response headers and the development tooling (moved out of CLAUDE.md). The rules themselves are in CLAUDE.md; this file records how they are implemented and why.

## Response headers

`src/site-policy.js` is the only definition; `integrations/offline.mjs` writes it into `dist/_headers`.

- Pages (`/*`): `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types kozo-sw`.
  - `connect-src 'none'`: the page never fetches.
  - `form-action 'none'`: a form submission can never send input to a server, even if JS fails.
  - `require-trusted-types-for 'script'; trusted-types kozo-sw`: no HTML string sinks; `kozo-sw` is the only policy, used to register the Service Worker.
- `/svg` has `img-src 'self' data:`, only so its preview `<img>` can show the converted Data URL. An SVG loaded as an image runs no scripts and loads nothing (decision by hiz8, 2026-12-09). Every other page keeps `img-src 'self'`. `_headers` first removes the page CSP (`! Content-Security-Policy`) and then adds this one; adding it alone would apply both and still block `data:`.
- `/sw.js` gets its own CSP, `default-src 'none'; connect-src 'self'` (removed and replaced the same way): a header CSP also applies to the worker script, and the page CSP's `connect-src 'none'` would block the precache.
- Every path also gets `Referrer-Policy: no-referrer` and `X-Content-Type-Options: nosniff`.
- `_headers` sets no `Cache-Control`, so every response, hashed files under `/_astro/` included, gets Cloudflare's default `public, max-age=0, must-revalidate`. No long-lived `Cache-Control` on `/_astro/*` (decision by hiz8, 2026-12-16): `_headers` rules match by path, so such a rule would also mark the 404 for a missing hashed file as `immutable`, and a browser could keep that 404 for a year. Do not add one back without solving that; after the first visit the Service Worker serves the files cache-first anyway.
- Known exception, NEL (decision by hiz8, 2026-12-15): on `*.workers.dev` Cloudflare adds `Report-To` and `NEL` response headers (endpoint `a.nel.cloudflare.com`, `success_fraction` 0). A browser that supports NEL reports network failures for the site there (the page URL, referrer, method, status, server IP, error type; never user input). This is accepted for now; it is to be turned off when the site moves to a custom domain (the setting is per zone).

## Cloudflare Workers

- `wrangler.jsonc`: the production Worker `kozo`. No Worker script, only static assets: `assets.directory: "./dist"`, `html_handling: "drop-trailing-slash"`, `not_found_handling: "404-page"`, and `"send_metrics": false` (no wrangler usage metrics). `"dependencies_instrumentation": { "enabled": false }` keeps `wrangler deploy` and `wrangler versions upload` from sending the npm dependency list to Cloudflare, which `send_metrics` does not stop (decision by hiz8, 2026-12-16); `wrangler dev` never collects it, so the test config does not need it. The empty top-level `"previews": {}` block is needed by `npx wrangler preview`.
- URLs: the top page is `/`, each tool `/<slug>`. `/qr.html`, `/qr/`, `/index.html` and `/index` are redirected (307) to `/qr` and `/`, keeping the query. An unknown path gets `src/pages/404.astro` with status 404 and the page CSP. Links inside the site are root paths (`/qr`).
- Workers Builds (Cloudflare's GitHub integration): the production branch is `master`; the build command is `npm ci && npm run build`; Node comes from `.node-version` (24). Other branches run `npx wrangler preview`. Preview URLs look like `<deployment-id>-kozo.hiz.workers.dev` and `<branch>-kozo.hiz.workers.dev` and are public.
- Known difference, preview 404 (decision by hiz8, 2026-12-15): on Workers preview URLs an unknown path returns a bare 404 without the 404 page and without the `_headers` headers, so the privacy tests `an unknown URL gets the 404 page with the page CSP` and `a missing file under /_astro/ gets the 404 page, revalidated, never immutable` fail there. Production serves the 404 page with the page CSP, and every privacy test passes against production. The tests are kept as they are.
- Checking a deployed site: `KOZO_BASE_URL=https://… npx playwright test tests/privacy.spec.mjs` runs the privacy tests against a deployment (it starts no local server). The offline and per-tool specs are for the local `wrangler dev` server only.

## The former GitHub Pages site

`https://kozotools.github.io/kozo-tools/`, published from the branch `gh-pages`, was cut over on 2026-12-16 as §4.9 of `docs/superpowers/specs/2026-12-14-astro-cloudflare-migration-design.md` describes: each of its pages is now only a relocation notice with a link to the new URL, and its `sw.js` is a kill switch. Keep `gh-pages` published until at least 2027-03-16; after that GitHub Pages may be stopped.

## Tooling

- Telemetry: the npm scripts that run `astro` (`dev`, `build`, `preview`, `test:build`) and Playwright's web server set `ASTRO_TELEMETRY_DISABLED=1`; when running `astro` directly, set it by hand. Wrangler's metrics are off through `"send_metrics": false` in `wrangler.jsonc` and `tests/wrangler.test.jsonc`, so a direct `npx wrangler …` call with either config sends no usage metrics; `preview` and Playwright's web server also set `WRANGLER_SEND_METRICS=false` (an explicit `WRANGLER_SEND_METRICS` takes precedence over the config).
- Node `>=22.23.4` (`engines` in `package.json`, required by Astro 7.5.1); CI and Workers Builds use Node 24 (`.node-version`).
- `npm ci` / `npm install` from the lockfile work with npm 10.9, but adding or upgrading Vitest with npm 10.9 crashes (`Cannot read properties of null (reading 'edgesOut')`); use `npx npm@11 install -D -E <pkg>` for that.
- npm 11 and install scripts (decision by hiz8, 2026-12-15): npm 11 blocks dependency install scripts (it warns about `esbuild` and `workerd`). No `allowScripts` is configured, on purpose: the build, `wrangler dev` and the tests work without them.
- With `npm run preview` the Service Worker runs. After a rebuild, reload twice, or enable "Update on reload" or "Bypass for network" in DevTools (Application > Service workers).

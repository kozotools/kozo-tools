# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository. Details that are needed only for some tasks are in `docs/`: `docs/tools.md` (each page, component and tool), `docs/offline.md` (Service Worker), `docs/hosting.md` (headers, Cloudflare, tooling) and `docs/testing.md` (test setup).

## Project Overview

Kozo Tools is a Japanese-language, **local-first** utility site. Every tool runs entirely in the browser: user input is never sent to any server or stored anywhere. There is no backend.

- Astro (static output) builds `dist/`, which Cloudflare Workers serves as static assets (Worker `kozo`, `https://kozo.hiz.workers.dev/`). Only the build output is served.
- A top page (`/`) lists the tools; each tool has one page (`/<slug>`). The tools are registered in `src/tools.js` (`slug`, `name`, `description`, in top-page order). Tool names have no "KOZO": abbreviations in capitals, other words with a capital first letter (decision by hiz8, 2026-12-13).
- The branch `gh-pages` holds the former GitHub Pages site (relocation notices and a Service Worker kill switch; keep it published until at least 2027-03-16). `gh-pages` and `master` are separate sites: never merge one into the other.
- Baseline target: Baseline Widely available. Newer features (e.g. Trusted Types) only as progressive enhancement: the site must keep working where they are unsupported.

## Privacy rules (do not break)

- **No cross-origin requests at all**: no CDN, web fonts, analytics or APIs. A library comes from npm, pinned to an exact version, and is bundled by the build; its license text ships with the site (`LICENSE_COPIES` in `integrations/offline.mjs`). Cloudflare features that inject scripts or beacons (Web Analytics and the like) stay off.
- **Never store or transmit input**: no localStorage/sessionStorage/IndexedDB/cookies, no input in URLs (query or fragment) or history. Form controls have `autocomplete="off"` and no `name`.
- The CSP is an HTTP header defined only in `src/site-policy.js`; the build writes it into `dist/_headers`. Pages carry no CSP `<meta>`. Pages get `connect-src 'none'`, `form-action 'none'` and `require-trusted-types-for 'script'`; only `/svg` (`img-src data:` for its preview) and `/sw.js` differ (see `docs/hosting.md`).
- Trusted Types: no HTML string sinks (`innerHTML`, `document.write`, ...); build DOM with `createElement`/`textContent`. `kozo-sw` is the only policy, used to register the Service Worker.
- No inline `<script>`, `<style>`, `style=` or `on*=` attributes in the output (`astro.config.mjs` keeps Astro from inlining; a build test checks every page). Set styles from scripts only through the CSSOM.
- No long-lived `Cache-Control` on `/_astro/*` (decision by hiz8, 2026-12-16; see `docs/hosting.md`).
- `astro dev` runs without a CSP. The CSP, the headers and offline use are tested only against the build output (`wrangler dev`).
- Known exception: Cloudflare's NEL reports on `*.workers.dev` (decision by hiz8, 2026-12-15; see `docs/hosting.md`).

## Design

Follow the Kozo Tools design system (adopted by hiz8, 2026-12-13): simple, minimal pages with as little explanatory text as possible; show a control only when it is needed.

- Light theme only (`color-scheme: light`).
- No execute buttons: results follow the input, and empty input shows nothing (no error).
- Results are announced through a visually hidden `role="status"` only on commit (`change`), 500 ms later; any `input` cancels it (`src/scripts/announce.js`).
- Each tool page has a header with a "Kozo Tools" link to the top page and the tool name as `h1`; there is no navigation between tools. Only the top page's footer has the privacy line.
- Use the design tokens in `src/styles/site.css` (custom properties), never literal values. Main controls are `--size-control` high, secondary ones `--size-control-s`. Operable controls have a 1px `--border` outline; read-only results have no border and the `--surface-result` fill.
- Errors follow `:user-invalid` and are mirrored to `aria-invalid`/`aria-describedby` (`src/scripts/field-feedback.js`). Pass/fail and changes never rely on color alone.

## Architecture

| Path | Role |
|---|---|
| `astro.config.mjs` | Astro config (`output: 'static'`, `build.format: 'file'` so `qr.astro` → `/qr`, no inlining); registers `integrations/offline.mjs` |
| `wrangler.jsonc` | Production Worker `kozo` (static assets only) |
| `integrations/offline.mjs` | At `astro:build:done`: writes `dist/_headers` and `dist/sw.js`, copies license texts (logic exported as pure functions) |
| `src/site-policy.js` | CSP and response headers (the only definition) |
| `src/tools.js` | `TOOLS`, the tool registry. The top page and the tests' page lists come from it |
| `src/service-worker.js` | Service Worker template (`docs/offline.md`) |
| `src/layouts/Shell.astro` | `<head>`, header and footer of every page |
| `src/components/*.astro` | Markup repeated in two or more tools (`CopyButton`, `Segmented`) |
| `src/pages/*.astro` | `index.astro`, `404.astro` and one `<slug>.astro` per tool |
| `src/scripts/*.js` | Each page's UI script and the shared UI helpers |
| `src/lib/*.js` | DOM-free computation modules (owned by the oracles) |
| `src/styles/site.css` | The design system (layers `reset, base, components, tools`; no `@layer tools` block) |
| `src/styles/tools/<slug>.css` | One tool's own rules, in `@layer tools` |

- A page loads its script with `<script>import '../scripts/<slug>.js';</script>`. Use a `<script>` without attributes: Astro then bundles it into a hashed module under `/_astro/` (`is:inline` would leave an inline script).
- Keep each tool's computation in a DOM-free module in `src/lib/`, with pure exported functions and injectable randomness, so it can be unit-tested in Node and owned by an oracle.
- Every file a page references must be a hashed file under `/_astro/` (`public/` stays empty): the Service Worker relies on it to keep versions apart (`docs/offline.md`).
- Every page script imports `./sw-register.js`. The Service Worker and its precache list are generated by the build; nothing is maintained by hand.

## Adding a tool

1. `src/pages/<slug>.astro`: the tool's `<main>` inside `<Shell title="<Name>">`, using the components where they fit, and its `<script>`.
2. `src/scripts/<slug>.js` (importing `./sw-register.js`), and, if the tool computes something, a DOM-free module in `src/lib/`.
3. `src/styles/tools/<slug>.css`, only if the tool has rules of its own (starting with the `@layer reset, base, components, tools;` line, rules in `@layer tools`), imported by the page.
4. One entry in `src/tools.js`. The top page and the generic privacy and offline tests follow from it.
5. Tests: `tests/<slug>.spec.mjs`, unit tests in `tests/unit/` for the computation module, and the fixed tool list in `tests/build/output.test.mjs` (`every tool is registered`). If you write an oracle for the module, add it to `--source` in `test:oracles`.
6. Describe the tool in `docs/tools.md`.

## Development and tests

```bash
npm ci && npx playwright install chromium
npm run dev             # astro dev: quick UI work only (no CSP, no Service Worker)
npm run build           # astro build → dist/ (with dist/_headers and dist/sw.js)
npm run preview         # build, then wrangler dev with wrangler.jsonc (the production setup, local)
npm test                # test:unit, then test:build, then test:e2e (extra args go to Playwright)
npm run test:unit       # Vitest, Node only (tests/unit/*.test.mjs)
npm run test:build      # astro build, then Vitest over dist/ (tests/build/*.test.mjs)
npm run test:e2e        # Playwright, Chromium, against the build served by wrangler dev (tests/*.spec.mjs)
npm run test:oracles    # oracles + gap check over src/lib (a few minutes; not run in CI)
npm run lint:oracles    # lint for the oracle files (and the probe form in src/)
```

- Put a test in the cheapest place that can check it: Node unit tests for `src/lib` and the integration's pure functions, build tests for `dist/`, Playwright only for what needs a real browser (CSP, Service Worker, clipboard, layout-dependent behaviour, announcements). Generic per-page checks (headers, CSP, autocomplete, the header) live in `tests/privacy.spec.mjs` and `tests/offline.spec.mjs` and loop over `src/tools.js`.
- Test behaviour, not looks: do not assert positions, sizes or style values that change with fonts or tokens.
- CI (`.github/workflows/test.yml`) runs `npm test` on pull requests and pushes to `master`.
- Dependencies are pinned to exact versions (`-E`). Telemetry stays off (`ASTRO_TELEMETRY_DISABLED=1`, `"send_metrics": false`; see `docs/hosting.md`). Never commit `dist/`, `.wrangler/` or `.astro/`.
- Cloudflare login, manual deploys and dashboard settings are done by hiz8 locally, not in a coding session.

### Oracles: scope (decision by hiz8 (GitHub hiz8), 2026-12-08)

- Oracles (`tests/*.oracle.test.ts`) cover only the DOM-free computation modules in `src/lib/` (`unix-time.js` has none yet). The UI, privacy, offline use and anything that needs a browser stay in Playwright.
- The oracle files are TypeScript only for the tests: the site stays plain JavaScript and there is no `tsc` run. `vitest.config.ts` includes only them.
- More on the gap check in `docs/testing.md`.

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

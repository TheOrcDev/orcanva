# 05. be empirical. prove it with numbers

Status: in progress (slice 1: numeric gates on the production build, PR #17; slice 2: coverage floors)

Fit: good (Orcanva has 975 unit tests, yet 0 CI test/lint/typecheck gates, 0 coverage reporting, 0 bundle/perf budgets, and 0 seeded-fault gate verifications)

## Measured baseline

- Metric:
  - CI workflows running tests, lint, or typecheck: **0** (`.github/workflows/docker.yml` only builds Docker images).
  - Code coverage reporting: **0%** measured (`@vitest/coverage-v8` not installed; no coverage script in `package.json`).
  - Automated numeric threshold gates (bundle size budget, test duration budget, template/catalog integrity budget, export validity gate, SEO/metadata completeness gate): **0**.
  - Seeded-fault gate proofs (gates proven to fail when a known fault is injected): **0**.
  - Current measured reference numbers to anchor thresholds:
    - `vitest run`: 104 files, 975 tests, `1.465s` wall.
    - `ultracite check`: 0 errors, 0 warnings, `1.369s` wall.
    - `typecheck`: 0 errors, `6.260s` wall.
    - `next build`: 46 static pages, 55 client JS chunks totaling `3,271.5 KB`, max single chunk `627.2 KB`, 3 CSS chunks totaling `185.0 KB`.
  - Live runtime SLOs (canvas FPS, live-query sync latency, production error rates): **not measurable** here (no `.env.local`, no Postgres/Neon Realtime/R2 credentials, no browser harness). What would make it measurable: `.env.local` + staging/local DB & storage + Playwright performance trace suite.
- Value: **0** CI quality gates, **0** coverage reports, **0** numeric threshold gates, **0** seeded-fault proofs.
- Command or tool that produced it:
  - `ls -la .github/workflows/`
  - Read `package.json` and `vitest.config.ts`
  - Actual runs of `vitest run`, `ultracite check`, `next typegen && tsc --noEmit`, `next build`, and `.next/static/chunks` byte count
- Machine and input: Linux `7.3.6-17-omarchy` x86_64, clean checkout at `4861ae4`.
- Date measured: 2026-12-14
- Re-measured before slice 1 (2026-12-15, `main` at `7c93105`):
  - CI workflows running tests, lint or typecheck: **1** (`ci.yml`, added by plan 03: `pnpm lint`, `pnpm typecheck`, `pnpm test`), plus the review gate. None of them builds the app or checks a number against a limit.
  - Coverage reporting: still **0** (`@vitest/coverage-v8` not installed).
  - Numeric threshold gates on the build: **0**. Seeded-fault proofs of a gate: **0**.
  - Data gates that already exist, not counted as new: `lib/templates/templates.test.ts` (every template migrates, uses catalog fonts, stays under the element size limit, has its preview and image files) and `lib/graphics/catalog-data.test.ts` (every graphics row has a shard that parses). The plan's step 3 template and shard checks are already covered by these.
  - Build output (`next build`, same machine): 56 client JS chunks, **3,809,679 bytes raw / 1,188,904 gzipped**; largest chunk 642,254 raw / **186,816 gzipped**; 20 prerendered HTML pages, 18 of them in the sitemap. The sitemap page that loads the most JS up front is `/youtube-thumbnail-preview`: **386,687 bytes gzipped**. Every marketing page loads 362,783–386,687 bytes gzipped up front.
  - Note: on this machine `next build` ends with the untrusted Next.js "SecurityFatalError" notice and exit code 1 after the route table is printed; the output is complete and nothing was upgraded. CI's Docker build runs `pnpm build` without that notice.

## Delusional target

The prompt taken literally (100x, half, every, zero):

Replace **every** informal quality claim ("it's fast", "exports work", "templates are valid", "SEO pages are complete", "bundles stay small", "tests cover core logic") with an automated numeric measurement and a hard failing threshold, verified by seeding known faults.

Where the target is real, and where it is not (one or two lines):

Adding empirical, fault-seeded gates for build/bundle budgets, test coverage, template/catalog/document invariants, SEO/sitemap completeness, and export validity is **100% real** right now. Runtime browser FPS, WebGL visual fidelity, and DB query latency gates require `.env.local` + Playwright + test DB and cannot be enforced until those exist.

## Likely real gain

- **Estimated:** 6–8 automated, fast (<15s total) empirical gates wired into `pnpm verify` and GitHub Actions CI, each calibrated from real baseline numbers and proven to catch a seeded fault — immediately exposing how many existing templates, modules, or routes pass vs fail each new gate.

## Steps

1. **Inventory every implicit claim in `README.md`, `DEVELOPMENT.md`, and `next.config.ts`.** Map each claim to a measurable metric and data-driven threshold (e.g., "every template instantiates cleanly and passes `elementData` schema", "every landing link in `lib/seo/landing-links.ts` is in `sitemap.xml` and prerendered with canonical + JSON-LD", "PDF/ZIP exports pass strict binary structure checks", "client JS total and max chunk stay within measured budget", "pure `lib/` line/branch coverage stays above measured floor").
2. **Measure line/branch coverage on `lib/` and `hooks/` (without modifying thresholds to hide gaps).** Add a coverage run (requires owner approval if adding `@vitest/coverage-v8` devDep — or use Node's built-in `NODE_V8_COVERAGE` with a tiny zero-dependency reporter script so zero deps are added!). Report exact per-directory coverage numbers across all `lib/` modules and list every module below the gate.
3. **Add a real-build empirical gate script (`scripts/check-gates.ts`).** Run against the real `.next` production build output (not mocks) to check:
   - Client JS total size (`<= 3,400 KB`) and max single chunk (`<= 650 KB`), plus zero AI/ONNX chunks referenced by marketing prerendered HTML.
   - All 46 prerendered pages contain valid `<title>`, canonical `<link>`, and (for marketing pages) parseable `application/ld+json`.
   - Every template in `lib/templates/data/` instantiates and validates against `elementData` with zero warnings and every referenced `/template-files/images/*` file exists on disk.
   - Every shard referenced by `public/graphics/*/index.json` exists on disk and parses against `shardSchema`.
4. **Seed a known fault for every gate and prove each gate fails.** On a temporary commit (reverted after capturing logs), break one item per gate (oversized chunk, missing JSON-LD, broken template asset, uncovered branch drop) and record the exact failing output.
5. **Wire `pnpm verify` into `.github/workflows/ci.yml`.** Report exact measured numbers, thresholds, and how many existing cases failed each new gate before any fixes.

## Risks and guardrails

- Risk: Thresholds chosen arbitrarily instead of from measured data; tuning thresholds upward to hide real failures; testing mocks instead of the real `.next` build output; adding unwanted dependencies without approval (avoid by using Node's native `NODE_V8_COVERAGE` if zero-dep is preferred).
- Guardrail (from `references/05-be-empirical.md`):
  - Every gate MUST be proven able to fail by seeding a known fault and saving the failing output.
  - Thresholds come from measured baseline data, never taste.
  - Report the measured number, the threshold, and the exact count of failing cases together.
  - Run against the real production build and real repo data (`lib/templates/data/`, `public/graphics/`), not mocks.
  - Never loosen a threshold to make existing failures disappear.
- Rollback: Gates live in `scripts/` and `.github/workflows/ci.yml`; reverting removes them cleanly with zero impact on app runtime.

## Effort

**M** — Writing the real-build empirical gate script, Node V8 coverage measurement, seeded-fault proofs, and CI wiring is straightforward and cleanly scoped.

## Proof to show when done

- Before: `0` CI quality gates, `0` measured coverage numbers, `0` numeric budgets, `0` seeded-fault proofs.
- After: Full empirical scorecard table (metric, measured value, threshold, pass/fail count across all templates/pages/chunks/modules) + saved seeded-fault failure logs proving every gate catches real breaks.
- Test that fails on the old code: Seeded-fault verification logs + unit tests for the gate evaluators failing on broken fixtures and passing on valid ones.
- Reviewer (different model) and findings: Opposite model family (Claude Opus 5.5 ↔ Gemini 4 Neon) independently re-runs every gate and at least one seeded fault to confirm nothing is faked or loosened.

## Ledger

### Slice 1: numeric gates on the production build

`pnpm build && pnpm build:check` (`scripts/check-build.ts`, evaluators in `lib/quality/build-gates.ts`, limits in `scripts/build-gates.json`), and a new CI job, **Build gates**, that builds the app and runs it on every pull request and on `main`. It writes the scorecard to the job summary. No dependencies added.

Each size limit is the value measured at `7c93105` plus 5%, rounded up to the next 1,024 bytes; a unit test fails if a limit in `build-gates.json` doesn't follow that rule from its measured value, so a limit can't be raised without a new measurement. The page gates have no tolerance: every sitemap page must pass.

Scorecard on `main` at `7c93105` (the same build twice gave the same sizes):

| Gate | Measured | Threshold | Cases failing |
| --- | --- | --- | --- |
| Sitemap pages on the production origin, prerendered, canonical = their URL | 18 / 18 pages | 0 failing | 0 of 18 |
| Title and description of its own (not the site default), each unique; og:image an image the build made, on the production origin (pages may share one: `/`, `/sponsors` and `/contributors` use the site's) | 18 pages | 0 failing | 0 of 18 |
| JSON-LD on every sitemap page, all parsing | 16 / 18 pages | 0 failing; 2 listed exceptions (`/contributors`, `/sponsors`) | 0 of 18 |
| Client JS, gzipped, all chunks | 1,188,904 bytes (56 chunks) | ≤ 1,249,280 | 0 |
| Largest client chunk, gzipped | 186,816 bytes | ≤ 196,608 | 0 |
| Most JS a sitemap page loads up front, gzipped | 386,687 bytes (`/youtube-thumbnail-preview`) | ≤ 406,528 | 0 of 18 |

No existing case fails a gate, so no threshold was set around a failure. The two JSON-LD exceptions are pages that never had JSON-LD (sponsors and contributors aren't landing pages); they are listed in `build-gates.json`, not hidden.

Seeded faults, each made in the source, built with `next build` and checked (then reverted):

| Fault | Gate that failed | Output |
| --- | --- | --- |
| `/magic-eraser` canonical set to `/magic-eraser-old` | Sitemap pages | `/magic-eraser: canonical is "https://www.orcanva.app/magic-eraser-old", not https://www.orcanva.app/magic-eraser` |
| `/canva-alternative` made `force-dynamic` | Sitemap pages | `/canva-alternative: no prerendered page` |
| `/magic-eraser` description removed | Metadata | `/magic-eraser: no description of its own` |
| `/magic-eraser` title removed | Metadata | `/magic-eraser: no title of its own` |
| `/magic-eraser` JSON-LD removed | JSON-LD | `/magic-eraser: no JSON-LD` |
| 100 KB of incompressible text in `nav-account.tsx` (every page) | Client JS total, page first load | `56 chunks: 1233.5 KB, over the 1220.0 KB limit`; `/youtube-thumbnail-preview: 451.6 KB, over the 397.0 KB limit` |

The description fault first **passed**: a page that sets no description inherits the site's default, so "has a description" was true. The gate now rejects the site's default title or description (read from the build's own not-found page) on any sitemap page, and the fault fails it. This is why every gate gets a seeded fault.

After Neon's review of PR #17 (PASS, 3 minor), each gate that could pass without checking was tightened, with a seeded fault built for real that the old gate (`143447e`) passed and the new one fails:

| Finding | Fault | Old gate | New gate |
| --- | --- | --- | --- |
| F1: og:image origin dropped, any route counted | `/magic-eraser` og:image `http://localhost:3000/magic-eraser` | pass | `og:image http://localhost:3000/magic-eraser is not on https://www.orcanva.app` |
| F1 | `/magic-eraser` og:image `https://www.orcanva.app/magic-eraser` (the page, not an image) | pass | `is not an image the build made` (an image is a prerendered route whose headers say `image/*`) |
| F3: empty defaults weakened "of its own" | `_not-found.html` removed from the build | pass | `the site's default title and description couldn't be read` |
| F3: unseen chunks counted as 0 bytes | `assetPrefix: "https://cdn.example.com"` in `next.config.ts` | pass | all 18 pages: `loads no client chunk the checker can see` |

F2 was wording: gate 2 said og:image was unique, which it isn't checked for (and `/`, `/sponsors` and `/contributors` share the site's image on purpose). The gate's name and the row above now say what it checks. Sitemap URLs must also be on the production origin (`origin` in `build-gates.json`).

### Slice 2: coverage floors for `lib/`

The owner approved `@vitest/coverage-v8` as a dev dependency. It is pinned to `5.0.5`, the exact Vitest version, and installed with the same pnpm as CI (11.28.9). For this one install, a 14-day minimum release age was used, so the two transitive packages that were newer than two weeks resolved to older versions that still satisfy the ranges (`ast-v8-to-istanbul@1.0.8`, `tinyrainbow@3.2.0`). The lockfile adds 7 packages and changes no existing version.

`pnpm test:coverage && pnpm coverage:check` (`scripts/check-coverage.ts`, evaluator in `lib/quality/coverage-gates.ts`, floors in `scripts/coverage-floors.json`) replaces `pnpm test` in CI's first job and writes the per-directory table to the job summary. Coverage covers `lib/**/*.{ts,tsx}` (not `lib/testing/`, the test helpers).

Each floor is the measured percent rounded down to a whole percent, for lines and branches, for `lib/` overall and for each of its 37 directories. A unit test fails if a floor doesn't follow that rule from its measured value. A directory with no floor fails the gate, and so does a floor whose directory is gone, so no directory is silently ungated.

Measured (on this branch, `2132d0d` plus slice 2): `lib/` **67.5% lines (6,497 / 9,625), 64.05% branches (3,366 / 5,255)**; 222 files, **69 of them run by no test**. Lowest directories: `lib/actions` 0% (8 server-action files), `lib/realtime` 0%, `lib/ai` 4.66%, `lib/db` 5.74%, `lib/upload` 14.29%, `lib/image-filters` 23.39%, `lib/photo-effects` 33.45%. Highest: `lib/document` 97.71%, `lib/review` 98.47%, `lib/assets`, `lib/sharing`, `lib/upscale` 100%. Most of the 0% files need a database, a browser or a model download, which the Node test runner doesn't have. The full table is in the CI job summary.

Every directory meets its floor, which was set from this same run. The gate's job is to stop it falling.

Seeded faults, each run with `vitest run --coverage` and `pnpm coverage:check`:

| Fault | Overall floor | Directory floor |
| --- | --- | --- |
| `lib/sharing/invite.test.ts` deleted (a small directory) | pass (67.37%) | **fail**: `lib/sharing: lines 0%, under the 100% floor` |
| `lib/review/meta.test.ts` deleted | fail (65.5%) | fail: `lib/review: lines 0%, under the 98% floor` |
| An untested module in `lib/editor` (40 small functions) | fail (66.4%) | fail: `lib/editor: lines 75.94%, under the 81% floor` |
| A new directory `lib/seeded/` with no test | pass | **fail**: `lib/seeded: no floor yet` |
| No coverage report | fail: `No coverage report ... run pnpm test:coverage first` |  |
| `lib/collab/positions.oracle.test.ts` deleted | pass (67.49%) | **pass** |

The last row is a limit, not a bug in the gate. Other tests also run the lines that plan 07's oracle checks, so line coverage hardly moves when the oracle goes. Coverage measures which lines run, not how hard they are checked. Plan 07's seeded breaks are what show that.

Not yet covered: export validity (PDF/ZIP), and runtime numbers that need `.env.local` (canvas FPS, sync latency).

## Result (fill in after the run)

- After value:
- Real gain vs target:
- Why the gap:
- Review findings closed:
- Follow-ups:

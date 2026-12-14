# 05. be empirical. prove it with numbers

Status: planned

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

## Result (fill in after the run)

- After value:
- Real gain vs target:
- Why the gap:
- Review findings closed:
- Follow-ups:

# 01. make this 100x faster

Status: planned

Fit: partial (build, tests, bundle size, and pure-JS hot paths are measurable locally; runtime canvas FPS, WebGL, AI inference, and DB latency need `.env.local` + live services)

## Measured baseline

- Metric:
  - Test suite wall time (`vitest run`, 104 files / 975 tests): **1.465s** (`1.19s` internal: transform 57%, import 34%, tests 6%, worker 2%; 104 isolated workers at ~115ms each; slowest file `lib/graphics/catalog-data.test.ts` at `219ms`, `lib/editor/magic-resize.test.ts` at `108ms`, `lib/webmcp/tools.test.ts` at `96ms`).
  - Typecheck wall time (`next typegen && tsc --noEmit`): **6.260s**.
  - Lint & format wall time (`ultracite check`): **1.369s** (259ms fmt + 814ms lint).
  - Production build wall time (`next build`): **9.571s** (compile `807ms`, TypeScript `5.6s`, page data `969ms`, 46 static pages `948ms`, finalize `122ms`; halted after finalization on Next.js `SecurityFatalError` notice).
  - Client production JS bundle (`.next/static/chunks/**/*.js`): **55 files, 3,271.5 KB (3.19 MB)** total; largest chunks: `244_jpvml5ckj.js` (`627.2 KB`), `3jx7032r1b7ml.js` (`535.2 KB`, `@huggingface/transformers`/ONNX), `3_525jkdbidjy.js` (`224.3 KB`), `31ffpsznlene8.js` (`216.2 KB`, Konva). CSS chunks: 3 files, `185.0 KB`.
  - Runtime canvas drag FPS, WebGL filter/photo-effect frame time, in-browser AI inference latency, and `/api/designs/[id]/changes` DB save latency: **not measurable**.
    - What would make it measurable: a local `.env.local` pointing to a test Neon/Postgres database and R2/MinIO bucket (so `/design/[id]` boots with real data), plus a headless Chromium/Playwright trace script running a 500-element, 10-page fixture design.
- Value: See per-metric list above (single scan run; step 1 records 5-run median and spread before any edit).
- Command or tool that produced it:
  - `time ./node_modules/.bin/vitest run`
  - `time bash -c './node_modules/.bin/next typegen && ./node_modules/.bin/tsc --noEmit'`
  - `time ./node_modules/.bin/ultracite check`
  - `time ./node_modules/.bin/next build`
  - Python `os.path.getsize` scan over `.next/static/chunks/**/*.js` and `**/*.css`
- Machine and input: Linux `7.3.6-17-omarchy` x86_64, AMD Ryzen 9 9950X (16c/32t), 60 GiB RAM, Node `v26.14.0`, pnpm `11.0.9`, clean checkout at `4861ae4`.
- Date measured: 2026-12-14

## Delusional target

The prompt taken literally (100x, half, every, zero):

Make every developer and user-facing metric **100x faster** (tests `~15 ms`, typecheck `~63 ms`, build `~96 ms`, client JS `~33 KB`, and 100x faster hot pure-JS operations and editor interactions).

Where the target is real, and where it is not (one or two lines):

100x is **not real** for Next.js Turbopack builds (compilation is already `807 ms`), TypeScript full type-checking (`5.6s`), or Vitest startup (`1.19s`). Multi-x gains (**2x–10x**) are realistic on specific CPU-bound pure-JS hot paths (`lib/graphics/search.ts`, `lib/editor/magic-resize.ts`, `lib/export/zip.ts` CRC-32, `lib/document/schema.ts` validation on 500-element saves), **1.5x–3x** on Vitest execution, and **20%–40%** reduction on initial editor JS chunks.

## Likely real gain

- **Estimated:**
  - `vitest run`: ~1.5x–2.5x faster (down from `1.47s` to `~0.6s–0.9s` by tuning worker isolation and slowest fixtures).
  - Pure-JS hot paths (500-element `magicResize`, 10k-row `graphics/search`, 20 MB `zip` CRC-32, 500-element `changesPayload` + `elementData` validation): ~2x–10x on the worst bottlenecks once profiled.
  - Client JS chunks loaded on `/design/[id]` and landing pages: ~20%–40% smaller initial payload by verifying dynamic imports keep PDF/ZIP/AI/Konva strictly out of non-editor routes.
  - Runtime canvas FPS / DB latency: unmeasured until `.env.local` + Playwright harness exist.

## Steps

1. **Establish 5-run medians & add reproducible pure-JS microbenchmarks.** Run `vitest run`, `typecheck`, `lint`, and `next build` 5 times each for median/spread; add a standalone Vitest bench script (under `scripts/` or `*.bench.ts`) exercising realistic max-scale inputs (`MAX_ELEMENTS = 500` document validation, `magicResize`, `graphics/search` against `public/graphics/*/index.json`, `zip.ts` `crc32` on 10 MB buffer, `table/ops.ts` batch). Verify benchmark runs deterministically.
2. **Profile and optimize `vitest` test runtime.** Inspect why transform (57%) and import (34%) dominate `vitest run`; benchmark `isolate: false` (or `pool: "threads"`) and fix any cross-test state leaks so all 975 tests pass identically in random order. Verify with `vitest run --sequence.shuffle`.
3. **Profile and optimize the top 2–3 pure-JS bottlenecks.** Run `node --cpu-prof` on the microbenchmarks from step 1; eliminate hot allocations, repeated `JSON.stringify`/schema recompilations, or redundant scans in the top hotspots (`lib/graphics/search.ts`, `lib/editor/magic-resize.ts`, `lib/export/zip.ts`, `lib/collab/changeset.ts`). Verify byte-identical outputs against golden snapshots and all unit tests green.
4. **Audit Next.js client bundle splits.** Inspect `.next/static/chunks` imports for `244_jpvml5ckj.js` (`627 KB`) and `3jx7032r1b7ml.js` (`535 KB`) to confirm `@huggingface/transformers`, `konva`, `pdf.ts`, and `zip.ts` never leak into marketing/studio initial bundles; lazily import any heavy editor dialogs/panels that load eagerly. Re-run `next build` and compare per-route chunk totals.
5. **Re-measure every metric with identical commands and write the gap report.** Compare 5-run medians before and after; state plainly where real gain fell short of 100x and document the exact Playwright + `.env.local` recipe needed for runtime canvas/DB profiling.

## Risks and guardrails

- Risk: Disabling Vitest isolation can hide shared module-level state leaks between test files; micro-optimizing pure-JS functions can subtly alter layout math or CRC/PDF bytes; aggressive code-splitting can cause client waterfalls or hydration mismatches.
- Guardrail (from `references/01-make-it-100x-faster.md`):
  - Same input, same machine, same command before and after (5-run median + spread).
  - Never claim a gain on a metric that was not re-measured.
  - Report the gain per metric; do not extrapolate one hot path to the whole app.
  - Do not trade correctness for speed: all tests stay green and outputs stay identical.
  - Do not remove a feature to make a number look better.
- Rollback: One commit per optimization target so any regression in tests, bundle, or behavior reverts cleanly via `git revert <sha>`.

## Effort

**M** — Profiling pure-JS hot paths and tuning Vitest/bundle splits is bounded and self-contained, but getting clean 5-run medians, proving byte-identical output, and isolating chunk boundaries takes careful iteration.

## Proof to show when done

- Before: 5-run medians for `vitest run`, `typecheck`, `next build`, `.next/static/chunks` size table, and pure-JS benchmark timings (`ms/op`).
- After: Exact same commands on the same machine showing per-metric speedup vs the 100x target.
- Test that fails on the old code: Regression tests for any state-isolation bug fixed and a performance/correctness parity test ensuring optimized hot paths produce identical output to reference fixtures (plus bundle-leak check failing if heavy editor libs enter marketing chunks).
- Reviewer (different model) and findings: If Gemini 4 Neon writes the code, Claude Opus 5.5 reviews commits, plan, and raw benchmark outputs (and vice versa), re-running commands independently and issuing a numbered PASS / NOT PASS verdict.

## Result (fill in after the run)

- After value:
- Real gain vs target:
- Why the gap:
- Review findings closed:
- Follow-ups:

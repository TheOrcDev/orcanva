# 01. make this 100x faster

Status: done (slice 1: magic resize's grouping, PR #25; slice 2: CRC-32 for ZIP export, PR #26; closing audit and Result, this PR)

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

## Ledger

### Step 1: the baseline, re-measured

At `fe93207` (then the latest `main`), on the machine above. The plan's own numbers are from `4861ae4`, one run each.

| Command | Plan (`4861ae4`, 1 run) | `fe93207`, median of 5 | spread |
| --- | --- | --- | --- |
| `vitest run` | 1.465 s | **1.790 s** | 1.733–1.894 s |
| `next typegen && tsc --noEmit` | 6.260 s | **2.460 s** | 2.096–2.689 s |
| `ultracite check` | 1.369 s | **1.864 s** | 1.854–2.054 s |
| `next build` (every stage passed) | 9.571 s | **6.268 s** | 5.554–8.607 s |

The suite has grown since (104 → 131 test files). Typecheck and build are faster than the plan's single runs, most likely from warm caches (`tsconfig.tsbuildinfo`, `.next/cache`); the medians are what later slices compare with.

**What a user waits on.** `node --import tsx scripts/bench-hot-paths.ts` times the pure-JS paths at the largest input the app allows (500 elements, the whole graphics catalog of 7,812 graphics, a 20 MB ZIP entry): warm-up, then the median of its runs. On `main`:

| Path                                                 | ms per call |
| ---------------------------------------------------- | ----------- |
| A store edit, 500 elements (one drag step)           | 0.13        |
| Document schema parse, 500 elements                  | 0.33        |
| **Magic resize, 500 photos and shapes**              | **169–178** |
| **Magic resize, 500 elements, a third text**         | **133–138** |
| `prepareSearch`, whole catalog (once per panel open) | 10–14       |
| `searchGraphics`, any query                          | 0.8–1.2     |
| **CRC-32, 20 MB** (ZIP export)                       | **123–155** |

Everything a drag or a keystroke does is well under a frame. Two paths aren't: magic resize and CRC-32. Run to run, a single bench differs by up to about 30% with no code change (CRC-32 155 then 123 ms), so a gain is claimed only from repeated runs on both sides.

### Slice 1: magic resize's grouping

Magic resize runs on every page, synchronously, when a design is resized (`lib/editor/resize-design.ts`), and once per ticked size for the dialog's previews (`hooks/use-resize-previews.ts`).

**Why it was slow.** Timed by function, `linkedSets` took 267 of 268 ms of a 500-element resize. It groups what moves together with a union-find whose lookups never shortened the chains they walked. Linking each item under the root of the next made long chains, and every pair walked them again, so the time grew with the cube of the element count: 0.8, 3.2, 32 and 259 ms for 62, 124, 250 and 500 elements (one sweep, mean of 10). It also rebuilt each set's array for every item added.

**Fix.** `linkedSets` moved to `lib/editor/linked-sets.ts`. Each lookup now points every index it passes straight at the root (path compression), and items are pushed onto their set. Grouping is the same whichever way trees are linked, and sets keep the order of their first item, so the output can't change. Checked: 180 resizes (all 28 templates and 8 generated designs, with and without text, to 5 sizes) hash identically on `main` and here.

**Before / after** (`scripts/bench-hot-paths.ts`, two runs each side):

| Magic resize, 500 elements | `main` | this branch | faster |
| --- | --- | --- | --- |
| Photos and shapes | 169.1 / 178.0 ms | 3.31 / 3.18 ms | **about 53×** |
| A third of them text | 132.8 / 137.9 ms | 4.30 / 4.23 ms | **about 31×** |

**One layout, three harnesses.** The 259 ms above and the 169–178 ms in this table are the same 500-element layout (photos at `(37i, 53i)`, shapes at `(41i, 29i)`, wrapped to the page), timed by different scripts in different processes. `scripts/sweep-resize.ts` gets 200–211 ms for it, whether it takes the mean or the median. So on `main` that one layout costs **169–259 ms** depending on the harness and what the process ran before; the fix costs 2.4–3.3 ms in all three.

**Who gains: dense designs, not typical ones.** The 28 templates have 3 to 15 elements (median 7), and there magic resize was already about 0.02 ms. `scripts/sweep-resize.ts` (median per size, same layout):

| Elements                  | `main`   | this branch | faster |
| ------------------------- | -------- | ----------- | ------ |
| 7 (a typical template)    | 0.021 ms | 0.020 ms    | 1.0×   |
| 15 (the largest template) | 0.022 ms | 0.021 ms    | 1.1×   |
| 50                        | 0.28 ms  | 0.093 ms    | 3.0×   |
| 100                       | 1.8 ms   | 0.20 ms     | 9.3×   |
| 250                       | 27 ms    | 0.89 ms     | 31×    |
| 500 (the limit)           | 211 ms   | 3.1 ms      | 68×    |

Neon's re-measurement, on its own layout, found the same shape: 0.9× at 15, 1.3× at 50, 2.4× at 100, 21.7× at 250 and 45.9× at 500. Typical designs don't get faster. What the fix does is remove the stall on dense ones: from about 100 elements up, and above a frame (16 ms) from about 200, each page and each preview no longer freezes the tab for a tenth to a quarter of a second.

`vitest run` (median of 5): 1.746 s after, 1.790 s before, inside the spread: the new test doesn't slow the suite measurably.

**Test that fails on `main`.** `lib/editor/linked-sets.test.ts` → `groups a long chain about as fast as a star of the same size`. It times 1,000 items linked in a chain against 1,000 linked to the first one, taking turns for 3 rounds and keeping each shape's quickest run. Both are one comparison per pair, so they should cost about the same. Here the chain takes 0.8 to 1.4 times the star's time (1.0 under coverage); on `main`'s `linkedSets` it takes 25 to 35 times and the test fails (limit 6, 34.8 on the last run). Timing one shape against the other keeps it steady on a slow machine and under coverage, which slow both alike. It costs about 0.6 s under coverage. A first version used a fixed one-second budget for 3,000 items: it took 665 ms under coverage alone and failed in the full parallel run, so it was replaced.

Guards, passing on both: sets keep the order of their first item; links join through items in between, whichever way they point; the sets match a breadth-first search on 8 seeded random graphs.

After Neon's review of PR #25 (PASS, 2 minor), both were fixed in the same PR:

- **F1:** the timing test ran each shape twice back to back, at 1,500 items, and took 1.36 s under coverage, the slowest test file. It now takes turns, at 1,000 items, in about 0.6 s, and still fails on `main` (34.8, limit 6). Its comment states the measured ratios.
- **F2:** this section now says who gains (dense designs of about 100 to 500 elements, not the 3 to 15 of a template) and why one layout shows 169 to 259 ms on `main`.

**Not in this slice.** The test suite, typecheck, build and the client bundle (steps 2 and 4). Runtime canvas FPS, WebGL, AI and database latency stay **not measurable** here: there's no `.env.local`.

### Slice 2: CRC-32 for ZIP export

Re-measured at `3a3607b` (latest `main`). Downloading every page at once builds a ZIP on the main thread (`lib/export/zip.ts`, loaded by the export popover). Its files are stored, not compressed, so assembling it is little but a CRC-32 of every byte: on a 30-page export the checksum alone takes 234.0 ms and the whole archive 233.6 ms.

**Why it was slow.** `crc32` walked the data a byte at a time with `for...of`, about 130 to 380 MB/s depending on the run. In a side-by-side prototype on 20 MB (`node:zlib` as the check): the same loop indexed was 4.2 times quicker, slicing by 4 8.8 times, by 8 11 times, by 16 11.7 times (with a table twice as big).

**Fix.** Slicing by 8 (Kounavis and Berry, Intel, 2005): table 0 is the usual byte table, and table k holds what a byte does to the CRC when k more zero bytes follow. Each step reads 8 bytes as two little-endian words through a `DataView` and makes 8 lookups; leftover bytes go a byte at a time. The tables take 8 KB. The checksum is the same function of the bytes, so ZIP output is byte-identical; `pnpm formats:check` reads `pages.zip` back with Info-ZIP, Python's zipfile (which checks every CRC) and bsdtar, and passes.

**Before / after: cold and warmed are different stories.** V8's optimizing compiler takes over `main`'s byte-at-a-time loop at a point that varies from run to run. Before that it runs at about 6.0 ms per MB, after it at 2.6 (`scripts/bench-crc-warmup.ts curve-3mb`: after 66 MB in one run, not within 120 MB in another, and not within 12 calls of 20 MB). A tab that exports once runs it cold. The sliced loop runs at 0.47 to 0.69 ms per MB from its second call on.

`node --import tsx scripts/bench-crc-warmup.ts <mode>`, each run a fresh process:

|  | `main` | this branch | faster |
| --- | --- | --- | --- |
| **Cold:** first CRC-32 of 20 MB (3 runs) | 124.1 / 125.2 / 125.7 ms | 13.1 / 13.3 / 17.5 ms | **about 7–10×** |
| **Cold:** first ZIP of 30 pages of 3 MB, 90 MB (3 runs) | 308.9 / 387.3 / 510.4 ms | 60.4 / 60.5 / 70.5 ms | **about 5–8×** |
| **Warmed:** CRC-32 of 20 MB, once `main` is optimized | 51.8 ms | 9.5–13.8 ms | **about 4–5×** |
| **Warmed:** ZIP of 90 MB (median of 10, 3 runs) | 233.6 / 233.7 / 234.6 ms | 61.8 / 61.9 / 62.2 ms | **about 3.8×** |

On a one-off export the gain is about 5 to 10 times; once V8 has optimized the old loop, about 4 to 5. The first version of this PR headlined "about 12×": its 20 MB rows (`scripts/bench-hot-paths.ts`) caught `main` before V8 optimized it (113–117 ms) while its 90 MB row caught it after (232–235 ms, 2.6 ms per MB). That's most of the gap between 12× and 3.8×. A little is cache: the sliced loop takes 0.47 ms per MB on data that fits in this CPU's cache and 0.69 on 90 MB that doesn't (1.45×). Neon's review of this PR found the tier-up and measured the same shape: 20 MB 50.6–51.7 → 9.24–13.6 ms warmed (3.8–5.5×), 90 MB 3.77×.

What an export costs end to end (drawing each page to an image in the browser) is **not measured** here: only the archive is. For a one-off 30-page download of 3 MB images, assembling it goes from about 0.3 to 0.5 s of frozen tab to about 60 to 70 ms.

**Test that fails on `main`.** `lib/export/crc32-speed.test.ts` → `is at least 3 times as quick as a byte at a time`. It times `crc32` against the textbook byte-at-a-time loop (with a `Uint32Array` table, as `main`'s) on the same 4 MB, taking turns for 3 rounds and keeping each one's quickest run. Here crc32 is 11.1 to 12.6 times as quick (11.1 to 11.6 under coverage); `main`'s, the same loop, is 0.99 to 1.03 and the test fails (with and without coverage). It has a file of its own so both start cold: in `zip.test.ts`, the ZIP tests warmed `crc32` up first, and `main`'s then measured 2.0 to 2.2 against its cold twin. A first cut called a small helper for each table lookup: under coverage, which counts every call, it measured 1.19 against `main`'s 1.30 and couldn't tell them apart, so the lookups are written out.

Guards in `lib/export/zip.test.ts`, passing on both: the standard check value (`cbf43926` for "123456789"); `node:zlib` agrees at every length from 0 to 64 bytes, from offsets 0 to 7 (the word reads must work on any alignment), and on 1 MB.

After Neon's review of PR #26 (PASS, 2 minor), both were fixed in the same PR:

- **F1:** the headline "about 12×" became cold against warmed, as above: about 5 to 10 times on a one-off export, about 4 to 5 once V8 optimizes the old loop. The gap is mostly that tier-up, plus a little cache.
- **F2:** the test's reference table was a plain `Array` of large numbers, slower than `main`'s `Uint32Array`, which flattered the fix. It's a `Uint32Array` now; the limit went from 4 to 3, and the test moved to its own file so the reference and `crc32` both start cold.

### Closing audit: is there another slice?

At `f266245` (latest `main`). Only a measured, worthwhile gain would justify one.

**What a user waits on, after both slices** (`scripts/bench-hot-paths.ts`, at the app's limits):

| Path                                                 | ms per call |
| ---------------------------------------------------- | ----------- |
| A store edit, 500 elements (one drag step)           | 0.13        |
| Document schema parse, 500 elements                  | 0.34        |
| Magic resize, 500 elements (with text)               | 2.3 (4.3)   |
| `prepareSearch`, whole catalog (once per panel open) | 12.7        |
| `searchGraphics`, any query                          | 0.7–1.3     |
| CRC-32, 20 MB                                        | 9.6         |
| ZIP of 30 pages of 3 MB                              | 61.8        |

Everything a drag, a keystroke or a resize does is now inside a frame (16 ms). The two that weren't are the two slices.

**The other steps, measured:**

- **Test suite isolation (step 2).** `vitest run --no-isolate` takes 0.98 s against 1.48 s (median of 5 each), but 3 tests fail: test files leak global state into each other (a Konva test breaks on a global another file changed). Isolation is what hides those leaks today, and the plan's guardrail says not to hide them, so this needs the leaks found first. It would save about half a second per local run; CI runs under coverage. Not done here.
- **Client bundle (step 4).** The prerendered pages load 1.15 to 1.21 MB of JavaScript up front (uncompressed). None of it is Konva, the AI runtime, the PDF writer or the ZIP writer: those stay out of marketing pages. The biggest pieces are React DOM (254 KB), the sign-in client (`@neon/auth` on better-auth, 151 KB), the Next.js router (128 KB), Zod (112 KB) and Base UI (about 300 KB in five chunks). The sign-in client and Zod come with the header's session; loading them later would change how auth loads, which this effort doesn't touch without the owner. Not done here.
- **Typecheck, lint, build.** Nothing in this plan targets them. Their medians moved (typecheck 2.46 → 1.86 s, lint 1.86 → 1.49 s, build 6.27 → 4.94 s, `vitest run` 1.79 → 1.64 s) with no change that could explain it: machine and cache state, so no gain is claimed.

No other measured path is worth a slice, so plan 01 closes here.

## Result

```
Prompt: make this 100x faster
Baseline: vitest run 1.790 s, typecheck 2.460 s, lint 1.864 s, build 6.268 s (5-run medians at fe93207); magic resize at 500 elements 169-259 ms, CRC-32 of 20 MB 113-155 ms; everything else a user waits on under 1.3 ms, plus 10-14 ms once per graphics-panel open
After: magic resize at 500 elements 2.3-3.3 ms (about 53x; 31x with text; templates of 3-15 elements unchanged at about 0.02 ms); ZIP assembly about 5-10x quicker on a one-off export (a 90 MB, 30-page ZIP 309-510 ms -> 60-71 ms) and about 4-5x once V8 has optimized the old loop (234 -> 62 ms); output identical for both
Target: 100x across build, tests, bundle and runtime. Real gain: two user-facing stalls removed, 4x to 68x on those paths at the app's limits; nothing on typical designs, the build, the tests or the bundle
Why the gap: the rest was already fast (under a frame), the tools' time is TypeScript, Turbopack and Vitest themselves, the bundle's size is React, the router, Base UI and the sign-in client, and runtime canvas, WebGL, AI and database latency aren't measurable without .env.local
Reviewed by: Gemini 4 Neon, findings closed: 4 (PR #25: 2 minor; PR #26: 2 minor)
Tests added: 2 fail on main (lib/editor/linked-sets.test.ts chain against star; lib/export/crc32-speed.test.ts against a byte at a time), plus guards: union-find order and breadth-first parity, zlib parity at every length and offset
```

- After value: two paths that stalled the tab are fixed, both at the app's own limits.
  - Magic resize (every page of a resize, and each ticked size's preview): 500 elements 169–259 ms → 2.3–3.3 ms. Its grouping was cubic in the element count and is now quadratic. 180 resizes hash identically.
  - ZIP export assembly: a CRC-32 of every byte, now 8 bytes per step. On a one-off export about 5–10×; once V8 has optimized the old loop about 4–5×. ZIPs are byte-identical, and the format gates read them back.
- Real gain vs target: the target was 100× everywhere. Real: 4× to 68× on the two slow paths at their worst, and **nothing** elsewhere. Typical designs (the templates' 3–15 elements) resize in about 0.02 ms before and after, and small exports were already quick.
- Not measured, stated plainly: canvas FPS while dragging, WebGL filter and effect frame time, AI inference and database save latency need `.env.local` with a test database and storage, plus a Playwright trace of a 500-element, 10-page design. The end-to-end export (drawing pages in the browser) isn't measured either, only the archive.
- Why the gap: see above. Most of what users wait on was already inside a frame, and the developer tools' time belongs to the tools.
- Review findings closed: PR #25 PASS with 2 minor (a steadier timing test; who gains, and why one layout shows 169–259 ms). PR #26 PASS with 2 minor (cold against warmed numbers instead of a 12× headline; a fair reference table in the speed test).
- Follow-ups: find the 3 cross-file test leaks, then reconsider `--no-isolate` (0.98 s against 1.48 s); the owner's call on loading the sign-in client and Zod after the landing page draws (about 263 of 1,167 KB).

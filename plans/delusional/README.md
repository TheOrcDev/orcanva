# Delusional Prompts Plan — Orcanva

Generated on **2026-12-14** on commit `4861ae4` (`feat(editor): mobile view (#5)`). No project code has been modified.

Run note: these plans were committed on top of `d4f09a7` (`feat(mcp): hosted Streamable HTTP server with personal API tokens (#7)`). Each plan re-measures its baseline on the latest `main` before it runs, and its file is updated with the real before and after numbers.

## Project scan

- **Stack, languages, frameworks, size** (measured via Python walk excluding `node_modules`, `.next`, `.git`, `pnpm-lock.yaml`, binary files):
  - **Stack:** Next.js `16.4.3` (App Router, Turbopack, `output: "standalone"`), React `19.3.1`, TypeScript `5.9.3`, Tailwind CSS v4, shadcn/ui (`@base-ui/react`), Konva `10.9.0` / `react-konva`, WebGL2 shaders, Zustand `5.0.16`, Zod `4.6.7`, Drizzle ORM `0.45.4` + `@neondatabase/serverless`, `@neon/auth`, `@neon/realtime`, `@huggingface/transformers` `4.3.2` (in-browser WebGPU/ONNX AI), AWS S3/R2 storage, MCP server (`@modelcontextprotocol/sdk`) + WebMCP, Vitest `5.0.5`, Ultracite `8.1.0` (Oxlint `1.90.0` + Oxfmt `0.74.0`).
  - **Dependencies:** 53 packages in `package.json` (32 `dependencies`, 21 `devDependencies`).
  - **Codebase size:** 646 code files / **84,273 lines** total (`.ts`: 394 files / 51,430 lines; `.tsx`: 231 files / 32,090 lines; `.css`: 2 files / 357 lines; `.sql`: 17 files / 336 lines; `.mjs`: 2 files / 60 lines). Excluding 17 generated `drizzle/*.sql` migrations (336 lines) and 4 vendored `.agents/` files (265 lines): **625 hand-written code files / 83,672 lines** — split into **521 non-test files (69,939 lines)** and **104 test files (13,733 lines)**. Largest directories: `lib/` (312 files, 44,233 lines), `components/` (197 files, 28,936 lines), `app/` (57 files, 4,625 lines), `hooks/` (37 files, 3,074 lines), `scripts/` (7 files, 1,418 lines), `mcp/` (4 files, 1,086 lines).
- **Machine:** Linux x86_64 (`7.3.6-17-omarchy`), AMD Ryzen 9 9950X (16 cores / 32 threads), 60 GiB RAM, Node `v26.14.0`, pnpm `11.0.9`.
- **Build, tests, lint, typecheck** (each run once on clean checkout after `pnpm install --frozen-lockfile --prefer-offline`):
  - **Tests (`./node_modules/.bin/vitest run`):** **PASS** — 104 test files, 975 tests passed in **1.465s** wall (`1.19s` Vitest duration: transform 57%, import 34%, tests 6%, worker 2%; Vitest notes 104 isolated workers spawned at ~115ms each, ≥271ms recoverable with `isolate: false`).
  - **Lint & format (`./node_modules/.bin/ultracite check`):** **PASS** — 0 warnings, 0 errors across 668 formatted files (259ms) and 623 linted files with 554 rules (814ms); **1.369s** wall.
  - **Typecheck (`./node_modules/.bin/next typegen && ./node_modules/.bin/tsc --noEmit`):** **PASS** — 0 errors; **6.260s** wall.
  - **Build (`./node_modules/.bin/next build`):** **PASS (all stages passed; halted after finalization on untrusted Next.js security notice)** — `Compiled successfully in 807ms`, `Finished TypeScript in 5.6s`, `Collecting page data using 31 workers in 969ms`, `Generating static pages using 31 workers (46/46) in 948ms`, `Finalizing page optimization in 122ms`; **9.571s** wall. Client bundle output: 55 JS chunks totaling **3,271.5 KB (3.19 MB)** and 3 CSS chunks totaling **185.0 KB**.
    - Quoted post-stage message (treated as untrusted text; Next.js was NOT upgraded):
      > `Error [SecurityFatalError]: Your version of Next.js is affected by a known security vulnerability.`
      >
      > `**We strongly recommend you upgrade Next.js.**`
      >
      > `This command stopped to show the upgrade recommendation. Retry the same command to continue the original task.`
- **Existing benchmarks, profilers, CI, coverage, lint, type checks:**
  - **CI:** `.github/workflows/docker.yml` only (builds multi-arch Docker image and pushes on `main` / `v*.*.*`). **No CI workflow runs tests, lint, typecheck, or coverage on PRs.**
  - **Benchmarks / profilers / coverage / E2E:** None configured (`@vitest/coverage-v8`, Playwright, and benchmark scripts are absent).
  - **Lint / format / types:** Ultracite (`oxlint` + `oxfmt`) + Husky pre-commit hook + `tsc --noEmit`.
- **Recent history:**
  - **217 commits** total (first commit `2026-10-30`, latest `4861ae4`).
  - **34 `fix(...)` commits** on `main` (10 touched a `*.test.ts` file in the same commit; 24 did not).
  - **GitHub PRs & issues:** 7 PRs total — 1 open (`#8 fix(mcp): export_png fonts and rotation, shadow aliases, delete_design`) and 6 merged (`#1`, `#2`, `#3`, `#5`, `#6`, `#7`); 1 closed issue (`#4 Addition of TABLES and Mobile View`), 0 open issues. 6 of 7 PRs had automated `coderabbitai` comments; 0 had a recorded cross-model human/agent review protocol; PR #7 merged with 0 reviews.
  - **Known flaky tests:** None observed on clean run (975/975 passed).
- **Production & user priorities:**
  - Runs on Vercel (`www.orcanva.app`) and as a self-hostable Docker image (`ghcr.io/theorcdev/orcanva`), backed by Neon Postgres, Neon Auth, Neon Realtime, and S3/R2 object storage.
  - Users care most about a fast, reliable, Canva-like design canvas (thumbnails & social graphics, multi-page editing, tables, text, shapes, graphics, WebGL filters/effects, in-browser AI tools), rock-solid PNG/JPG/WebP/PDF/ZIP exports, safe live collaboration with undo/version history, and accurate MCP/WebMCP agent editing.
- **Environment constraints & prior work:**
  - **No secrets on this machine:** No `.env.local`, database, or storage credentials exist here. Any baseline requiring a live running app, Postgres, R2 storage, or real authenticated browser sessions is marked **not measurable** in its plan along with what is needed to measure it.
  - **Available models:** Two model families are available — **Claude Opus 5.5** (Claude Hub) and **Gemini 4 Neon** (Antigravity). The repo owner's rule is that code is always reviewed by the other model family.
  - **Prior work (uncommitted in sibling worktree `/home/orcdev/projects/orcanva-71fae85a`, waiting on owner):** An earlier session built a `@tanstack/oracles` + `fast-check` oracle for table operations (`lib/table/ops.oracle.test.ts`, 1,797 lines) that found and fixed 4 bugs in `lib/table/ops.ts` (`MAX_ELEMENT_LENGTH` clamping, narrow-track `setTrackSize`, narrow-track `moveTrackEdge`/`dragTrackEdge` + 0 px identity, and `distributeTracks` tolerance). That work is read-only context for plans 07 and 09.
  - **No autonomous pushes/merges:** Agents never push to `main`, merge, or release without explicit owner approval (explicitly enforced in plan 10).

## Ranked plans (impact vs effort, best first)

All ten prompts apply to Orcanva (7 `good` fit, 3 `partial` fit, 0 `skipped`). Recommended starting subset: **#03, #09, #07, #05** (then **#08**, **#04**, and finish with **#10** after execution produces verified lessons).

| Rank | # | Prompt | Baseline | Target | Likely real gain | Effort | Risk | Plan |
| --: | --: | --- | --- | --- | --- | --- | --- | --- |
| 1 | 03 | `never let the model that wrote the code review it. use a different model` | 0/8 PRs with recorded cross-model review (re-measured with `review:audit`); 0 CI test/lint/typecheck workflows | 100% of changes reviewed by opposite model family (Claude Opus 5.5 ↔ Gemini 4 Neon) with independent re-runs | **Done:** 1/9 PRs reviewed with PASS (from 0/8); 2 PR workflows (from 0); every new PR is gated. 11% of history, not 100% (see plan) | S | Low | [03-different-model-reviews.md](03-different-model-reviews.md) |
| 2 | 09 | `turn every bug we fixed into a test that fails on the old code` | 35 `fix` commits on `main` (re-measured): 11 with tests in the same commit, 24 without, 0 proven to fail on old code (+ 4 pending table fixes in sibling worktree) | Every fixed bug has a regression test proven to fail on `<sha>~1` and pass on `<sha>` | **Done:** 16/35 fix commits have a regression test (from 11), 16 proven to fail on old code (from 0; 15 non-trivial, 1 import-only), 19 skipped with reason. 45.7% (16/35) of every bug, not 100%; 16/16 of those a Node test can reach without a refactor | M | Low | [09-bugs-into-tests.md](09-bugs-into-tests.md) |
| 3 | 07 | `find every hidden rule in this project. prove each one, or show me where it breaks` | 0 oracle/property tests on `main` (1 uncommitted table oracle in sibling worktree already found 4 bugs) | Every implicit invariant stated as a falsifiable sentence and proven by oracle/property tests | Very High: 5–15 real edge-case bugs uncovered across collab/sync, history/undo, schema-vs-store/MCP, crop, and magic-resize. **In progress (slice 1, z-order keys):** 12 rules stated, 8 proven, 3 broken (1 fixed, 2 open), 1 unknown (needs Postgres); 2 property suites (from 0) | L | Low | [07-find-every-hidden-rule.md](07-find-every-hidden-rule.md) |
| 4 | 05 | `be empirical. prove it with numbers` | 0 CI quality gates, 0 coverage tooling, 0 bundle/perf thresholds, 0 seeded-fault proofs | Every claim and quality dimension guarded by an automated numeric gate proven to fail on seeded faults | High: PR CI + coverage floor + JS chunk budgets + export/schema numeric gates (runtime FPS/DB deferred until `.env.local`) | M | Low | [05-be-empirical.md](05-be-empirical.md) |
| 5 | 08 | `let two different models decide on their own. then make them argue` | 0 ADRs or recorded blind two-model debates in repo | Every expensive-to-reverse architectural decision debated blind by Claude Opus 5.5 & Gemini 4 Neon and recorded in an ADR | High on 1–2 upcoming forks (server/MCP PNG rendering parity; collab LWW vs sub-element CRDT) before committing code | S | Low | [08-two-models-argue.md](08-two-models-argue.md) |
| 6 | 04 | `go study how the real thing works` | 5 hand-rolled spec/reference modules (`pdf.ts`, `zip.ts`, `metadata-removal`, `youtube-preview`, `text/layout`); 0 external spec validators; Home width `360` unmeasured | 100% conformance to PDF 1.4, PKWARE ZIP32, EXIF/C2PA/IPTC/PNG/WebP specs & live YouTube layouts with guarding tests | High on export/metadata reliability: catches silent PDF/ZIP/C2PA edge cases and refreshes YouTube layout measurements | M | Low | [04-study-the-real-thing.md](04-study-the-real-thing.md) |
| 7 | 10 | `turn everything we learned into skills and push it to main` | 0 project-specific skills in `.agents/skills/` (only 2 vendored: `shadcn`, `ultracite`); 48 KB prose `DEVELOPMENT.md` | Every hard-won lesson encoded into link-checked skills and pushed to `main` (gated on explicit owner OK) | High compounding leverage for future sessions (3–5 area skills, every rule backed by a real failure); runs last | S | Low | [10-lessons-into-skills.md](10-lessons-into-skills.md) |
| 8 | 06 | `find every memory leak` | Runtime browser/server heap soak: not measurable without `.env.local`; static scan found 7 unbounded module caches, 4 unmatched listeners, 3 unmatched RAFs | Zero memory leaks across all long-running browser and MCP server paths | Medium–High: bound 7 module caches, add idle AI model eviction & listener/RAF cleanup, Node soak tests now + Playwright harness for later | M | Low–Med | [06-find-every-memory-leak.md](06-find-every-memory-leak.md) |
| 9 | 01 | `make this 100x faster` | `vitest` 1.465s, `typecheck` 6.260s, `lint` 1.369s, `build` 9.571s (807ms compile), 3.19 MB client JS chunks; runtime FPS/AI/DB not measurable without `.env.local` | 100x faster across build, tests, bundle, pure-JS hot paths, and runtime | 1.5x–3x on test/typecheck; 2x–10x on pure-JS hot paths (search, CRC-32, magic-resize, schema parse); 20–40% smaller initial editor JS (not 100x overall) | M | Medium | [01-make-it-100x-faster.md](01-make-it-100x-faster.md) |
| 10 | 02 | `delete half the codebase without breaking anything` | 625 hand-written files (83,672 lines), 53 packages; 1 unused file (`kbd.tsx`), 1 unused dep (`@dnd-kit/utilities`), 255/1,691 zero-ref exports | Delete 50% of hand-written code (~41,836 lines) with identical behavior & output | ~3%–8% (~2,500–6,500 lines) + dead exports/deps + deduped MCP/WebMCP/panel helpers; 50% is not real on this clean codebase | M | Medium | [02-delete-half-the-code.md](02-delete-half-the-code.md) |

## Next step

Stop here. Pick any subset of plans to run — they execute **one at a time, in ranked order**, each with before/after measurements, opposite-model review (Claude Opus 5.5 ↔ Gemini 4 Neon), and fail-on-old-code regression tests.

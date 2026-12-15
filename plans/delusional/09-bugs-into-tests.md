# 09. turn every bug we fixed into a test that fails on the old code

Status: done (PRs #12, #13 and slice 3)

Fit: good (34 `fix(...)` commits on `main` — 24 without an accompanying test in the commit — plus 4 uncommitted table-ops bugfixes in sibling worktree `/home/orcdev/projects/orcanva-71fae85a`, directly testable with Vitest against `<sha>~1`)

## Measured baseline

- Metric:
  - Total `fix(...)` commits on `main` (`git log --grep="^fix" --oneline`): **34 commits**.
  - `fix(...)` commits that modified a `*.test.ts` file in the same commit: **10 / 34 (29.4%)** (`c1f607c`, `96eff35`, `6726152`, `6c62dd8`, `5e8cd88`, `331d8a2`, `b61cb74`, `aed62a7`, `43a192f`, `807ed4e`).
  - `fix(...)` commits with **NO test file changed in the commit**: **24 / 34 (70.6%)**:
    - **Directly unit-testable in Vitest/Node (10 candidates):**
      1. `2b618bb` `fix(images)`: keep erases out of one-copy-per-photo index (`lib/assets/variants.ts`, `drizzle/0014_asset_variants.sql`)
      2. `514a615` `fix(images)`: LaMa's first download shows its progress (`lib/ai/worker.ts`)
      3. `069898b` `fix(photos)`: side-handle crops of photos with effects crop as far as the handle goes (`components/editor/canvas/element-node.tsx` — check extractable pure crop math)
      4. `fd6e072` `fix(preview)`: search and up next thumbnails at current site sizes (`lib/youtube-preview/layout.ts`)
      5. `2f3812e` `fix(brand-kit)`: settings won't offer to add a colour the kit already has (`components/settings/brand-kit-settings.tsx` / `lib/brand-kit/`)
      6. `089e14b` `fix(seo)`: send `orcanva.vercel.app` pages to `www` (`next.config.ts` `redirects()`)
      7. `7973966` `fix(seo)`: crawlers read `robots.txt` & `sitemap`, 404 unknown URLs
      8. `9465076` `fix(meta)`: resolve share images against `orcanva.app` (`app/layout.tsx` `metadataBase`)
      9. `f3bd2b9` `fix(pages)`: named version's picture shows the design's first page (`components/editor/history/history-sheet.tsx`)
      10. `c557053` `fix(docker)`: Node & runner share one Alpine release, healthcheck asks for `robots.txt` (`Dockerfile`)
    - **UI / CSS / DOM / visual / chore fixes (14 commits — need jsdom/Playwright or skip-with-reason):** `6b604eb` (page strip scroll), `ff14729` (resize dialog buttons), `290d62e` (comment author `aria-hidden` on avatar initials — potentially testable via static JSX/RTL if DOM runner exists), `cd73e7d` (version preview z-index), `fc86426` (graphics chip layout & labels), `f99a72d` (corner preview after reload), `2696d96` (sun/moon orc eyes), `fd82bb3` & `c3e4e89` (product shot shadow clipping), `d895cf5` (favicon), `f1c431f` (landing grid/focus rings), `fa0df96` (client-side bg removal switch), `7a7779a` (`"d"` theme shortcut), `200a198` (lint config).
  - **Prior work (sibling worktree `/home/orcdev/projects/orcanva-71fae85a`, uncommitted and waiting on owner):** 4 table-ops bugs fixed in `lib/table/ops.ts` (`MAX_ELEMENT_LENGTH` overflow, narrow-track `setTrackSize`, narrow-track `moveTrackEdge`/`dragTrackEdge` + 0 px identity, `distributeTracks` tolerance) are covered by `lib/table/ops.oracle.test.ts` there, and not yet on `main`.
  - Existing tests explicitly proven to fail on `<sha>~1`: **0** recorded failure proofs in repo.
- Value: **10 / 34** `fix(...)` commits had tests in-commit; **24 / 34** did not; **0** recorded fail-on-old-code proofs.
- Command or tool that produced it:
  - `git log --grep="^fix" --format="%H|%h|%ad|%s"` + `git show --name-only` audit script across all 34 commits
  - `git -C /home/orcdev/projects/orcanva-71fae85a diff lib/table/ops.ts`
- Machine and input: Linux `7.3.6-17-omarchy` x86_64, clean checkout at `4861ae4`.
- Date measured: 2026-12-14

### Re-measured before slice 1 (2026-12-15, `main` at `d058d71`)

- Command: `git log --grep='^fix' --format='%h|%s' origin/main`, then `git show --name-only --format= <sha> | grep -c '\.test\.ts$'` for each commit.
- `fix` commits on `main`: **35** (34 at planning, plus `d058d71` from plan 03).
- With a test file in the same commit: **11 / 35**. Without: **24 / 35** (the same 24 as listed above).
- Regression tests proven to fail on the fix's parent: **0**.

## Delusional target

The prompt taken literally (100x, half, every, zero):

Turn **every** bug ever fixed in Orcanva (all 34 `fix(...)` commits on `main` + the 4 pending table fixes once merged) into a fast, non-flaky test proven to **fail** on the parent commit (`<sha>~1`) and **pass** on the fixed code.

Where the target is real, and where it is not (one or two lines):

Writing and proving fail-before/pass-after tests for all **~10–12 logic, config, metadata, worker, and Dockerfile bugfixes** (plus verifying the existing 10 test-bearing fix commits against `<sha>~1`) is **100% real** right now in Vitest (`environment: "node"`). Pure CSS/layout/visual/DOM fixes (**~12–14 commits**) cannot be honestly tested in Node without a browser/DOM runner and must be explicitly listed as skipped with the reason (not faked with brittle regex tests over TSX).

## Likely real gain

- **Estimated:** **10–14 new regression tests** proven to fail on `<sha>~1` and pass on `main` (raising tested `fix(...)` coverage from `10/34` = 29% to `20–24/34` = ~60%–70%, or ~100% of Node-reproducible bugs), verification of the existing 10 fix commits, plus 4 crisp deterministic unit regression tests queued for the 4 table-ops bugs once `/home/orcdev/projects/orcanva-71fae85a` lands, and an explicit skip table for CSS/DOM fixes.

## Steps

1. **Triage all 34 `fix(...)` commits (plus PR #8 if merged before execution).** Read `git show <sha>` for every one of the 24 untested fix commits and classify each as: (a) `add test now` (reproducible in Node Vitest testing the root cause), (b) `needs minimal pure-function extraction` (only if approved — remember guardrail: do not change the fix to make the test pass), or (c) `skipped — requires browser/DOM` (with exact reason).
2. **Verify the existing 10 tested `fix(...)` commits actually fail on `<sha>~1`.** Using a clean read-only temporary worktree or `git show <sha>~1:<file>`, run each commit's test against the pre-fix code to confirm it actually fails; strengthen any test that passes vacuously on `<sha>~1`.
3. **Write root-cause regression tests for each reproducible untested bug (small commits, grouped by area).**
   - `next.config.ts` redirect (`089e14b`), `app/layout.tsx` `metadataBase` (`9465076`), `robots.ts`/`sitemap.ts` (`7973966`)
   - `lib/assets/variants.ts` erase-sort ordering (`2b618bb`)
   - `lib/ai/worker.ts` LaMa download progress reporting (`514a615`)
   - `lib/youtube-preview/layout.ts` layout dimensions (`fd6e072`)
   - `lib/brand-kit/` duplicate color normalization/guard (`2f3812e`)
   - `Dockerfile` Alpine release parity & `/robots.txt` healthcheck (`c557053`)
   - Any pure-math bug in `069898b` (side-handle crop) and `f3bd2b9` (first-page version thumbnail)
4. **Prove every new test fails on `<sha>~1` and passes on `HEAD`.** Run each new test against the pre-fix implementation (without altering the production fix!) and save the exact failing Vitest output + passing output in the proof log.
5. **Document the 4 pending sibling-worktree table bugs & the skipped CSS/DOM ledger.** List the 4 deterministic table regression cases ready to add once `/home/orcdev/projects/orcanva-71fae85a` is merged by the owner, and record every skipped visual/DOM bug with what runner (jsdom / Playwright) would make it testable.

## Risks and guardrails

- Risk: Writing brittle source-text regex tests for CSS/JSX bugs just to inflate the count; accidentally altering a production fix to make testing easier; adding slow or flaky tests.
- Guardrail (from `references/09-bugs-into-tests.md`):
  - **Save the fail-on-old-code output** as mandatory proof — a test that never failed proves nothing.
  - **Test the root cause, not the symptom**, so sibling bugs in the same spot get caught too.
  - Keep every test **fast and non-flaky** (Vitest suite should stay under ~2s).
  - **Do not change the fix to make the test pass**; change the test only if the test itself was wrong, and state why.
  - **Skip bugs that cannot be honestly reproduced** in Node Vitest and list each one with its reason.
- Rollback: Pure test additions (`*.test.ts`); zero production code modified, cleanly revertible per commit.

## Effort

**M** — Auditing 24 commits via `git show`, writing ~10–14 targeted regression tests, and proving each fails against `<sha>~1` takes methodical git archaeology but stays clean and low-risk.

## Proof to show when done

- Before: `34` `fix(...)` commits reviewed; `10` had tests in-commit, `24` had none, `0` had saved fail-on-old-code proofs.
- After: Ledger reporting exact counts: `bugs reviewed (34 + 4 pending)`, `tests added`, `tests proven to fail on <sha>~1`, and `skipped with reason`, plus saved Vitest failure/pass logs.
- Test that fails on the old code: Every added test is itself proven to fail on `<sha>~1` and pass on `HEAD`.
- Reviewer (different model) and findings: Opposite model family (Claude Opus 5.5 ↔ Gemini 4 Neon) checks that every test tests root cause (no superficial mocks/regexes) and re-runs at least a sample against `<sha>~1` plus the full suite on `HEAD`.

## Ledger

One row per fixed bug that now has a test proven to fail on the fix's parent. "Old" means `<sha>~1` with the current test file copied in; "fix" means `<sha>` itself. Each run used a temporary worktree and today's `node_modules`.

| Fix | Bug | Test | Old (`<sha>~1`) | Fix (`<sha>`) | Failure on old code |
| --- | --- | --- | --- | --- | --- |
| `089e14b` fix(seo) | `orcanva.vercel.app` served duplicate pages instead of redirecting to www | `next.config.test.ts` (checks the source with Next's own `getPathMatch`) | `5fc241d`: 2 failed / 2 | 2 passed | `expected undefined to be defined` (no Vercel-host redirect) |
| `7973966` fix(seo) | The auth middleware ran on every path and sent `/robots.txt`, `/sitemap.xml` and unknown URLs to sign-in | `proxy.test.ts` (auth middleware mocked) | `2c12ce6`: 5 failed / 12 | 12 passed | `expected "vi.fn()" to not be called at all, but actually been called 1 times` for each of `/robots.txt`, `/sitemap.xml`, `/no-such-page`, `/studio-not-a-route`, `/designs` |
| `9465076` fix(meta) | Share images and canonical URLs resolved against `orcanva.vercel.app` | `app/layout.test.ts` (fonts and providers mocked) | `946445e`: 1 failed / 1 | 1 passed | `expected 'https://orcanva.vercel.app/' to be 'https://www.orcanva.app/'` |
| `2b618bb` fix(images) | The one-copy-per-photo index cast an enum to text (Postgres refuses that in an index predicate), and `erased` sorted after `no-background`, so a sort-position predicate would have covered erases | `lib/assets/variants.test.ts` (replays the migrations' enum statements for the database's real sort order, and reads the index predicate from the Drizzle schema) | `8fca8d3`: 2 failed / 4 | 4 passed | `expected false to be true` (a reused kind sorts before `erased`), `expected '"assets"."variant"::text <> \'erased\'' not to contain '::'` |
| `c557053` fix(docker) | The runner (plain `alpine:3.24`) took node's binary from `node:24-alpine`, a floating tag on whatever Alpine release Docker Hub picked, so node could miss the libraries it was built against. There was also no healthcheck | `dockerfile.test.ts` (parses ARG defaults and stages, follows `FROM <stage>`, and checks that the runner and every stage it copies from pin one Alpine release, plus a HEALTHCHECK on `/robots.txt` in the final stage) | `6f737da`: 2 failed / 7 | 7 passed | the runner and node stage share no pinned release (`node:24-alpine` floats), and no healthcheck. The 5 synthetic parser tests (flag order, digests, `$VAR`, mismatched releases) pass on both |

Slice 2 also tightened the slice 1 tests after Neon's review of PR #12. `proxy.test.ts` now checks the middleware's `publicRoutes`, includes `/new/...`, and checks `config.matcher` compiled with Next's own `getMiddlewareMatchers`. `next.config.test.ts` checks the captured `path` param and that `has` holds only the host condition. Both env-stubbing tests restore their env afterwards. Re-proved:

- `proxy.test.ts`: at `2c12ce6` (parent), 8 failed / 28. At `7973966` (fix), 26 passed / 28. The 2 failures at the fix are the `/graphics/` and `/template-files/` matcher cases, which arrived later with features `968fb6f` and `0aa367f`; at `0aa367f`, 28 passed / 28. The new `publicRoutes` check fails on the parent because it lacked `/new` and `/auth`.
- `next.config.test.ts`: at `5fc241d`, 2 failed / 2. At `089e14b`, 2 passed.
- `app/layout.test.ts`: at `946445e`, 1 failed / 1. At `9465076`, 1 passed.

### Slice 3: Neon's findings on PR #13

- `lib/assets/variants.test.ts` now replays the migrations in `drizzle/meta/_journal.json` order and accepts `ADD VALUE IF NOT EXISTS`. It takes the last `CREATE UNIQUE INDEX` (or `DROP INDEX`) of the index, with or without WHERE, and checks that the kind the predicate names came with `CREATE TYPE` in an earlier migration, because Postgres can't use a value added in the same transaction. Seeded faults in a throwaway worktree, old test (`160a66c`) against new:

  | Seeded fault | Old test | New test |
  | --- | --- | --- |
  | A later migration drops and recreates the index without WHERE | 4 passed (missed) | 1 failed: `is last created in the migrations with the schema's predicate` |
  | `ADD VALUE IF NOT EXISTS 'erased' BEFORE ...` | 1 failed (false alarm: `erased` not added) | 5 passed |
  | Journal order differs from filename order (`0001` renamed `9999`, still `idx` 1) | 2 failed (false alarm) | 5 passed |
  | `no-background` added by `ADD VALUE` in the index's own migration | 4 passed (missed) | 1 failed: `names a kind that exists before the migration that uses it` |

  Against history: `8fca8d3` (parent of `2b618bb`), 2 failed / 5. `2b618bb`, 5 passed.

- `proxy.test.ts` now runs `config.matcher` through Next's own runtime matcher (`getMiddlewareRouteMatcher`), which builds each RegExp without the "u" flag. Same results: `2c12ce6`, 8 failed / 28. `7973966`, 26 / 28 (the 2 later static-file guards). `0aa367f`, 28 / 28.

### The 11 fixes that came with tests

Each commit's own test files were run at `<sha>~1` and at `<sha>` (today's `node_modules`). All 11 fail before the fix and pass on it:

| Fix | At `<sha>~1` | At `<sha>` | Kind of failure |
| --- | --- | --- | --- |
| `d058d71` fix(review) | 6 failed / 45 | 45 passed | assertions |
| `c1f607c` fix(editor) | 6 failed / 104 | 110 passed | assertions, plus `lib/text/fit.test.ts`, which imports a module the fix added |
| `96eff35` | 3 failed / 25 | 25 passed | assertions |
| `6726152` | 4 failed / 4 | 4 passed | assertions |
| `6c62dd8` fix(page) | 2 failed / 9 | 12 passed | assertions, plus `lib/document/color.test.ts`, which imports a module the fix added |
| `5e8cd88` fix(collab) | no tests ran | 7 passed | **import only**: `lib/editor/asset-resolver` is new in the fix, so the proof is trivial |
| `331d8a2` | 1 failed / 6 | 6 passed | assertions |
| `b61cb74` | 1 failed / 8 | 8 passed | assertions |
| `aed62a7` | 1 failed / 7 | 7 passed | assertions |
| `43a192f` | 2 failed / 2 | 2 passed | assertions |
| `807ed4e` | 1 failed / 9 | 9 passed | assertions |

### Skipped, with the reason (19 of the 24 untested fixes)

| Fix | Why there is no test |
| --- | --- |
| `fd6e072` fix(preview) | Stale data, not logic: a refresh of measured YouTube widths. A test could only pin constants. Plan 04 re-measures them. |
| `2f3812e` fix(brand-kit) | Needs a production refactor: the duplicate check sits inside the `ColorsCard` component. |
| `514a615` fix(images) | Needs a production refactor: `onProgress` is private to the AI web worker, which registers a global `message` listener and loads Transformers.js on import. The other half is toolbar CSS. |
| `069898b` fix(photos) | Needs a production refactor and a canvas: it resizes a Konva node inside `element-node.tsx`. |
| `f3bd2b9` fix(pages) | Needs a production refactor and a canvas: `drawPicture` is private to `history-sheet.tsx` and draws with Konva. |
| `6b604eb`, `ff14729`, `cd73e7d`, `fc86426`, `f99a72d`, `2696d96`, `fd82bb3`, `c3e4e89`, `d895cf5`, `f1c431f` | Layout, CSS and visual fixes (scrolling, z-index, chip layout, shadows, favicon, landing grid). Need a browser runner (Playwright) to test honestly. A regex over TSX would be a change detector. |
| `290d62e` fix(comments) | Markup (`aria-hidden` on avatar initials). Needs a DOM runner (jsdom plus Testing Library), which the repo doesn't have. |
| `7a7779a` fix(theme) | A keyboard shortcut in `theme-provider.tsx`. Needs a DOM runner. |
| `fa0df96` fix(images) | Moved background removal from a server route into the browser. A feature move rather than a bug with a reproducible input; the in-browser model needs WebGPU/WASM. |
| `200a198` fix | Lint errors and lint script paths. Now guarded by the `CI` workflow's `pnpm lint` (plan 03), not a unit test. |

The 4 table-ops bugs in the sibling worktree (`/home/orcdev/projects/orcanva-71fae85a`) stay out of scope until the owner decides on that work.

## Result (fill in after the run)

- After value: fix commits with a regression test: **11 → 16 of 35** (45.7%). Tests proven to fail on the fix's parent and pass on the fix: **0 → 16**, of which **15 are non-trivial** (assertion failures) and **1 is import-only** (`5e8cd88`, whose test imports a module the fix added). That is the 11 existing plus 5 new. Skipped with a written reason: **19**. Measured on `main` at `160a66c` with `git log --grep='^fix'` and the runs above.
- Real gain vs target: the target was every fixed bug. Real: 45.7% (16 / 35), not 100%; counting only non-trivial proofs, 42.9% (15 / 35). Of the fixes a Node test can reach without changing production code, 16 of 16.
- Why the gap: 12 of the 19 skips are CSS, layout, markup or keyboard fixes that need a browser or DOM runner the repo doesn't have. 4 need a production refactor first (logic private to a component or a web worker). 1 was stale data (`fd6e072`), 1 was a feature move rather than a reproducible bug (`fa0df96`), and 1 was lint config now guarded by the CI lint step (`200a198`).
- Review findings closed: PR #12 (Neon, PASS), 3 minor, fixed in PR #13. PR #13 (Neon, PASS), 5 minor, fixed in slice 3 with seeded-fault proof.
- Tests added: `next.config.test.ts`, `proxy.test.ts`, `app/layout.test.ts`, `lib/assets/variants.test.ts`, `dockerfile.test.ts`.
- Follow-ups: a Playwright or jsdom runner would open up 12 of the skips. Extracting the brand-kit duplicate check and the worker's progress filter into pure functions would open up 2 more, if the owner approves the refactor. The 4 sibling-worktree table bugs wait on the owner.

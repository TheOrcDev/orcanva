# 09. turn every bug we fixed into a test that fails on the old code

Status: in progress (slice 1 merged in PR #12; slice 2: tighter SEO tests, the asset-variant index, the first skips)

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

Slice 2 also tightened the slice 1 tests after Neon's review of PR #12. `proxy.test.ts` now checks the middleware's `publicRoutes`, includes `/new/...`, and checks `config.matcher` compiled with Next's own `getMiddlewareMatchers`. `next.config.test.ts` checks the captured `path` param and that `has` holds only the host condition. Both env-stubbing tests restore their env afterwards. Re-proved:

- `proxy.test.ts`: at `2c12ce6` (parent), 8 failed / 28. At `7973966` (fix), 26 passed / 28. The 2 failures at the fix are the `/graphics/` and `/template-files/` matcher cases, which arrived later with features `968fb6f` and `0aa367f`; at `0aa367f`, 28 passed / 28. The new `publicRoutes` check fails on the parent because it lacked `/new` and `/auth`.
- `next.config.test.ts`: at `5fc241d`, 2 failed / 2. At `089e14b`, 2 passed.
- `app/layout.test.ts`: at `946445e`, 1 failed / 1. At `9465076`, 1 passed.

### Skipped so far

| Fix | Why there is no test yet |
| --- | --- |
| `fd6e072` fix(preview) | A refresh of measured widths in `lib/youtube-preview/layout.ts` (search 360 → 500, up next 168 → 288). The "bug" was stale data, not logic, so a test could only pin the constants, and that would be a change detector, not a regression test. Plan 04 re-measures these against YouTube. |
| `2f3812e` fix(brand-kit) | The check (`kit.colors.includes(normalizeHex(draft) ?? draft)`) sits inside the `ColorsCard` React component. Testing it means moving it into a pure function first, a production change that the plan's guardrail says needs approval. It also needs a DOM runner otherwise. Candidate for a later slice if approved. |

## Result (fill in after the run)

- After value:
- Real gain vs target:
- Why the gap:
- Review findings closed:
- Follow-ups:

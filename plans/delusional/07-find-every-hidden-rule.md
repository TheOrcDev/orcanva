# 07. find every hidden rule in this project. prove each one, or show me where it breaks

Status: done (PR #15: z-order keys; PR #16: pages and page ids). Rule 8 stays open pending the owner (Q20); the unknowns need a live Postgres

Fit: good (high-invariant editor/collab/schema codebase with 0 oracle/property tests on `main`, and prior work in a sibling worktree already proved one oracle found 4 real bugs in tested table code)

## Measured baseline

- Metric:
  - Property-based, fuzz, or oracle invariant tests on `main`: **0 / 104 test files** (`0` of `975` tests; neither `@tanstack/oracles` nor `fast-check` is in `package.json` on `main`).
  - **Prior work (read-only context in sibling worktree `/home/orcdev/projects/orcanva-71fae85a`, uncommitted and waiting on owner):**
    - Built `lib/table/ops.oracle.test.ts` (1,797 lines, `@tanstack/oracles` + `fast-check`) encoding 13 explicit laws over `lib/table/ops.ts`.
    - Against code that already had 27 passing unit tests (`lib/table/table.test.ts`), that single oracle **uncovered and fixed 4 real bugs**:
      1. `setTrackSize` / `dragTrackEdge` could grow a table past `MAX_ELEMENT_LENGTH` (`100,000 px`), causing `/api/designs/[id]/changes` (`elementData`) to reject saves.
      2. `setTrackSize` jumped a narrow track (`< 8 px`) up to `8 px` even when the user typed its exact current size back.
      3. `moveTrackEdge` / `dragTrackEdge` refused to move edges between narrow tracks or jumped a narrow track to `8 px`, and failed to return the identical `table` object on a `0 px` no-op drag (causing spurious undo/save writes).
      4. `dragTrackEdge` on rows jumped narrow rows to their floor, and `distributeTracks` checked raw share equality instead of drawn-size equality within `1e-6 px`.
  - Unproven high-risk invariant domains on `main`: **6 core domains** (`lib/collab/` sync/changeset/outbox/positions, `lib/editor/history.ts` + `store.ts` undo/redo, `lib/document/schema.ts` vs `element-input.ts` vs `lib/agent/specs.ts` / `lib/webmcp/tools.ts`, `lib/editor/magic-resize.ts` + `lib/editor/page-crop.ts` + `lib/document/crop.ts`, `lib/auth/access.ts` vs SQL query predicates, `lib/export/` + `lib/metadata-removal/`).
- Value: **0** oracle/property tests on `main` (**1** uncommitted table oracle in sibling worktree `/home/orcdev/projects/orcanva-71fae85a` already found 4 bugs).
- Command or tool that produced it:
  - Read `package.json` and `vitest.config.ts` on `main`
  - Read `/home/orcdev/projects/orcanva-71fae85a/lib/table/ops.oracle.test.ts` and `git -C /home/orcdev/projects/orcanva-71fae85a diff lib/table/ops.ts`
  - Audited all 104 `*.test.ts` files via `vitest run`
- Machine and input: Linux `7.3.6-17-omarchy` x86_64, clean checkout at `4861ae4` + read-only inspection of `/home/orcdev/projects/orcanva-71fae85a`.
- Date measured: 2026-12-14
- Re-measured before slice 2 (2026-12-15, `main` at `a91d862`): 4 property/oracle checks from slice 1 (2 suites), **120** test files, **1,103** tests plus 2 expected fails.
- Re-measured before slice 1 (2026-12-15, `main` at `e6efeba`, `vitest run`): **0** property/oracle suites; **117** test files, **1,083** tests. `fast-check` and `@tanstack/oracles` are still not in `package.json`.

## Delusional target

The prompt taken literally (100x, half, every, zero):

Find **every** hidden rule (implicit invariant) across the entire Orcanva codebase, state each one as a single falsifiable sentence, and prove every rule with hostile-input property/oracle tests — or produce a minimal counterexample bug report where it breaks.

Where the target is real, and where it is not (one or two lines):

Proving/falsifying invariants across all pure-logic domains (collab/sync, undo/redo history, document schema vs store/MCP/WebMCP, geometry/crop/magic-resize, metadata-removal/export, access-policy matrix) is **100% real** locally and already proven high-yield by the table oracle. Live database concurrency invariants (Postgres row locking, `changesStatement` SQL vs `lib/auth/access.ts` parity, Neon Realtime reconnect ordering) are **unknown/not runnable** until `.env.local` + Postgres are available.

## Likely real gain

- **Estimated:** A written catalog of **40–60 explicit invariants** across 6 core subsystems, guarded by **5–6 new property/oracle test suites** (following the exact `@tanstack/oracles` + `fast-check` pattern proven in `lib/table/ops.oracle.test.ts`, once owner approves adding those devDeps or once the sibling worktree lands), expected to uncover **5–15 genuine edge-case bugs** (minimal shrinking counterexamples) in collab merge, undo/redo, magic-resize, crop, and MCP/WebMCP schema boundaries.

## Steps

1. **Catalogue every hidden rule across the 6 non-table domains.** Read `DEVELOPMENT.md`, `git log --grep="^fix"`, and each domain's code to write a single falsifiable sentence per rule (explicitly marking any DB-only rule as `unknown — needs live Postgres`). Avoid duplicating `lib/table/ops.ts` while `/home/orcdev/projects/orcanva-71fae85a` is pending owner review.
2. **Domain 1 — Collaboration & Undo/Redo (`lib/collab/{changeset,sync-state,outbox,positions}.ts` + `lib/editor/history.ts`).**
   - Rules to test with hostile random interleavings:
     - Merging/inverting changesets: applying `c` then `invert(c)` restores original state when no conflicting remote edit intervened.
     - Delete-wins: a local update to a remotely deleted element/page never resurrects it; a create upserts.
     - Pending-write layering (`sync-state.ts`): echoed `txid` settles pending writes without reverting newer unsent `seq` writes.
     - Undo isolation: undoing your own transaction never reverts another collaborator's edits to untouched elements/pages, and `HISTORY_LIMIT = 100` is strictly respected.
     - Fractional z-order (`positions.ts`): generated keys between any two valid keys strictly preserve order and never collide across 200 sequential inserts.
3. **Domain 2 — Document Schema ↔ Editor Store ↔ MCP/WebMCP (`lib/document/{schema,element-input,migrate}.ts`, `lib/editor/store.ts`, `lib/agent/specs.ts`, `lib/webmcp/tools.ts`).**
   - Rules to test with hostile inputs (boundary sizes, `MAX_ELEMENTS = 500`, `MAX_PAGES = 30`, extreme coordinates, duplicate/unknown IDs, unknown element types from newer versions):
     - Every store action and every `specs.ts` / WebMCP edit starting from a valid document produces a document accepted by `elementData` / save-route validation.
     - No-op edits return identical state/record zero undo steps (`b61cb74`).
     - Unknown fields/element types from newer deploys survive `migrateDocument` and edits to other elements without data loss.
4. **Domain 3 — Geometry, Crop & Magic Resize (`lib/document/crop.ts`, `lib/editor/page-crop.ts`, `lib/editor/magic-resize.ts`, `lib/text/fit.ts`).**
   - Rules to test: crop fractions always satisfy `x >= 0`, `y >= 0`, `width > 0`, `height > 0`, `x + width <= 1 + 1e-6`, `y + height <= 1 + 1e-6`; `magicResize` preserves element count/IDs, passes `elementData`, keeps on-page elements on-page, and produces finite non-NaN geometry across all aspect ratios from `16×16` to `4096×4096`.
5. **Domain 4 — Access Control, Exports & Metadata Removal (`lib/auth/access.ts`, `lib/export/{pdf,zip}.ts`, `lib/metadata-removal/`).**
   - Rules to test: exhaustive truth-table check of `access.ts` (owner/shared/guest/admin × private/public × read/edit/delete/history/mention); `removeMetadata` idempotency (`clean(clean(x)).found === []` and bytes stable); `pdfParts` / `zipParts` valid for random valid inputs.
6. **Turn every broken rule into a minimal bug report + fix (with fail-before test) and publish the Proven / Broken / Unknown ledger.**

## Risks and guardrails

- Risk: Property/oracle tests can be slow or flaky if generators are unseeded or unconstrained; adding `@tanstack/oracles` + `fast-check` touches `package.json` (must coordinate with the pending `/home/orcdev/projects/orcanva-71fae85a` worktree and get owner OK before adding dependencies).
- Guardrail (from `references/07-find-every-hidden-rule.md`):
  - A rule counts as **proven** ONLY with a check that actually ran — never an argument by reading code.
  - Attack every rule with **hostile** inputs (boundaries, empty/max counts, NaN/0/extreme aspect ratios, out-of-order network echoes), not friendly inputs.
  - Every broken rule becomes a bug report with the **smallest shrunk input** that breaks it.
  - Keep every proven check permanently in the test suite so invariants cannot silently regress.
  - Never "fix" a broken rule by deleting or weakening its check.
- Rollback: Pure additive `*.oracle.test.ts` files and isolated per-bug fix commits; each reverts independently.

## Effort

**L** — Writing crisp domain models and hostile generators across 6 subsystems (each at the rigor of `lib/table/ops.oracle.test.ts`), triaging every shrunk counterexample, and fixing real bugs takes sustained multi-commit focus.

## Proof to show when done

- Before: `0` oracle/property tests on `main` (table oracle still uncommitted in sibling worktree); hidden rules scattered in prose and comments.
- After: Complete rule ledger (`Proven` / `Broken` / `Unknown`) with 40–60 stated rules, 5–6 passing oracle/property test suites in `vitest run`, and minimal counterexamples + fixes for every broken rule found.
- Test that fails on the old code: Every shrunk counterexample converted into a deterministic regression test proven to fail on `4861ae4` and pass on the fix.
- Reviewer (different model) and findings: Opposite model family (Claude Opus 5.5 ↔ Gemini 4 Neon) reviews every oracle model for tautologies (testing the implementation against itself) and re-runs all oracle suites.

## Ledger

A rule is **Proven** only by a check that ran, is kept in the suite, and fails on a seeded break of that rule. Hostile inputs come from a seeded generator (`lib/testing/random.ts`, Park-Miller with the seed hashed into its start state, 300 seeds per property, 3,000 for the key checks); a failure names its seed. No new dependencies: adding `fast-check` or `@tanstack/oracles` needs the owner's OK, so this slice uses its own generator.

### Slice 1: z-order keys (`lib/collab/positions.ts`, the save route's `positionKey`, SQL sorts)

Checks: `lib/collab/positions.oracle.test.ts`, `lib/db/position-order.test.ts`, `lib/document/changes-payload.test.ts`, `lib/testing/random.test.ts`.

| # | Rule | State | Check or smallest counterexample |
| --: | --- | --- | --- |
| 1 | `assignPositions` gives a key to exactly the ids in the order, no more and no fewer | Proven | 300 seeds: ties, ids with no key, ids no longer in the order |
| 2 | Its keys sort, as strings and with `comparePositioned`, in exactly the order asked for | Proven | 300 seeds |
| 3 | It keeps as many old keys as any order-preserving choice could | Proven | 300 seeds, against a brute-force O(n²) longest increasing subsequence |
| 4 | Running it again on its own result changes nothing | Proven | 300 seeds |
| 5 | An insert rewrites only the inserted id; a removal rewrites nothing | Proven | 300 seeds, 1 to 30 ids each, and the test asserts it checked more than 3,000 keys. Its first version checked none (see the review note below) |
| 6 | Every key it makes passes the server's `positionKey` check | Proven | 300 seeds |
| 7 | The server stores only keys the editor can build on: after, before and between two of them | **Broken, fixed** | `"b0"`: matched `^[0-9A-Za-z]{2,200}$`, then every editor's next reorder beside it threw `invalid order key`. Also `"a10"`, `"A0"`, `"zz"`. Fix: `positionKey` also requires `isOrderKey`. Now proven over 3,000 seeds of hostile key pairs: random base-62 up to 30 characters, well-formed integer parts with fractions that may end in "0", damaged editor keys, and boundary keys (the smallest integer, the largest, 200 and 201 characters). The test asserts each case turned up: accepted and rejected keys, keys longer than 3 characters, and pairs to build between |
| 8 | Keys stay under the server's 200-character limit however the user reorders | **Broken, open** | Swap two neighbouring layers back and forth: keys grow about one character per six moves (10 moves: 4, 100: 19, 500: 86, 1,000: 169). After 1,189 moves a key passes 200 and the server rejects that element's saves. Kept as an `it.fails` test. Owner decision: raise the limit, or rebalance keys when one gets long |
| 9 | `comparePositioned` (JS, code units) sorts like Postgres `COLLATE "C"` (UTF-8 bytes) for ids the app makes | Proven | 300 seeds, every pair, ties included, against `Buffer.compare` |
| 10 | It does so for any id the schema accepts | **Broken, fixed for new pages (slice 2)** | Page ids `"\u{10000}"` and `"\uE000"` on one position: JS puts the first after, SQL before, so `getFirstPageId` and the editor could disagree on the first page. Fix in slice 2: a page being made (a `create` page write, or a page of a Magic Resize copy) must have an id of letters, digits, `_` and `-` (`newPageIdSchema`), and JS and SQL order is proven over every such id. Pages already stored keep any id (see rule 22) |
| 11 | Every SQL sort on position is position, then id, both ascending and `COLLATE "C"` | Proven | Static check over every source file in `app`, `components`, `drizzle`, `hooks`, `lib`, `mcp` and `scripts`, with `ORDER BY` in any case and over line breaks: `PAGE_ORDER`, `getFirstPageId`, both backfills in migration 0016, `scripts/export-template.ts` |
| 12 | The database applies those sorts the same way under real concurrent writes | Unknown | Needs live Postgres; there is no `.env.local` here |
| 13 | `isOrderKey` accepts a key only if the key built after it sorts after it | **Broken, fixed** | `"a~"`: fractional-indexing reads "~" as "0", so `isOrderKey` passed it and the next key, `"a1"`, sorted before it. `positionKey` was already safe (its pattern runs first); direct callers were not. Fix: `isOrderKey` also requires base-62 |

#### Review note: rules 5 and 7 were downgraded, then re-proven

Neon's review of PR #15 (F1) found that the generator's start state was the seed itself. Park-Miller multiplies the state by 48,271 each step, so seeds 1 to 300 all started near 0. As a result, `int(0, 30)` returned 0 for every seed, so Rule 5 ran no assertions, and `int(2, 5)` returned 2 for all 3,000 seeds, so Rule 7 saw only 2-character keys. At `393eb56` both were marked Proven, which was wrong. The seed is now hashed (SHA-256) into the start state. `lib/testing/random.test.ts` checks that the first draw spreads over [0, 1) across seeds 1 to 300, and each property asserts how much it exercised.

#### Seeded breaks: every Proven rule's test fails on a break of that rule

Each break was applied to the production code, then the old tests (`393eb56`) and the new tests were run against it:

| Break | Rule | Old tests | New tests |
| --- | --: | --- | --- |
| Drop the first id of each gap | 1 | Caught | Caught |
| Fill a gap in reverse | 2, 4 | Caught | Caught |
| Keep one key fewer than possible | 3 | Caught | Caught |
| Rewrite every existing key on an insert | 5 | Rule 5 missed it (its test ran no assertions); caught by rule 3 | Rule 5 catches it |
| New keys end in "0" | 6 | Caught | Caught |
| `isOrderKey` checks only the head and integer length (misses trailing zeros and the smallest integer) | 7 | **Missed** | Caught (rule 7, rule 13 and the boundary test) |
| Fill a gap as if it had no right side | 7 (between) | Caught by rules 2 to 4 | Caught, by rule 7 as well |
| `comparePositioned` breaks id ties with `localeCompare` | 9 | Caught | Caught |
| Drop `COLLATE "C"` in `scripts/export-template.ts` | 11 | **Missed** (not scanned) | Caught |
| Add a multi-line `ORDER BY` on position without collation | 11 | **Missed** | Caught |
| Sort `getFirstPageId` descending | 11 | **Missed** | Caught |
| `isOrderKey` without the base-62 check (the code at `393eb56`) | 13 | **Missed** | Caught |
| Remove the `MAX_ELEMENTS` limit on Magic Resize copies | (F4) | **Missed**: the fixture's keys like `"a10"` failed on their own | Caught |
| Limit `pageIdSchema` to the id alphabet (the planned fix) | 10 | `it.fails` stayed green | `it.fails` turns red, as it should (slice 2 made the fix for new pages and replaced this test with proven ones) |

### Slice 2: pages (`lib/editor/page-actions.ts`, `lib/versions/content.ts`, page ids)

Checks: `lib/editor/page-actions.oracle.test.ts`, `lib/versions/content.oracle.test.ts`, the page-id tests in `lib/collab/positions.oracle.test.ts`, `lib/document/changes-payload.test.ts` and `lib/document/element-input.test.ts`. Hostile page lists: 1 to 8 pages, ties on keys (as concurrent adds make), grouped elements. Hostile versions: no page list, rows on pages the version doesn't list, rows whose data names another id, rows of a newer element type, and rows that aren't objects. The oracle works out the page order a change set leaves with `sortPages` over the result, and the version's order with plain byte order.

| # | Rule | State | Check or smallest counterexample |
| --: | --- | --- | --- |
| 14 | Adding a page puts it right after the page asked, with a valid key, and rewrites no other page's key (when keys are distinct) | Proven | 300 seeds |
| 15 | Moving a page leaves the pages in the order asked and rewrites exactly one key (when keys are distinct); the action is null only when there's nothing to move | Proven | 300 seeds, more than half of them real moves. A rule I assumed and the code doesn't keep: the key rewritten isn't always the moved page's. One step forward, the page it passes gets the new key (28 of the 168 moves on 2 to 8 pages). It's still one key, the fewest possible, so this isn't a bug |
| 16 | Deleting a page never deletes the last one, removes exactly that page, and writes out every element on it with its page and key, so undo brings all of them back | Proven | 300 seeds |
| 17 | Duplicating a page puts the copy right after it, with every element, a fresh id each, the same keys and data, and the same grouping in new groups the source doesn't use | Proven | 300 seeds; groups checked as "which pairs share a group" |
| 18 | The page shown after a delete is the next page, else the one before, and there is none only for a single page | Proven | 300 seeds, every page |
| 19 | Every page change in those actions starts from the page as it was (its background and key), so undo restores it | Proven | Checked inside rules 14 to 17 |
| 20 | A version shows each readable row exactly once: on its own page, or on the first page when its page isn't listed (or it has none); every other row is listed as skipped, none lost | Proven | 300 seeds; the test asserts each case turned up (own page, first page, skipped) |
| 21 | A version's pages come in byte order, each page's rows in z-order, with keys for exactly the rows shown | Proven | 300 seeds, against `Buffer.compare` |
| 22 | No page already stored has an id outside the new-page alphabet | Unknown | Needs live Postgres. Every page id the app makes is a UUID (`createId`, `crypto.randomUUID()` in MCP's add page, and the design's own UUID through migrations 0015 and 0016); duplicates, Magic Resize copies and version restores reuse ids already stored. Only a hand-made request could have stored another id. Checking would take `SELECT count(*) FROM design_pages WHERE id !~ '^[A-Za-z0-9_-]{1,64}$'` |

Page id fix, and who it could affect: only a request that makes a page is checked. Updates, deletes, element writes, presence and comments still take any id, so a design that already has such a page keeps loading and saving. Making that page again under its old id (undo of a delete) or copying that design with Magic Resize would now be refused, and only a hand-made request could have given a page such an id.

After Neon's review of PR #16, the version suite also generates versions with an empty page list (`pages: []`, which falls back to one page like a version from before pages), and checks that `skipped` is exactly the unreadable rows, each once. Two seeded breaks passed the first version of the test and fail the new one: an empty page list giving no page at all, and `skipped` listing each unreadable row twice.

Seeded breaks for slice 2, each caught by the new checks: a new page placed before the one asked; a move one slot off; deleting the last page; a delete that loses the first element for undo; copies keeping the source's groups; copies losing their keys; `neighbourOf` preferring the page before; version rows on unlisted pages dropped; version rows or pages left unsorted; new page ids allowed any characters again (4 tests fail).

Not yet covered: undo/redo history (`lib/editor/history.ts`), schema vs store vs MCP/WebMCP, crop and magic resize, the access matrix, export and metadata removal. `lib/table/` stays out of this effort.

## Result (fill in after the run)

```
Prompt: find every hidden rule in this project. prove each one, or show me where it breaks
Baseline: 0 rules stated with a check; 0 property/oracle suites (main e6efeba: 117 test files, 1,083 tests)
After: 22 rules stated: 16 proven, 4 broken (3 fixed, 1 open), 2 unknown; 4 property suites (main after PR #16: 122 test files)
Target: every hidden rule. Real gain: 22 rules in 2 areas (z-order keys, pages), not every rule; 4 real breaks found, 3 fixed
Why the gap: two slices covered z-order keys and pages; undo history, sync, schema vs MCP, crop, magic resize, access and export are not covered yet
Reviewed by: Gemini 4 Neon, findings closed: 8 (PR #15: 1 major, 4 minor, 1 cosmetic; PR #16: 2 minor)
Tests added: lib/collab/positions.oracle.test.ts, lib/db/position-order.test.ts, lib/editor/page-actions.oracle.test.ts, lib/versions/content.oracle.test.ts, lib/testing/random.test.ts, plus cases in changes-payload and element-input tests; fail on old code: yes
```

- After value: **22** rules stated as falsifiable sentences, each with a check that ran (from 0). **16** proven: each test fails on a seeded break of its rule. **4** broken: rule 7 (`positionKey` stored keys like `"b0"` that crash the next reorder, fixed), rule 13 (`isOrderKey` passed `"a~"`, fixed), rule 10 (JS and Postgres sort `"\u{10000}"` and `"\uE000"` differently, fixed for new pages), and rule 8 (keys pass the 200-character limit after 1,189 swaps of two layers, open). **2** unknown, both needing a live Postgres: rule 12 (the database's sorts under concurrent writes) and rule 22 (no stored page id outside the new-page alphabet). Property/oracle suites: **0 → 4**. Test files on `main`: 117 → 122.
- Real gain vs target: the target was every hidden rule (the plan estimated 40–60 rules across 6 areas, 5–6 suites and 5–15 bugs). Real: 22 rules in 2 areas, not every rule; 4 suites; 4 real breaks, 3 fixed. That is below the plan's own bug estimate (4, not 5–15).
- Why the gap: each slice went deep on one area, with seeded breaks for every proven rule, so the rules in it are known to be really checked. The other areas (undo/redo history, sync state and outbox, schema vs store vs MCP/WebMCP, crop and magic resize, the access matrix, export and metadata removal) weren't reached. Rules that need the live database stay unknown because there are no credentials on this machine.
- Review findings closed: PR #15, round 1: Neon NOT PASS, 1 major (the generator's unmixed seed made rule 5 run no assertions and rule 7 see only 2-character keys) and 4 minor, all fixed, with seeded breaks that the old tests missed. Round 2: PASS with 1 cosmetic note (PR body numbers), fixed. PR #16: PASS with 2 minor (the rule 15 qualifier; empty page lists and an exact skipped set in the version suite), fixed in this PR with seeded breaks that the old test missed.
- Tests added: `lib/collab/positions.oracle.test.ts`, `lib/db/position-order.test.ts`, `lib/editor/page-actions.oracle.test.ts`, `lib/versions/content.oracle.test.ts`, `lib/testing/random.test.ts`, and new cases in `lib/document/changes-payload.test.ts` and `lib/document/element-input.test.ts`.
- Follow-ups:
  - Rule 8 waits on the owner (Q20): raise the 200-character limit, or rebalance keys when one gets long. It stays an `it.fails` test until then.
  - Rules 12 and 22 need a live Postgres. Rule 22's check is one query (see the slice 2 ledger).
  - The areas not yet covered could each be a later slice, in this order of risk: undo/redo history, sync state and outbox, schema vs MCP/WebMCP, crop and magic resize, the access matrix, export and metadata removal.
  - `fast-check` or `@tanstack/oracles` would give shrinking for free; adding either needs the owner's OK. `lib/table/` waits on the sibling worktree.

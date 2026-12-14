# 07. find every hidden rule in this project. prove each one, or show me where it breaks

Status: planned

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

## Result (fill in after the run)

- After value:
- Real gain vs target:
- Why the gap:
- Review findings closed:
- Follow-ups:

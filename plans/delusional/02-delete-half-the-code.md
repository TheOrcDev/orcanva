# 02. delete half the codebase without breaking anything

Status: planned

Fit: partial (real dead-code/unused-export/duplication trim exists, but Orcanva is a clean 6-week-old codebase where cutting 50% without dropping features is not realistic)

## Measured baseline

- Metric:
  - Hand-written code files (`.ts`, `.tsx`, `.css`, `.mjs`; excluding `node_modules`, `.next`, `.git`, `pnpm-lock.yaml`, 17 generated `drizzle/*.sql` / 336 lines, and 4 vendored `.agents/` / 265 lines): **625 files, 83,672 lines** (**521 non-test files / 69,939 lines** + **104 test files / 13,733 lines**).
  - Dependencies in `package.json`: **53 packages** (`32` runtime `dependencies`, `21` `devDependencies`).
  - Completely unimported production files in `lib/`, `components/`, `hooks/`: **1 file** (`components/ui/kbd.tsx`, `26 lines`), plus `lib/metadata-removal/test-images.ts` (`153 lines`, test-only helper).
  - Dependencies with zero direct source/config imports: **1 runtime dependency** (`@dnd-kit/utilities`) and **1 devDependency** (`@shadcn/lint` not directly referenced; note `@tabler/icons` IS used via `node_modules/@tabler/icons` in `scripts/build-graphics.ts`, and `ws` is used by `@neondatabase/serverless` WebSocket pool in `scripts/migrate.ts`).
  - Named exports in `lib/`, `components/`, `hooks/`: **1,691 total**, of which **255** have 0 references outside their own file (e.g., dead helpers like `renderStaticPage` in `components/editor/canvas/static-page.tsx`, `customChoice` in `components/size-picker.tsx`, `tableLayoutOf`, `curvedLayoutOf`, plus unused prop/type exports) and **75** are referenced only by tests.
  - Largest hand-written files: `lib/editor/store.ts` (1,491 lines), `lib/editor/magic-resize.ts` (1,368 lines), `components/editor/canvas/workspace-stage.tsx` (981 lines), `components/ui/sidebar.tsx` (746 lines), `lib/webmcp/tools.ts` (733 lines), `lib/graphics/normalize.ts` (694 lines), `lib/agent/specs.ts` (666 lines), `lib/ai/worker.ts` (651 lines), `scripts/build-graphics.ts` (641 lines), `components/editor/panels/table-properties.tsx` (639 lines), `mcp/tools.ts` (554 lines).
- Value: **625 hand-written files / 83,672 lines / 53 packages**.
- Command or tool that produced it:
  - Python file/line walk excluding `node_modules`, `.next`, `.git`, `pnpm-lock.yaml`, `drizzle/*.sql`, `.agents/`
  - Python import-graph & named-export scanner across all `.ts`/`.tsx` files
  - `grep` verification of indirect dependency references (`@tabler/icons`, `ws`, `@dnd-kit/utilities`, `@shadcn/lint`)
- Machine and input: Linux `7.3.6-17-omarchy` x86_64, clean checkout at `4861ae4`.
- Date measured: 2026-12-14

## Delusional target

The prompt taken literally (100x, half, every, zero):

Delete **half the hand-written codebase** (**~41,836 lines** removed, down to ~41,836 lines) without breaking any feature, test, build, or route output.

Where the target is real, and where it is not (one or two lines):

Deleting 50% is **not real** without cutting shipped user features — Orcanva is only 217 commits old, has 0 legacy rewrite layers, and only 1 unimported component file today. Deleting **dead exports, unused packages, duplicated UI/MCP/WebMCP/property-panel boilerplate, and unused shadcn scaffolding** (e.g., unused sub-components in the 746-line `components/ui/sidebar.tsx` if not needed, or dead helpers) is real.

## Likely real gain

- **Estimated:** **3%–8% of hand-written code (~2,500–6,500 lines)** removed, 1–5 dead files removed, 1–2 unused packages removed (`@dnd-kit/utilities`, plus verifying `@shadcn/lint` and `ws` under Node 24's built-in `WebSocket`), and 150–230 dead exports eliminated.

## Steps

1. **Capture golden behavior baselines.** Save test output (`vitest run`), typecheck output, lint output, static route list + prerendered HTML hashes from `.next/server/app/**/*.html` (all 46 static pages), and `next build` route manifest to `/tmp/orcanva-baseline/` for byte-for-byte comparison after each batch.
2. **Run a dedicated dead-code analyzer (`knip` or TypeScript compiler unused-export pass).** Run `pnpm dlx knip` (read-only) to get an authoritative list of unused files, unused exports, unused types, and unused dependencies; cross-check against indirect references (`scripts/build-graphics.ts`, `Dockerfile`, `next.config.ts`, `oxlint.config.ts`, `drizzle/`).
3. **Batch 1 — Unused packages & dead files.** Remove confirmed unused files (e.g., `components/ui/kbd.tsx`) and confirmed unused packages (`@dnd-kit/utilities`, and verify whether `@shadcn/lint` is invoked by `ultracite` or redundant). Run `lint`, `typecheck`, `vitest run`, `next build`, and diff prerendered HTML hashes. One commit.
4. **Batch 2 — Dead exports & dead internal helpers.** Un-export or delete genuinely dead functions/constants/types (e.g., `renderStaticPage` and other verified 0-caller helpers among the 255 zero-ref exports) without touching test-only exports unless the underlying production symbol is dead. Run full checks + HTML diff. One commit per directory (`components/`, `lib/`, `hooks/`).
5. **Batch 3 — Deduplicate shared logic.** Consolidate duplicated code across `mcp/tools.ts` (554 lines) vs `lib/webmcp/tools.ts` (733 lines), duplicated property-panel wrappers in `components/editor/panels/`, and redundant wrappers in `lib/editor/`. Keep `components/ui/` upstream-compatible unless explicitly approved by the owner. Run full checks + HTML diff after each commit.
6. **Re-count and report.** Run the exact same Python LOC/file/package counter and report exact lines, files, and dependencies removed vs the 50% target.

## Risks and guardrails

- Risk: Deleting indirectly loaded packages (`@tabler/icons` read from disk by `scripts/build-graphics.ts`, `ws` needed if Neon serverless runs outside Node 24 built-in WebSocket, `@shadcn/lint` if loaded dynamically by `ultracite/oxlint/shadcn`) or deleting public/template/API exports used at runtime.
- Guardrail (from `references/02-delete-half-the-code.md`):
  - **Byte-for-byte identical output** verified via SHA-256 diff on all 46 prerendered static HTML pages and build manifests — never by eye.
  - Tests (`vitest run`), `ultracite check`, `typecheck`, and `next build` stay green after **every** batch, not just at the end.
  - Small batches, one commit each, independently revertible.
  - Prove "unused" with tooling (`knip` + `tsc` + build), never by gut feel.
  - Never delete something merely because tests do not cover it.
  - Ask the owner before deleting any public API, migration, template, or user-visible feature.
- Rollback: Every batch is an isolated commit; `git revert <sha>` restores any deleted code immediately.

## Effort

**M** — Running `knip`, verifying indirect usages, deleting in small verified batches, and checking prerendered HTML hashes across 625 files takes methodical care, especially around `mcp/` + `lib/webmcp/` deduplication.

## Proof to show when done

- Before: `625` hand-written files, `83,672` lines, `53` packages, `255` zero-ref exports, SHA-256 manifest of 46 static HTML pages.
- After: Exact new file/line/package/export counts + `diff` proving 46/46 prerendered pages and all 975 tests remain identical.
- Test that fails on the old code: A dead-code/unused-export CI check (`knip` or `oxlint` unused-exports check) that fails on the pre-cleanup commit (`4861ae4`) and passes after cleanup.
- Reviewer (different model) and findings: Opposite model family (Claude Opus 5.5 ↔ Gemini 4 Neon) audits every deletion commit, verifies indirect usages (`Dockerfile`, `scripts/`, `oxlint`), and re-runs tests + build + HTML hash diff.

## Result (fill in after the run)

- After value:
- Real gain vs target:
- Why the gap:
- Review findings closed:
- Follow-ups:

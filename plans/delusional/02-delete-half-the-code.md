# 02. delete half the codebase without breaking anything

Status: done (slice 1: unused files and packages, PR #28; slice 2: unused exports and types, PR #29; slice 3: what Tailwind reads, PR #30; closing audit and Result, this PR)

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

## Run log

### Re-measured baseline (`f266245`, 2026-12-15)

The codebase has grown since `4861ae4` (plans 03 to 01 added tests, gates and scripts), so the counts are taken again with the same walk: `.ts`, `.tsx`, `.css` and `.mjs` files, leaving out `node_modules`, `.next`, `coverage` and the vendored skills in `.agents/` and `.claude/`. At `4861ae4` this walk gives 624 files / 83,665 lines, one file and 7 lines under the plan's 625 / 83,672, whose script isn't in the repo.

|  | `4861ae4` | `f266245` |
| --- | --: | --: |
| Hand-written files | 624 | 689 |
| Lines | 83,665 | 93,561 |
| Of which tests | 104 files / 13,733 lines | 133 files / 18,217 lines |
| Packages (runtime + dev) | 53 (32 + 21) | 54 (34 + 20) |

`next build` prerenders 46 routes: 20 HTML pages, the rest share images, icons, `robots.txt` and the sitemap. `.next/server/app` holds 594 files.

`knip` 5.88.1, read-only, before any config:

- **Unused files (16):** `components/ui/kbd.tsx`; 7 scripts (`scripts/migrate.ts` and 6 bench, soak and sweep scripts); 8 files of the vendored shadcn skill (4 each in `.agents/skills/` and `.claude/skills/`).
- **Unused dependencies:** `@dnd-kit/utilities`; dev `@shadcn/lint` and `@tabler/icons`.
- **Unlisted:** `postcss` (from `postcss.config.mjs`).
- **Unused exports:** 167, and 116 exported types (batch 2, next slice). These are the counts with `lib/db/schema.ts` as an entry, as drizzle-kit uses it. With knip's drizzle plugin off and no such entry they are 174 and 122: 7 live tables and enums (`designPresence`, `designVersionKind`, `designComments`, `commentMentions`, `assetStatus`, `assetOrigin`, `brandKitItemKind`) and 6 `*Row` types are reported only because nothing imports them but drizzle-kit (found in Neon's review of PR #28).

### Slice 1: unused files and packages

Each item knip listed, checked by hand:

| Item | Verdict | Proof |
| --- | --- | --- |
| `components/ui/kbd.tsx` (26 lines) | **Dead, deleted** | No import anywhere (`grep -rn "ui/kbd"` finds nothing, nor does `Kbd`). The `data-[slot=kbd]` selectors in `input-group.tsx` and `tooltip.tsx` only style a kbd if one is passed in, and none is. `pnpm dlx shadcn add kbd` brings it back if a shortcut hint is ever wanted. |
| `@dnd-kit/utilities` | **Dead, removed** | Nothing imports it; `page-strip.tsx` and `layers-panel.tsx` import only `@dnd-kit/core` and `@dnd-kit/sortable`. Both of those list it as their own dependency, so the lockfile still installs the same 3.2.2 for them. |
| `scripts/migrate.ts` | Used | The Dockerfile bundles it with esbuild for the migration step. Now a knip entry. |
| `scripts/bench-*`, `soak-*`, `sweep-*` | Used | The measurement tools of plans 01 and 06, run by hand with `node --import tsx` and cited in those ledgers. Now knip entries. |
| Vendored skill files | Kept | Managed by `skills-lock.json`; oxlint and oxfmt already ignore them. Ignored by knip. |
| `@shadcn/lint` | Used | `oxlint.config.ts` loads it by name through `shadcn.jsPlugins` from `ultracite/oxlint/shadcn`; knip doesn't follow the computed value. Ignored by knip. |
| `@tabler/icons` | Used | `scripts/build-graphics.ts` reads its SVGs from `node_modules/@tabler/icons`. Ignored by knip. |
| `postcss` | Not needed | `postcss.config.mjs` names only `@tailwindcss/postcss`; Next.js resolves its own `postcss` 8.5.23 to run it. Ignored by knip. |

Knip's drizzle plugin runs `drizzle.config.ts`, which throws without `DATABASE_URL`. So the plugin is off, and the config and the schema it names (`lib/db/schema.ts`) are plain entries. `drizzle-kit` stays used through the `db:*` scripts.

**Tailwind was reading the plans.** Tailwind v4 scans every file git doesn't ignore, markdown included. This ledger first quoted the 6 classes `kbd.tsx` used, and that alone brought 3 of them back into the shipped stylesheet (found in Neon's review of PR #28). `app/globals.css` now leaves `plans/` and `docs/` out (`@source not`). `tailwind-sources.test.ts` asks Tailwind's own compiler and scanner, the ones `next build` runs, which files they read. On this branch none is in `plans/` or `docs/`; with the old `globals.css` the test fails and lists 19.

**Same output, checked.** `pnpm build` on `main` (`11a6b0c`) and on this branch, then every output compared:

- `.next/server/app`: 594 files on each side, with the same names. 450 are byte-identical.
- 122 differ only in the build ID, which Next.js draws at random each build, and in the name of one CSS file.
- The last 22 are `page.js.nft.json` traces. Their file lists are identical, and each holds the hash of a `page_client-reference-manifest.js` that differs only in that CSS file name.
- `.next/static`: all 56 JavaScript chunks and the 44 other assets (fonts, images, WebAssembly, a source map) have the same names and SHA-256. The 3 build-ID manifests are identical apart from their folder name, and 2 of the 3 CSS files are identical.
- The main CSS file shrinks by 1,438 bytes and 7 classes. No class is added.
  - 1,012 bytes are the 6 classes only `kbd.tsx` used: a height and a min-width of 5.5, its input-group background, and 3 tooltip-content colours. Building with `kbd.tsx` put back gave `main`'s CSS file name again (`0b0k4bwr7l6kx.css`), so those 6 came from the deletion alone.
  - 426 bytes are `drop-shadow`, which only `docs/decisions/0001/brief.md` mentioned. The only `drop-shadow` in code is the SVG filter function that `lib/export/server-png.ts` writes, which isn't a class.

So the pages are identical once the random build ID and the CSS name are set aside, but not byte for byte. The plan's byte-identical guardrail can't hold for any deletion that drops a Tailwind class, because the stylesheet's name is a hash of its content.

**Counts after** (same walk):

|  | `main` | this branch | change |
| --- | --: | --: | --: |
| Hand-written files | 689 | 689 | 0 (−1 `kbd.tsx`, +1 test) |
| Lines | 93,561 | 93,617 | +56 |
| Of which non-test | 75,344 | 75,322 | −22 (−26 `kbd.tsx`, +4 in `globals.css`) |
| Of which tests | 18,217 | 18,295 | +78 (`tailwind-sources.test.ts`) |
| Runtime dependencies | 34 | 33 | −1 |
| devDependencies | 20 | 21 | +1 (`knip`, for the check) |

**Tests that fail on the old code.** `tailwind-sources.test.ts` (above), and `pnpm knip` (a new step in CI's "Lint, typecheck, test" job, set up in `knip.jsonc`) reports unused files, dependencies, unlisted packages, binaries and unresolved imports. With `kbd.tsx` and `@dnd-kit/utilities` put back it lists both and exits 1; on this branch it exits 0. `knip` is pinned to 5.88.1 as a devDependency, so CI runs it from the lockfile rather than downloading it.

`pnpm lint`, `pnpm typecheck`, `pnpm test:coverage` (134 files, 1,215 passed and 1 expected fail), `pnpm coverage:check`, `pnpm build` (every stage, 46/46 pages) and `pnpm build:check` pass.

**Not in this slice.** Exports (batch 2) and duplicated code (batch 3). The README row is updated when the plan closes.

After Neon's review of PR #28 (PASS, 2 minor), both were fixed in the same PR:

- **F1:** `lib/db/schema.ts` is a knip entry, so batch 2 starts from 167 unused exports and 116 types, not 174 and 122.
- **F2:** Tailwind no longer scans `plans/` or `docs/`, with a test that fails on the old `globals.css`. The CSS numbers above are measured again against `main`: 1,438 bytes and 7 classes, of which 1,012 bytes and 6 classes are `kbd.tsx`'s. The first version said 1,012 bytes, but the ledger it shipped with brought 3 of those classes back (818 bytes really dropped, per Neon), and it called the 100 unchanged static files "JavaScript chunks" when 56 are.

### Slice 2: unused exports and types

`knip` (with `lib/db/schema.ts` as an entry) listed 167 unused exports and 116 unused exported types on `main` (`9f97c31`). Four folders stay as they are, 72 of them:

- `components/ui` (58): the shadcn CLI owns these files, and they keep every part upstream exports so `shadcn add` stays drop-in.
- `lib/table` (7): owner decisions are pending on the tables code.
- `lib/auth` (4) and `lib/email` (3): out of this effort's scope. **These two ignores are temporary.** They mute the export checks for the whole folders, so a new dead export there passes knip too (Neon's review of PR #29). All 7 symbols are used in their own file and only need `export` taken off: `API_TOKEN_BYTES` and `API_TOKEN_DISPLAY_PREFIX_LENGTH` (`lib/auth/api-token.ts`), `GUEST_DESIGNS_PER_HOUR` (`lib/auth/new-design.ts`), `DesignAccess` (`lib/auth/access.ts`), `CommentMention` (`lib/email/comment-mention.ts`), `OutgoingEmail` (`lib/email/send.ts`) and `ShareInvite` (`lib/email/share-invite.ts`). Follow-up: un-export them and drop both ignores once auth and email are in scope.

That leaves 211 (102 exports, 109 types). The proof is the compiler's, in two steps:

1. Take `export` off all 211. Whatever another file still uses fails `pnpm typecheck`: one did, `browserToolDeps`, which `hooks/use-webmcp.ts` loads with `import()` inside `Promise.all`, a pattern knip can't follow. It is exported again, tagged `@public` with that reason.
2. Then `tsc --noUnusedLocals` lists what isn't used in its own file either, so it is used nowhere. It found 8, and a second run after deleting them found nothing more:

| Symbol | Where | Why it was dead |
| --- | --- | --- |
| `displayText` | `components/editor/canvas/text-node.tsx` | A copy of the one in `lib/text/fit.ts`, which is used |
| `downloadSize` | `lib/ai/models.ts` | Never called since it was written (`git log -S "downloadSize("` finds no call) |
| `isInTransaction` | `lib/editor/history.ts` | Never called (`git log -S` finds no call) |
| `konvaFontStyle` | `lib/fonts/catalog.ts` | Its last call went when text started using its own layout (`a82d77c`) |
| `PhotoOutline`, `PhotoGlow`, `PhotoShadow` | `lib/document/schema.ts` | Types nothing names; `PhotoEffects` covers them |
| `isAssetReferenced` | `lib/db/queries/assets.ts` | **Kept.** Nothing calls it, but `DEVELOPMENT.md` documents it, and its comment makes it the check any cleanup or library delete must run first. It guards against deleting data, so it is exported again with `@public` and that reason. Deleting it is the owner's call. |

Three re-exports nothing imported are gone too: `COPY_SUFFIX` and `copyDesignName` from `lib/db/queries/duplicate.ts` (its test imports them from `lib/document/copy-name` directly), and `AiTask` from `lib/ai/client.ts`. The other 199 are still used in their own file and are no longer exported.

**Same output, checked.** `pnpm build` on `main` and on this branch:

- `.next/static`: all 106 files have the same names and SHA-256, so the JavaScript and CSS browsers get are byte for byte the same.
- `.next/server/app`: 594 files on each side. 478 are byte-identical, and 100 differ only in the random build ID.
- The other 16 are 8 server entry files (the studio and settings pages and the MCP route) and their traces. They point at 13 server chunks whose names changed.
- Compared token by token, those 13 chunks differ only in module IDs and their own file names, with no code changed: production bundling already left the unused exports out.

**Counts after** (same walk):

|  | `main` | this branch | change |
| --- | --: | --: | --: |
| Lines | 93,617 | 93,605 | −12 (−18 deleted, +6 of comments on the 2 kept exports) |
| Unused exports + types (knip) | 283 | 72 | −211, all 72 in the 4 folders above |

The −12 is the honest size of it. Un-exporting removes a keyword, not a line, and only 8 of 283 symbols turned out to be dead code. The rest were helpers and types exported for no reader.

**Test that fails on the old code.** `pnpm knip` now checks every issue type, exports and types included, with the 4 folders above in `ignoreIssues` with their reasons. On `main` it fails with 102 unused exports and 109 types; on this branch it passes. A new unused export now fails CI.

`pnpm lint`, `pnpm typecheck`, `pnpm test:coverage` (134 files, 1,215 passed and 1 expected fail), `pnpm coverage:check`, `pnpm build` (every stage, 46/46 pages) and `pnpm build:check` pass.

**Not in this slice.**

- Exports only tests use. Knip counts tests as users; `knip --production` lists 68 exports and 9 types (12 in `lib/collab`, 9 in `lib/editor`). A helper kept for its test isn't dead until someone has looked at that test.
- Duplicated code (batch 3).

After Neon's review of PR #29 (PASS, 1 minor), fixed in the same PR:

- **F1:** the `lib/auth` and `lib/email` ignores are marked temporary in `knip.jsonc` and above, with the 7 symbols to un-export and the follow-up to drop them.

### Slice 3: what Tailwind reads

Slice 1 kept `plans/` and `docs/` out of Tailwind's scan. It still read 57 other files no page is built from: the vendored skills in `.agents/` and `.claude/` (their docs and showcase files) and every other markdown file (`README.md`, `mcp/README.md`, `AGENTS.md`, `CLAUDE.md`, `DEVELOPMENT.md`, the PR template). `app/globals.css` now leaves those out too (`@source not "../.agents"`, `"../.claude"`, `"../**/*.md"`). Tailwind's scan goes from 943 files to 886.

**What the stylesheet loses.** `pnpm build` on `main` (`b778609`) and on this branch, then the main CSS file compared rule by rule:

|              |  `main` | this branch |                         change |
| ------------ | ------: | ----------: | -----------------------------: |
| Bytes        | 180,064 |     167,891 |                −12,173 (−6.8%) |
| Gzip −9      |  27,562 |      25,599 |                         −1,963 |
| Brotli −q 11 |  22,326 |      20,757 |                         −1,569 |
| Rules        |   1,736 |       1,655 | 83 gone, 2 changed, none added |

- **47 utility classes** (the 81 utility rules among the 83). Among them: the shadcn skill's demo colours (`bg-blue-500`, `text-emerald-600` and others), its `scroll-fade` and `shimmer` utilities, `font-bold`, `space-y-4`, `w-10`, `pr-4`, `hover:bg-accent` and `z-[999]`. The slice 2 estimate of 67 counted 20 decimal numbers from CSS values as classes; 47 is the real count.
- **The keyframes only those utilities used**: 4 `scroll-fade-reveal-*` and `tw-shimmer`.
- **The 2 changed rules only lose declarations.** The theme `:root` loses 23 variables only those classes referenced, such as `--color-blue-500`, `--radius-md`, `--shadow-sm` and `--font-weight-bold`. The properties layer loses 3 (`--tw-border-spacing-x`, `-y`, `--tw-space-y-reverse`), and their 3 `@property` rules go too.

**No page uses them, checked the way Neon checked `drop-shadow`:**

- **Not written anywhere in the code.** Each of the 47 was searched as a whole token in `app`, `components`, `lib`, `hooks`, `mcp`, `public`, `assets`, `scripts`, `types`, `drizzle`, `proxy.ts` and `next.config.ts`: no hits. That matches Tailwind, which still reads all of those and generates none of the 47.
- **Not built at runtime.** No `className` is a template literal. No `-${` interpolation in the code makes a class (the 8 there build ids, keys and variant names). No class string is concatenated, and nothing sets `classList` or `className` by hand.
- **The 23 variables aren't read.** Each is only defined, in `globals.css`'s `@theme inline`, which inlines the values into the utilities that use them. None of them appears in the branch's CSS or any of its JavaScript chunks. On `main`, `--radius-md`, `--shadow-sm` and `--color-warning` appear in no JavaScript either.

**Everything else is the same.** All 103 other files in `.next/static` (56 JS chunks, 44 assets, 3 build-ID manifests) are identical, and so are the other 2 CSS files and all 876 server chunks. In `.next/server/app`, 450 files are byte-identical, 122 differ only in the build ID and the CSS file name, and 22 traces differ only in the hash of a manifest that names the CSS file. The HTML class lists don't change; only the stylesheet does.

**Test that fails on the old code.** `tailwind-sources.test.ts` now also requires that no file in `.agents/` or `.claude/`, and no `.md` file, is among those Tailwind's scanner reads. With `main`'s `globals.css` it fails and lists 57 files; on this branch it passes.

`pnpm lint`, `pnpm knip`, `pnpm typecheck`, `pnpm test:coverage` (134 files, 1,215 passed and 1 expected fail), `pnpm coverage:check`, `pnpm build` (every stage, 46/46 pages) and `pnpm build:check` pass. Lines: 93,605 → 93,614 (+9: 5 in `globals.css`, a net 4 in the test). This slice removes shipped bytes, not source lines.

**Not done.** Exports only tests use (68 and 9 types) stay. Each needs its test looked at, so it isn't cheap, and removing them changes no shipped byte.

### Closing audit: is there another slice?

Batch 3 (deduplication) was the plan's biggest hope, most of its 2,500–6,500 line estimate. Measured with `jscpd` 4.0.5 (read-only, `pnpm dlx`) over `app`, `components`, `lib`, `hooks` and `mcp`, leaving out tests and `components/ui`:

| Threshold            | Clones | Duplicated lines | Share |
| -------------------- | -----: | ---------------: | ----: |
| 10 lines / 70 tokens |     16 |    281 of 76,675 | 0.37% |
| 5 lines / 40 tokens  |    105 |  1,186 of 76,718 | 1.55% |

- Merging a clone removes one side at best, so batch 3 can't remove more than about 600 lines (0.6%), and less once each shared helper is written.
- The largest pairs are marketing pages (`background-remover` and `magic-eraser` share 41 lines), the comments and versions request helpers (28), and the graphic and image property panels (21).
- `mcp/tools.ts` (673 lines) and `lib/webmcp/tools.ts` (733 lines) share only 50 lines of clones. They describe the same tools to two different hosts, with different dependencies, rather than repeating code.
- Every one of those merges touches a working feature for a few dozen lines, and its output would have to be proven unchanged page by page. That isn't worth a slice here, so plan 02 closes without batch 3.
- Exports only tests use (68 exports and 9 types, `knip --production`) stay, as slice 2 says: each needs its test judged, and no shipped byte changes.

## Result

```
Prompt: delete half the codebase without breaking anything
Baseline: 689 hand-written files, 93,561 lines (75,344 non-test), 54 packages (34 + 20 dev) at f266245; knip: 1 unused file, 1 unused dependency, 167 unused exports, 116 unused types; main CSS file 181,502 bytes (plan's own count at 4861ae4: 625 files, 83,672 lines, 53 packages)
After: 689 files, 93,614 lines (75,314 non-test, -30; tests +83), 54 packages (33 + 21 dev) at 95acd3a; 44 lines of dead code deleted (kbd.tsx and 7 symbols), 3 unused re-exports gone, 199 symbols no longer exported, @dnd-kit/utilities removed; knip: 0 unused outside 4 folders left alone on purpose (72 exports there); main CSS 167,891 bytes (-13,611, -7.5%; gzip 27,706 -> 25,599); client JavaScript byte-identical throughout
Target: delete 50% of the code (about 46,800 lines of 93,561) with identical behaviour. Real gain: under 0.05% of the lines deleted (44 of 93,561), 0.04% fewer non-test lines net, 1 runtime package fewer, 7.5% less CSS shipped, and CI now fails on any new unused file, dependency or export
Why the gap: the codebase is young and clean; knip found 1 dead file and 8 dead symbols in 93,561 lines, duplication is 0.37-1.55%, and the rest is working features, which the plan forbids deleting; the shipped CSS was the one place with real waste, from docs Tailwind read
Reviewed by: Gemini 4 Neon, findings closed: 3 (PR #28: 2 minor; PR #29: 1 minor; PR #30: none)
Tests added: 2 fail on the old code (pnpm knip in CI, set up in knip.jsonc: fails on f266245 with the dead file and dependency, then on 9f97c31 with 102 exports and 109 types; tailwind-sources.test.ts: fails on main's globals.css with 19, then 57 files Tailwind shouldn't read)
```

- After value:
  - Deleted: `components/ui/kbd.tsx` (26 lines); 7 symbols nothing used (`displayText` in `text-node.tsx`, `downloadSize`, `isInTransaction`, `konvaFontStyle`, `PhotoOutline`, `PhotoGlow`, `PhotoShadow`, 18 lines with their blank lines); 3 re-exports nothing imported; the `@dnd-kit/utilities` dependency.
  - Un-exported: 199 symbols that only their own file uses.
  - Shipped CSS: the main stylesheet lost 54 classes no page uses (kbd.tsx's 6, `drop-shadow` and the skills' 47), their keyframes and 23 theme variables.
  - Same output, checked after every slice: client JavaScript byte-identical; prerendered pages identical apart from the random build ID and the CSS file name; server code identical apart from module IDs.
- Real gain vs target: the target was half the code, about 46,800 lines. Real: 44 lines deleted and 30 fewer non-test lines net, which is under 0.05% and 0.04%. Counting the new tests, the repo has 53 more lines than before. The gains that matter are elsewhere: 7.5% less CSS in every page load, an accurate export surface (283 unused exports and types down to 72, all in folders kept on purpose), and a CI check that stops dead code coming back.
- Why the gap: there was very little to delete. Knip, the compiler and the build agree on 1 dead file, 1 dead dependency and 8 dead symbols. Duplication is 0.37–1.55% (closing audit). Everything else is a working feature, and the plan rules out deleting those. The plan's own estimate (3–8%) was already about 6 to 17 times short of the prompt, and it relied mostly on deduplication that turned out not to exist.
- Not done, stated plainly: batch 3 (deduplication, about 600 lines at most) and exports only tests use (77).
- Review findings closed: PR #28 PASS with 2 minor (the Drizzle schema as a knip entry; markdown in Tailwind's scan, and the CSS numbers re-measured). PR #29 PASS with 1 minor (the `lib/auth` and `lib/email` ignores marked temporary). PR #30 PASS with none.
- Follow-ups:
  - Once auth and email are in scope, un-export their 7 local-only symbols and drop the 2 temporary knip ignores.
  - The owner's call: delete `isAssetReferenced` (unused, but the documented check before any asset delete) or wire it into a cleanup.
  - Unused shadcn parts in `components/ui` (58 exports) stay, so `shadcn add` stays drop-in.

---
name: orcanva-review-and-gates
description: Use when opening, reviewing or merging an Orcanva pull request, adding a test that must fail on the old code, timing or benchmarking code, or touching CI gates (coverage floors, build gates, format gates, knip, the Review block). Lessons from plans 03, 05, 09, 01 and 02.
---

# Orcanva review and gates

How changes get proven and merged here. Every rule below cites the PR, commit or test where it was learned. The commands for each gate are in [references/gates.md](references/gates.md).

## Rules

- The model that wrote a change never reviews it: Claude's work goes to a Gemini model and the other way round. On PR #10, Neon found 3 major and 2 minor bugs that the author's 15 tests passed. The protocol is [docs/cross-model-review.md](../../../docs/cross-model-review.md).
- Every PR body ends with the `## Review` block. `Verdict: pending` fails the "Review block" check on purpose. Set `Verdict: PASS` by editing the PR body only after the reviewer passes it; the check re-runs on the edit, and a red run from before the edit no longer matters (PR #10, [lib/review/meta.ts](../../../lib/review/meta.ts)).
- A bug fix comes with a test that fails on the fix's parent commit and passes on the fix. Run both before you claim it. Plan 09 went from 0 to 16 proven tests this way (PRs #12, #13 and #14); a test that only imports the new module proves nothing (`5e8cd88`).
- A gate is proven by a seeded fault: break the thing on purpose and watch the gate fail. PR #17's review found checks that passed without checking anything, and PR #18's found coverage floors raising false alarms on a 0-of-0 branch count.
- Every limit in a gate comes from a measurement plus a stated rule, and a unit test holds the config to that rule. Lower one only in a reviewed PR that says why ([scripts/coverage-floors.json](../../../scripts/coverage-floors.json), PR #18).
- A new directory under `lib/` needs its own coverage floor, measured with `node scripts/check-coverage.ts --print-floors <commit>`, or `pnpm coverage:check` fails (PR #18).
- Run the full `pnpm test:coverage` before `pnpm coverage:check`. A coverage run of one file rewrites `coverage/coverage-summary.json` with that file alone, and the check fails on every other directory ([scripts/check-coverage.ts](../../../scripts/check-coverage.ts)).
- A timing test compares two workloads of the same code in one process (a ratio), never a wall-clock budget. A 1-second budget passed alone and failed in the full coverage run (PR #25, [linked-sets.test.ts](../../../lib/editor/linked-sets.test.ts)).
- Interleave the rounds of a timing test and keep each workload's quickest run, so a slow moment hits both sides (PR #25 review).
- Put a timing test in its own file when other tests would warm the code first: Vitest gives each file fresh modules. In a shared file the old CRC loop measured 2.0–2.2× instead of 1.0× (PR #26, [crc32-speed.test.ts](../../../lib/export/crc32-speed.test.ts)).
- Under coverage, V8 counts every function call, so inline helper calls in the hot loop of a timing test or the ratio drowns (PR #26).
- Report a one-off (cold) and a warmed-up time separately. V8's tier-up made the old CRC-32 loop 2.3× faster mid-run, and a 12× headline was mostly that (PR #26 review).
- A gain is claimed only from repeated runs on both sides. A single bench varied by about 30% with no code change in plan 01's baseline (PR #25).
- A refactor or deletion that should not change behaviour is checked on the build output, not by eye. Build both commits and compare `.next/static` and `.next/server` file by file. Set aside only the random build ID and the CSS file name, and explain every other difference (PRs #28, #29 and #30).
- `pnpm knip` fails on any unused file, dependency or export. When knip can't see a real use, such as a module loaded with `import()` inside `Promise.all`, mark the export `/** @public */` with the reason rather than widening an ignore (PR #29, `browserToolDeps`).
- Knip's drizzle plugin runs `drizzle.config.ts`, which throws without `DATABASE_URL`. The plugin is off and the config and `lib/db/schema.ts` are plain entries, or 7 live tables and enums look unused (PR #28, [knip.jsonc](../../../knip.jsonc)).
- Tailwind v4 reads every file git tracks, Markdown included, and ships any class it finds there. Docs, plans and agent skills stay out of the scan; a class name quoted in a plan had put 3 deleted classes back (PRs #28 and #30, [tailwind-sources.test.ts](../../../tailwind-sources.test.ts)).
- Install with the pnpm that CI and the Dockerfile pin (11.28.9). While preparing PR #28, an older pnpm rewrote about 1,300 lockfile lines for a one-package change ([ci.yml](../../../.github/workflows/ci.yml)).
- Runtime numbers that need the live app (canvas FPS, sync latency, database time) are written down as "not measurable" here, never estimated. There is no `.env.local` and no credentials, and none get created (plan 05, PR #17).
- Never push to `main`: every change goes through a PR, the other model's review, a PASS verdict, green checks and a squash merge. Merging deploys production, so every PR must be safe to ship ([plan 10](../../../plans/delusional/10-lessons-into-skills.md)).

## Open questions

- Should `main` require the Review block check through branch protection or a ruleset? Today nothing requires it, and a PR can edit the workflow that checks it. Only the owner can change those settings; the options are under "Limits" in [docs/cross-model-review.md](../../../docs/cross-model-review.md).

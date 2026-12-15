# 10. turn everything we learned into skills and push it to main

Status: in progress (slice 1: the checker and the first skill)

Fit: good (0 project-specific skills exist today in `.agents/skills/` while hard-won architecture and bug lessons live in a 48 KB prose `DEVELOPMENT.md` and 34 `fix(...)` commits; **push to `main` is strictly gated on explicit owner OK**)

## Measured baseline

- Metric:
  - Project-specific skills in `.agents/skills/`: **0** (`.agents/skills/` currently contains only **2 vendored upstream skills**: `shadcn` and `ultracite`, managed by `skills-lock.json`).
  - Skill validation / relative-link checker scripts in the repo: **0**.
  - Existing project documentation: `AGENTS.md` (167 lines, generic Next.js + Ultracite rules) and `DEVELOPMENT.md` (227 lines / `48,364 bytes` of dense narrative prose, not organized by task or backed by failure-to-rule citations).
- Value: **0** Orcanva-specific skills; **0** link-checked skill docs; **2** third-party vendored skills (`shadcn`, `ultracite`).
- Command or tool that produced it:
  - `ls -la .agents/skills/`
  - Read `skills-lock.json` and `AGENTS.md`
  - `ls -la DEVELOPMENT.md` (`48,364 bytes`)
- Machine and input: Linux `7.3.6-17-omarchy` x86_64, clean checkout at `4861ae4`.
- Date measured: 2026-12-14

## Delusional target

The prompt taken literally (100x, half, every, zero):

Turn **everything** learned from Orcanva's history and the delusional-prompts runs into concise, link-checked project skills (every rule tied to the real failure that motivated it) and **push it to `main`**.

Where the target is real, and where it is not (one or two lines):

Distilling verified failures, gates, and invariants into 3–5 sharp project skills is **100% real** — and should run **last**, after the other picked plans finish so their real findings feed into it. **Autonomous pushing to `main` is NOT allowed here:** agents on this repo never push to `main`, merge, or release on their own, so execution MUST stop on a branch/PR and ask for the repo owner's explicit OK before any push to `main`.

## Likely real gain

- **Estimated:** **3–5 focused, short Orcanva skills** (e.g., `orcanva-editor-invariants`, `orcanva-collab-and-versions`, `orcanva-exports-and-media`, `orcanva-review-and-gates`) where every rule cites a real commit/bug/oracle finding, 100% of relative links resolve via script, zero secrets or private machine paths appear, and future Claude Opus 5.5 / Gemini 4 Neon sessions avoid repeating already-paid mistakes.

## Steps

1. **Wait until the user's picked delusional-prompt plans have finished and been reviewed.** Collect every verified lesson: real bug fixes (from `git log`, PR #8, the table oracle in `/home/orcdev/projects/orcanva-71fae85a`, and any bugs found in plans 04, 06, 07, 09), every empirical gate added (plan 05), and every architectural decision recorded (plan 08).
2. **Group lessons into 3–5 task-scoped project skills under `.agents/skills/` (or a location approved by the owner — note `oxlint.config.ts` ignores `**/.agents/skills`).**
   - Keep each `SKILL.md` short with a plain-English `description` saying exactly when to load it, and move detailed tables/examples into `references/`.
   - Cut any rule that cannot cite the concrete failure, commit SHA, PR, or oracle finding that created it.
3. **Write a deterministic skill checker script (`scripts/check-skills.ts` + test).** Verify automatically:
   - YAML frontmatter parses (`name`, `description` non-empty).
   - Every relative Markdown link resolves to an existing file.
   - Zero secrets, tokens, emails, private `/home/...` or `/Users/...` paths, machine hostnames, or personal data appear anywhere in the skills.
4. **Run the skill checker, `pnpm lint`, `pnpm typecheck`, and `pnpm test`.** Record exact skill count, rule count, and links checked.
5. **STOP before pushing to `main` — require explicit owner OK.**
   - Do **NOT** push directly to `main`, merge, or release autonomously.
   - Open a PR (or leave on the feature branch for review) after opposite-model review, show the owner the skill summary and verification counts, and **explicitly ask for the owner's OK** before any push to `main` or merge.

## Risks and guardrails

- Risk: Writing generic advice ("write clean code") with no real failure story; accidentally leaking local paths (`/home/orcdev/...`), machine names (`Warchief`), or internal session IDs into committed skills; violating repo policy by pushing directly to `main` without explicit owner approval.
- Guardrail (from `references/10-lessons-into-skills.md` + repo policy):
  - **Every rule carries the real failure behind it.** A rule with no failure story gets cut.
  - **Zero secrets, tokens, private paths, machine names, or personal data** — checked programmatically.
  - **100% of relative links must resolve**, verified by script.
  - **Short `SKILL.md`** with plain-English trigger description; detail lives in `references/`.
  - **NEVER push to `main` or merge without the repo owner's explicit OK.** Default to a branch/PR and stop.
- Rollback: Pure Markdown skills + checker script; reverting the branch/PR leaves runtime code completely untouched.

## Effort

**S** — Once the earlier runs produce their reports and proof logs, distilling verified lessons into 3–5 tight skills with an automated link/hygiene checker is quick and clean.

## Proof to show when done

- Before: `0` Orcanva-specific skills in `.agents/skills/`, `0` skill link/hygiene checks.
- After: `N` project skills created, `M` rules (each citing a real commit/PR/bug), `K/K` relative links passing `scripts/check-skills.ts`, `0` secrets/private-path hits, sitting on a reviewed branch/PR awaiting explicit owner OK before any push to `main`.
- Test that fails on the old code: Unit tests for `scripts/check-skills.ts` failing on a broken relative link, missing frontmatter, or leaked `/home/` path, and passing on all new skills.
- Reviewer (different model) and findings: Opposite model family (Claude Opus 5.5 ↔ Gemini 4 Neon) audits every rule to verify it cites a real failure, confirms zero private paths/secrets, and re-runs `scripts/check-skills.ts`.

## Run log

### Owner decisions before the run (2026-12-15)

- The uncommitted table oracle in another worktree, and its findings, stay out entirely. That's a separate effort.
- Merging follows the normal flow (PR, the other model's review, Verdict, squash merge, deploy check). The owner's OK to merge each smaller slice covers this plan. Never a direct push.
- Skills live in `.agents/skills/orcanva-*`, each linked from `.claude/skills/` with a symlink, as the vendored ones are. They stay out of `skills-lock.json`.
- Questions still waiting on the owner (PNG rotation, plan 07's key length, `isAssetReferenced`) are written as open questions, not rules.
- The repo is public: the checker blocks machine names, local paths, session ids, emails, secrets and personal data, and its tests fail on a seeded leak.

### Slice 1: the checker and the first skill

**`pnpm skills:check`** ([scripts/check-skills.ts](../../scripts/check-skills.ts), rules in [lib/skills/check.ts](../../lib/skills/check.ts)) runs in CI's "Lint, typecheck, test" job. For each `.agents/skills/orcanva-*`:

- **Frontmatter:** `SKILL.md` starts with a name matching its folder (`orcanva-<words>`) and a description of when to load it. `SKILL.md` stays under 150 lines; detail goes in `references/`.
- **Links:** every relative link in every Markdown file resolves inside the repo.
- **Citations:** every top-level bullet under `## Rules` cites what taught it: a PR, a commit or a link to a file. With full history (CI now checks out with `fetch-depth: 0`), every cited commit must exist. Open questions go under their own heading.
- **Leaks:** every file is checked for:
  - local paths, emails (only `example.com` and similar pass), UUIDs, agent session addresses, IP addresses other than loopback, local service ports other than 3000, and machine hostnames (`.local`, `.lan`, `.internal`, `.ts.net`);
  - phone numbers, API keys and tokens (Stripe, OpenAI and Anthropic, GitHub, AWS, Slack, Orcanva's own `orc_` tokens), private keys, JSON web tokens, URLs with passwords and secret assignments;
  - private words (machine, tool and worktree names). These are stored as SHA-256 prefixes, so the public list doesn't publish them.
- **Symlinks:** `.claude/skills/<name>` must be a symlink to `../../.agents/skills/<name>`, stored in git as mode 120000, and read the same files as the skill. A copy, a wrong target, a plain-file blob, an uncommitted link and a link with no skill all fail. The skills must not appear in `skills-lock.json`.

**Tests that fail on a seeded leak:**

- `lib/skills/check.test.ts` (35 tests) seeds every leak kind, plus a private word through an injected list. It checks that a skill's ordinary text passes (`localhost:3000`, `PR #26`, `@tanstack/...`, `.env.local`, `user@example.com`). It also covers frontmatter, links and citations, including a paragraph after the list that mustn't count as the last rule's citation.
- `scripts/check-skills.test.ts` (9 tests) runs the script with plain Node on throwaway git repos. A clean repo and a fresh `git clone` of it pass, which shows the symlink survives a checkout. A seeded local path, a broken link, an uncited rule, a copy instead of a symlink, a wrong target, a mode-100644 blob, an uncommitted link, an orphan link and a `skills-lock.json` entry each fail.
- Token-shaped test strings are put together at runtime, so the test files hold no secret-shaped text. Every seeded value is made up.

Writing the tests caught two real bugs in the first draft. `.env.local` counted as a machine hostname. A paragraph after the rule list counted as part of the last rule, so its link passed as that rule's citation.

**The first skill: `orcanva-review-and-gates`** ([SKILL.md](../../.agents/skills/orcanva-review-and-gates/SKILL.md), [references/gates.md](../../.agents/skills/orcanva-review-and-gates/references/gates.md)):

- 20 rules on cross-model review and the Review block, tests that fail on the old code, seeded faults and measured limits, coverage floors, timing tests and benchmarks, checking build output, knip, Tailwind's scan, the pinned pnpm, "not measurable" numbers and never pushing to `main`. Each cites its PR, commit or test (from plans 03, 05, 09, 01 and 02).
- 1 open question: the Review block check isn't required until the owner sets branch protection.
- The reference file lists every gate with its local command, and how to prove a test fails on the old code, compare build output and write timing tests that hold up in CI.

`pnpm skills:check` on this branch reports 1 skill, 2 files, 20 rules, 17/17 relative links resolving and 1 cited commit that exists. With a local path and an email appended to the reference file, it lists both and exits 1.

Also passing: `pnpm lint`, `pnpm knip`, `pnpm typecheck`, `pnpm test:coverage` (136 files, 1,259 passed and 1 expected fail), `pnpm coverage:check` with a new floor for `lib/skills` (lines 98, branches 88, from 99.15% and 89.33%), `pnpm build` (every stage, 46/46 pages; the CSS file is unchanged, so the new code adds no Tailwind classes) and `pnpm build:check`.

## Result (fill in after the run)

- After value:
- Real gain vs target:
- Why the gap:
- Review findings closed:
- Follow-ups:

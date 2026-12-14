# 10. turn everything we learned into skills and push it to main

Status: planned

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

## Result (fill in after the run)

- After value:
- Real gain vs target:
- Why the gap:
- Review findings closed:
- Follow-ups:

# 03. never let the model that wrote the code review it. use a different model

Status: done (PR #10 merged; slice 2 adds the results and the round-2 fixes)

Fit: good (both Claude Opus 5.5 on Claude Hub and Gemini 4 Neon on Antigravity are available, the owner already mandates cross-model review, and 0 PRs/workflows enforce or track it yet)

## Measured baseline

- Metric:
  - PRs on `TheOrcDev/orcanva` with a recorded cross-model (Claude Opus 5.5 ↔ Gemini 4 Neon) review verdict: **0 / 7 PRs** (`0%`). (6 merged: `#1`, `#2`, `#3`, `#5`, `#6`, `#7`; 1 open: `#8 fix(mcp): export_png fonts and rotation, shadow aliases, delete_design`. 6/7 received automated `coderabbitai` comments; PR `#7` merged with 0 reviews of any kind.)
  - CI workflows enforcing tests, lint, typecheck, or review checklists on PRs: **0** (`.github/workflows/` contains only `docker.yml`).
  - Documented cross-model review protocol, PR template, or findings ledger in the repo: **0 files**.
- Value: **0 / 7 PRs** with recorded cross-model review; **0** PR CI workflows; **0** review protocol docs.
- Command or tool that produced it:
  - `gh pr list --state all --limit 50 --json number,title,state,author,reviews,mergedAt,createdAt`
  - `ls -la .github/workflows/`
- Machine and input: GitHub repo `TheOrcDev/orcanva` and local checkout at `4861ae4`.
- Date measured: 2026-12-14

## Delusional target

The prompt taken literally (100x, half, every, zero):

**Zero** code changes merged or accepted after self-review: **100%** of PRs and delusional-prompt runs reviewed by the opposite model family (**Claude Opus 5.5** reviews **Gemini 4 Neon**'s code; **Gemini 4 Neon** reviews **Claude Opus 5.5**'s code) with independent check re-execution and numbered PASS / NOT PASS findings before merge.

Where the target is real, and where it is not (one or two lines):

This target is **100% real** for this workflow because both model families are already active on Orcanva (Claude Hub + Antigravity). The only limit is external/human hotfix commits pushed directly to `main`, which GitHub branch protection (owner-configured) would need to gate.

## Likely real gain

- **Estimated:** Immediate enforcement of cross-model review on 100% of agent PRs and all subsequent delusional-prompt runs, plus catching real bugs missed by author models and automated bots (as demonstrated by PR #8 already having 2 Major + 4 Minor open findings from CodeRabbit and needing an independent opposite-model review).

## Steps

1. **Write the cross-model review protocol & checklist.** Add `.github/pull_request_template.md` and `docs/cross-model-review.md` defining:
   - Author model vs Reviewer model pairing (`Claude Opus 5.5` ↔ `Gemini 4 Neon`, never same model family or same session).
   - What the reviewer receives (exact git range/commits, plan file, proof files — never the author's prose summary).
   - Mandatory independent re-run of `pnpm lint`, `pnpm typecheck`, `pnpm test`, and plan-specific proof commands.
   - Numbered findings format (`[F1] severity: blocker|major|minor | file:line | evidence | verdict: PASS / NOT PASS`), where a finding closes only on fresh command/test evidence.
2. **Add a PR CI workflow (`.github/workflows/ci.yml`).** Run `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, and `pnpm test` on every PR and push to `main`, plus a lightweight metadata check verifying the PR body names distinct `Author model` and `Reviewer model` fields (or marks `unreviewed` explicitly if no second model ran).
3. **Add a small script/test (`scripts/check-review-meta.ts` + unit test) validating the review-block parser.** Ensure a review claiming the same author and reviewer model family fails the check, and a distinct pair passes.
4. **Pilot the protocol live on open PR #8 (and/or the sibling table-oracle diff).** Have the opposite model family independently check out PR #8's commits, re-run `lint`/`typecheck`/`test`, review without reading the author's summary, and produce numbered findings + a PASS / NOT PASS verdict to prove the workflow catches real issues.
5. **Record metrics in a review ledger.** Log findings count by severity, findings missed by the author model's own checks, and why existing tests/gates missed each one.

## Risks and guardrails

- Risk: Rubber-stamping (reviewer trusts author's claimed test output or summary), model leakage (same model family reviewing in a different thread), or overly rigid CI blocking human quick-fixes.
- Guardrail (from `references/03-different-model-reviews.md`):
  - Reviewer MUST be a different model family (**Claude Opus 5.5** ↔ **Gemini 4 Neon**), never the same session or family.
  - Give the reviewer only commits, plan, and proof files — never the author's summary.
  - The reviewer MUST re-run checks and re-measure itself.
  - Numbered findings with severity and explicit `PASS` or `NOT PASS` verdict.
  - Findings close only on fresh test/command evidence, never author say-so.
  - If a second model is ever unavailable, mark the work explicitly `unreviewed` — never self-review and call it reviewed.
- Rollback: Revert the workflow/template/doc commits; zero production application code is touched.

## Effort

**S** — Pure process, CI workflow, PR template, small validator + test, and one pilot review on an existing PR.

## Proof to show when done

- Before: `0 / 7` PRs with recorded cross-model reviews, `0` PR CI workflows, `0` review protocol docs.
- After: `.github/workflows/ci.yml` + `.github/pull_request_template.md` + `docs/cross-model-review.md` + completed numbered opposite-model pilot review report with findings count, severity breakdown, and independent re-run logs.
- Test that fails on the old code: Unit tests for the review-metadata validator (rejects same-family author/reviewer, rejects missing verdict, accepts Claude Opus 5.5 ↔ Gemini 4 Neon) plus the pilot review catching at least one real gap or verifying existing PR #8 findings independently.
- Reviewer (different model) and findings: The opposite model family reviews the CI workflow, template, and validator commits themselves before completion.

## Result (fill in after the run)

- After value: **1 / 9 PRs** with a cross-model review and a PASS verdict (`node scripts/check-review-meta.ts --audit`, run after PR #10 merged at `4fbb156`). Before, with the same command: **0 / 8**. PR workflows that run lint, typecheck and tests: **0 → 1** (`ci.yml`), plus **1** review gate (`review.yml`). Protocol docs: **0 → 1** (`docs/cross-model-review.md`), plus a PR template.
- Real gain vs target: the target was 100% of changes reviewed by the other model family. Real: every new PR now gets a check that rejects a missing review, a same-family reviewer, and a `pending` or `NOT PASS` verdict. Measured history is 1 / 9 PRs (11%), not 100%: the 8 older PRs stay unreviewed.
- Why the gap: the check is not required (no branch protection on `main`), a PR can edit `review.yml` itself (Neon F7), and direct pushes to `main` skip PRs. Closing all three needs owner settings, listed in `docs/cross-model-review.md` under "Limits".
- Pilot: PR #10 itself. PR #8 was skipped because it is not ours to review publicly. Neon's first review found 3 major and 2 minor real bugs that the author's 15 tests had passed. The re-review found 3 minor ones. Ledger: `docs/cross-model-review.md`.
- Review findings closed: round 1 (NOT PASS), 5 of 5 fixed, with 18 tests failing on `6043220`. Round 2 (PASS), F6 and F8 fixed in slice 2 with 6 tests failing on `4fbb156`. F7 is documented, not fixed, as the owner asked.
- Tests added: `lib/review/meta.test.ts` and `scripts/check-review-meta.test.ts`, 45 tests in total.
- Follow-ups: the owner may turn on branch protection with both checks required, plus `CODEOWNERS` for `.github/workflows/`, `lib/review/` and `scripts/check-review-meta.ts`.

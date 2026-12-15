# 10. turn everything we learned into skills and push it to main

Status: done (slice 1: the checker and the first skill, PR #32; slice 2: the remaining skills, PR #33; Result, this PR)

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
- Machine and input: Linux x86_64, clean checkout at `4861ae4`.
- Date measured: 2026-12-14

## Delusional target

The prompt taken literally (100x, half, every, zero):

Turn **everything** learned from Orcanva's history and the delusional-prompts runs into concise, link-checked project skills (every rule tied to the real failure that motivated it) and **push it to `main`**.

Where the target is real, and where it is not (one or two lines):

Distilling verified failures, gates, and invariants into 3–5 sharp project skills is **100% real** — and should run **last**, after the other picked plans finish so their real findings feed into it. **Autonomous pushing to `main` is NOT allowed here:** agents on this repo never push to `main`, merge, or release on their own, so execution MUST stop on a branch/PR and ask for the repo owner's explicit OK before any push to `main`.

## Likely real gain

- **Estimated:** **3–5 focused, short Orcanva skills** (e.g., `orcanva-editor-invariants`, `orcanva-collab-and-versions`, `orcanva-exports-and-media`, `orcanva-review-and-gates`) where every rule cites a real commit/bug/oracle finding, 100% of relative links resolve via script, zero secrets or private machine paths appear, and future Claude Opus 5.5 / Gemini 4 Neon sessions avoid repeating already-paid mistakes.

## Steps

1. **Wait until the user's picked delusional-prompt plans have finished and been reviewed.** Collect every verified lesson: real bug fixes (from `git log`, PR #8, the table oracle in a sibling worktree, and any bugs found in plans 04, 06, 07, 09), every empirical gate added (plan 05), and every architectural decision recorded (plan 08).
2. **Group lessons into 3–5 task-scoped project skills under `.agents/skills/` (or a location approved by the owner — note `oxlint.config.ts` ignores `**/.agents/skills`).**
   - Keep each `SKILL.md` short with a plain-English `description` saying exactly when to load it, and move detailed tables/examples into `references/`.
   - Cut any rule that cannot cite the concrete failure, commit SHA, PR, or oracle finding that created it.
3. **Write a deterministic skill checker script (`scripts/check-skills.ts` + test).** Verify automatically:
   - YAML frontmatter parses (`name`, `description` non-empty).
   - Every relative Markdown link resolves to an existing file.
   - Zero secrets, tokens, emails, private home-directory paths, machine hostnames, or personal data appear anywhere in the skills.
4. **Run the skill checker, `pnpm lint`, `pnpm typecheck`, and `pnpm test`.** Record exact skill count, rule count, and links checked.
5. **STOP before pushing to `main` — require explicit owner OK.**
   - Do **NOT** push directly to `main`, merge, or release autonomously.
   - Open a PR (or leave on the feature branch for review) after opposite-model review, show the owner the skill summary and verification counts, and **explicitly ask for the owner's OK** before any push to `main` or merge.

## Risks and guardrails

- Risk: Writing generic advice ("write clean code") with no real failure story; accidentally leaking local home-directory paths, machine names, or internal session IDs into committed skills; violating repo policy by pushing directly to `main` without explicit owner approval.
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
- Test that fails on the old code: Unit tests for `scripts/check-skills.ts` failing on a broken relative link, missing frontmatter, or a leaked home-directory path, and passing on all new skills.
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
  - local paths, emails (only `example.com` and similar pass), UUIDs, agent session addresses, private-network IP addresses, local service ports other than 3000, kernel release strings, and machine hostnames (`.local`, `.lan`, `.internal`, `.ts.net`);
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

### Slice 1 review: Gemini 4 Neon, PASS with 6 minor findings

Neon found no plaintext leak in the commit, the diff, the fixtures or the PR body, found all 20 rules accurate, and passed the run on a fresh clone. Each fix below has a test that fails on the slice's first commit (`cceb1e8`): 15 tests in all.

- **F1, emails:** pinned versions (`pnpm@11.28.9`, `knip@5.88.1`) counted as email addresses. The last label of the domain must now be letters.
- **F2, private words:** the comment now says the SHA-256 list is unsalted, so a short word or an 8-hex id can be recovered by trying candidates offline. It only keeps the words out of a grep, and it never holds a person's name or a secret.
- **F3, ports:** `0.0.0.0:<port>`, `[::1]:<port>` and `[::]:<port>` slipped through. Any address with a port now fails, except the app's own port 3000.
- **F4, citations:** a hash in a code block counted as a cited commit, so a fenced `deadbeef` would fail as a missing commit. Hashes are now read only outside code blocks. A web link or an `#anchor` no longer counts as a citation; only a PR, a commit or a link into the repo does.
- **F5, Windows:** `readlink` gives back backslashes on Windows, so a good link failed the target check. The target is now read with `/` separators.
- **F6, the skill:** the open question is phrased as a question. Rule 3 cites PR #14 too, which added the 16th test.

**Private details already merged into plans/ and docs/.** Neon and the coordinator found them on `main`: a sibling worktree's absolute path (14 lines in the README and plans 07, 09 and 10), 3 more home-directory paths that plan 10 quoted as examples, the worker machine's name (6 lines in plans 08 and 10 and decision 0001), the agent tool's name (4 lines in plan 08 and decision 0001 with its round 1 record), and the kernel release string (10 lines, in the README and 9 plans). They're rewritten as neutral wording ("a sibling worktree", "the worker machine", "Linux x86_64"). Git history is left as it is; rewriting it would be destructive and is the owner's call.

So they can't come back, `pnpm skills:check` now runs the leak scan over every file in `plans/` and `docs/` too (19 files). On those folders as merged, it reports 55 problems (19 local paths, 26 private names, 10 kernel strings); after the rewrite it reports 0. To scan prose, two patterns changed:

- IPv4 addresses fail only in private ranges (10/8, 172.16/12, 192.168/16, the 100.64/10 range that mesh VPNs use, and 169.254/16), or with a port. Plan 04 quotes spec clauses such as 7.3.8.1 and 11.3.4.5, which are valid public addresses. A public address without a port now passes.
- A new pattern catches kernel release strings, the version and distro tag that `uname -r` prints.

After the fixes, `pnpm skills:check` reports 1 skill, 2 files, 20 rules, 17/17 relative links resolving, 1 cited commit that exists and 19 files in `plans/` and `docs/` scanned. The checker has 56 tests (46 and 10). The full run is 1,271 passed and 1 expected fail, and `lib/skills` coverage is 99.2% of lines and 89.04% of branches, above its floors. `pnpm lint`, `pnpm knip`, `pnpm typecheck`, `pnpm build` (every stage, 46/46 pages, CSS file unchanged) and `pnpm build:check` pass.

### Slice 2: the remaining skills

Three more skills, each rule citing the PR, commit or test that taught it, and each owner question written as an open question:

| Skill | Rules | Open questions | From |
| --- | --: | --: | --- |
| [orcanva-editor-invariants](../../.agents/skills/orcanva-editor-invariants/SKILL.md) | 13 | 2 | Plan 07 (z-order keys, page ids, SQL sorts, page actions, versions, the seeded generator), plan 01 (magic resize) |
| [orcanva-exports-and-media](../../.agents/skills/orcanva-exports-and-media/SKILL.md) | 15 | 3 | Plan 04 (PDF, ZIP, metadata removal), plan 01 (CRC-32), plan 08 (`export_png`, decision 0001) |
| [orcanva-memory-and-caches](../../.agents/skills/orcanva-memory-and-caches/SKILL.md) | 10 | 2 | Plan 06 (cache bounds, the LRU, image pins, soaks, listeners) |

The open questions are the ones the owner holds. Each starts with its question, as Neon's review of PR #32 asked (F6):

- Plan 07's key length (rule 8).
- PNG orientation.
- Decision 0001 (server PNG rendering).
- The idle AI model.
- What needs a live Postgres or a signed-in browser.

`isAssetReferenced` stays in plan 02's Result: no skill rule depends on it. The tables code and its oracle are left out, as the owner asked.

Every claim was checked against its ledger before it went in. Three first-draft sentences said more than the ledgers do and were corrected:

- The number of seeded breaks PR #15's tests missed (6, not 5).
- How the JFIF thumbnail is now handled (the header stays, with a 0×0 thumbnail).
- How many seeded faults slipped past the first metadata gate.

The first draft of this slice found that the PDF spec's "7.3.8.1" had the shape of an IP address. Slice 1's review fixes already let a public address without a port pass, so it needed no checker change; the skill says "clause 7.3.8.1".

### Slice 2 review: Gemini 4 Neon, NOT PASS with 1 blocker and 2 minor findings

Neon found the leak scan clean, checked more than 15 rules against their citations, and found no table-oracle content.

- **Blocker, a cited commit that isn't on `main`:** the exports skill cited `6bb3c09` for the JPEG frame-header fix. That's a commit from PR #20's branch (a docs commit, not the fix), and the squash merge left it out of `main`. CI failed with "Cites commit 6bb3c09, which doesn't exist". Locally it passed, because a worktree shares its `.git` with the main checkout, and that store still held the commit. The rule now cites the PR #20 review's F1 and the two tests in [pdf.test.ts](../../lib/export/pdf.test.ts) that guard it.
  - The checker now asks `git merge-base --is-ancestor` whether each cited commit is in `origin/main`'s history (or `HEAD`'s, in a repo without `origin/main`). A commit that only sits in `.git` fails locally too, and so does a PR's own commit, which a squash merge drops.
  - The summary line said "2 cited commits exist" while one failed. It now counts only the commits that pass: "1/2 cited commits are in origin/main".
  - 3 new script tests: a commit in main's history passes, a commit object on no branch fails, and a feature branch's own commit fails against `origin/main`. All 3 fail on the script as merged in PR #32: the first on the summary wording, the other two because the old check passed them.
  - Audit: the 4 skills cited 2 commits. `5e8cd88` is on `main`; `6bb3c09` was the only one that wasn't.
- **Internal question numbers:** the coordinator's own numbers for two owner questions (key length and PNG orientation) mean nothing to a reader. They're gone from both skills, from plan 07 and from these notes, and no `Q` plus a number is left in `plans/`, `docs/` or the skills. The name of the agent setup in plans 03 and 08 and the plans README is now just "Claude".
- **A raw U+E000 character** in the editor skill is now written `"\uE000"`, as plan 07 writes it.

`pnpm skills:check` on this branch reports 4 skills, 5 files, 58 rules, 41/41 relative links resolving, 1 cited commit in `origin/main`'s history and 19 files in `plans/` and `docs/` scanned for leaks.

## Result

```
Prompt: turn everything we learned into skills and push it to main
Baseline: 0 Orcanva skills (2 vendored: shadcn, ultracite), 0 skill checks, a 48 KB prose DEVELOPMENT.md; plans/ and docs/ on main named a sibling worktree's path, the worker machine, the agent tool and the kernel release, with nothing to catch it
After: 4 skills (5 files, 167 lines), 58 rules each citing the PR, commit or test that taught it, 8 open questions for the owner, 41/41 relative links resolving; pnpm skills:check in CI (59 tests; lib/skills 99.2% lines, 89.04% branches); plans/ and docs/ leak-scanned, 55 problems on main reworded to 0; merged in 2 PRs through review, never pushed directly
Target: every lesson in link-checked skills, pushed to main. Real gain: the lessons from the 9 runs (PRs #10 to #30) are in 4 skills; the history before the runs, DEVELOPMENT.md and the table oracle are not
Why the gap: a rule needs a verified failure to cite, and the runs produced those; the older history is covered only where plan 09 turned a fix into a test, DEVELOPMENT.md wasn't distilled, and the owner kept the table oracle out
Reviewed by: Gemini 4 Neon, findings closed: 9 (PR #32: 6 minor; PR #33: 1 blocker and 2 minor, then PASS with none)
Tests added: lib/skills/check.test.ts (46) and scripts/check-skills.test.ts (13); fail on old code: yes (the checker did not exist; the review fixes fail 15 tests on cceb1e8 and 3 on fd1fd84)
```

- After value:
  - Skills: `orcanva-review-and-gates` (20 rules, 1 open question), `orcanva-editor-invariants` (13, 2), `orcanva-exports-and-media` (15, 3) and `orcanva-memory-and-caches` (10, 2). Each lives in `.agents/skills/` and is linked from `.claude/skills/` with a symlink git stores as one. They stay out of `skills-lock.json`.
  - Citations: 56 of the 58 rules cite a PR, 31 link to a file in the repo (most often the test that guards the rule), and 1 cites a commit (`5e8cd88`, on `main`). Some cite more than one. 19 PRs are cited, from #10 to #30.
  - The checker: `pnpm skills:check` runs in CI with full history. It checks frontmatter, length, relative links, a citation on every rule, that each cited commit is in `origin/main`'s history, the symlinks, and leaks in every skill file and every file in `plans/` and `docs/`. The leak patterns cover local paths, emails, UUIDs, agent session addresses, private-network IPs, ports other than 3000, kernel release strings, hostnames, phone numbers, keys and tokens, private keys, JWTs, URLs with passwords and secret assignments. A list of private machine, tool and worktree names is kept as unsalted hashes, which only hides those words from a grep.
  - Leaks: the skills had none at any review. `plans/` and `docs/` on `main` had 55 problems on 34 lines in 12 files (19 local paths, 26 private names, 10 kernel strings), reworded in PR #32. PR #33 also removed the coordinator's own question numbers (2 skills, plan 07) and our agent setup's name (6 lines in 3 plans). Git history still holds the old text; rewriting it is the owner's call.
- Real gain vs target: the target was everything we learned. Real: the lessons the 9 runs verified, in 4 skills with 58 cited rules, from 0. "Push it to main" happened through 2 reviewed, squash-merged PRs, as the owner approved, never a direct push.
- Why the gap: a rule needs a failure it can cite. The runs left those: PRs, reviews, tests that fail on the old code. The 35 fixes from before the runs are in the skills only where plan 09 proved one with a test (`5e8cd88`, and PRs #12 to #14). `DEVELOPMENT.md` (48 KB) is not distilled, and the plan's "collab and versions" skill wasn't written: the runs covered versions only as part of plan 07's rules, which are in the editor skill. The table oracle stays out, as the owner decided.
- Review findings closed:
  - PR #32 PASS with 6 minor: emails that were pinned versions; the hash list's limits documented; ports on `0.0.0.0` and `[::1]`; fenced hashes and web links as citations; Windows link targets; an open question that wasn't a question. Plus the coordinator's report of private details on `main`, fixed in the same PR.
  - PR #33 NOT PASS with 1 blocker and 2 minor: a cited commit only a PR branch had, which passed locally because this worktree shares its `.git` store (the check now asks whether the commit is in main's history); internal question numbers; a raw U+E000 character. The re-review passed with none.
- Bugs the checker's own tests caught while it was written: 3. `.env.local` read as a hostname, a paragraph after the rules counted as the last rule's citation, and a spec clause number (7.3.8.1) read as an IP address.
- Follow-ups:
  - The 8 open questions are the owner's: whether `main` requires the Review block check; plan 07's key length; rules 12 and 22 against a live Postgres; PNG orientation; decision 0001; the YouTube and text layouts with no reference; the live browser heap; the idle AI model.
  - Distill `DEVELOPMENT.md`, and the fixes plan 09 skipped, once each has a failure to cite.
  - A cited-commit error points at line 1 of its file, not the citation's line.

# Cross-model review

The model that wrote a change never reviews it. A model reviewing its own code looks for what it already expected; a model from a different family has different blind spots and finds different bugs.

## Who reviews whom

- Claude (Opus, Sonnet, Haiku, Fable) writes, so Gemini (Neon, Carbon, Hydrogen) reviews. Gemini writes, so Claude reviews.
- A second session of the same family is not a review. Opus on Opus, or Neon on Carbon, does not count.
- A human-written change may be reviewed by any model. A human may review any model's change.
- One human may review another. Name both, like `human (Alice)` and `human (Bob)`, so it is clear they are different people. Names are compared ignoring `@`, case and repeated spaces, so `human (@alice)` and `human (Alice)` are the same person.
- When no second model is available, write `Reviewer model: unreviewed` and say why. Never review your own work and call it reviewed.

## What the reviewer gets

- The commits or the PR diff (`gh pr diff <n>`, `gh pr checkout <n>`).
- The plan or issue the change is for, and any proof files.
- Not the author's summary of how well it went.

## What the reviewer does

1. Checks out the branch and re-runs the checks: `pnpm lint`, `pnpm typecheck`, `pnpm test`, plus any measurement the PR claims. The reviewer does not trust the author's numbers.
2. Reads the diff against the plan, looking for bugs, missed cases and broken rules from `AGENTS.md`.
3. Answers with numbered findings and one verdict:

```
[F1] major | lib/foo.ts:42 | <what is wrong> | evidence: <command, output or test>
[F2] minor | ...
Re-ran: pnpm lint (pass), pnpm typecheck (pass), pnpm test (995 passed)
Verdict: PASS | NOT PASS
```

Severity is `blocker`, `major` or `minor`. Any open blocker or major means NOT PASS.

## Closing findings

- The author fixes the findings they agree with and says why for any they reject.
- A finding closes only on fresh evidence: a new run, a new test, or a reviewer's re-check. Never on the author's say-so.
- When the verdict is PASS, the author sets `Verdict: PASS` in the PR body.

## The Review block

Every PR body ends with a `## Review` section (the PR template has it):

```
## Review

- Author model: Claude Opus 5.5
- Reviewer model: Gemini 4 Neon
- Verdict: pending
```

- Name one model per line. Notes may follow in parentheses, nested or several, and never count as the model: `Reviewer model: unreviewed (no second model this week)`, `Verdict: PASS (fixed F1 (code blocks)) (round 2)`. Unbalanced parentheses, or text after a note, make the value invalid.
- The verdict is exactly `PASS`, `NOT PASS` or `pending`, plus an optional note in parentheses. Code or emphasis around it (`` `PASS` ``, `**PASS**`) is fine; anything else is rejected.
- Only the lines under the `## Review` heading count, up to the next heading. Lines in code blocks and HTML comments never count, so a PR can quote the format without tripping the check. Code blocks follow CommonMark: a line starting with ` ```code``` ` is an inline span, a fence closes only on a line of backticks or tildes alone, and `<!--` inside a code block is plain text. A comment that spans lines starts with `<!--` at the start of a line; mid-line, only a complete `<!-- ... -->` is a comment, and a lone `<!--` is text. One `## Review` section per PR.

The `Cross-model review` workflow (`.github/workflows/review.yml`) runs `scripts/check-review-meta.ts` on the body. It fails when the section or a line is missing, a model name is unknown or ambiguous, both models are from the same family (or two unnamed humans), or the verdict is `pending` or `NOT PASS`. It passes on `PASS`, and on an honest `unreviewed` with a warning. It re-runs when the body is edited or a draft is marked ready. It runs the checker from the base branch with plain Node, so a PR cannot change the checker to pass itself. The parser is `lib/review/meta.ts`; run it locally with `pnpm review:check` (reads `PR_BODY`).

`pnpm review:audit` lists every PR and counts how many carry a cross-model review with a PASS verdict.

### Limits: what the check cannot stop

GitHub runs a `pull_request` workflow from the PR's own copy of the workflow file. So a PR that edits `.github/workflows/review.yml` can change which checker runs, or skip it, and pass itself. Running the base branch's checker does not prevent that. The check is advisory today: `main` has no branch protection, so a red check does not block a merge, and a direct push to `main` skips PRs entirely. The parser also reads a few rare markdown forms differently from how GitHub renders them, such as several HTML comments chained on one line or tab-indented code; that is accepted because the check confirms that a review was claimed, not that it happened.

If this check ever becomes required, it needs all three of these owner settings:

- Branch protection on `main` with "Review block" and "Lint, typecheck, test" as required checks, and no direct pushes.
- A `CODEOWNERS` entry that makes the owner review any change to `.github/workflows/`, `lib/review/` and `scripts/check-review-meta.ts`.
- "Require review from Code Owners" turned on, so a PR that edits the gate cannot merge on the gate's own say-so.

## Review ledger

One row per review. Count findings by severity, how many were real, how many the author's own checks missed, and why a test or gate missed them.

| PR | Author | Reviewer | Findings (blocker/major/minor) | Real | Missed by author checks | Why the gates missed it | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| #10 round 1 | Claude Opus 5.5 | Gemini 4 Neon | 0 / 3 / 2 | 5 of 5 | 5 of 5 | The author's 15 tests covered only inputs the author thought of: no quoted examples, notes, model slugs or human pairs. Workflow hardening (self-bypass, install, pins) is not unit-tested at all. | NOT PASS |
| #10 round 2 | Claude Opus 5.5 | Gemini 4 Neon | 0 / 0 / 3 | 3 of 3 | 3 of 3 | CommonMark edge cases (inline spans, fence info strings, comments inside fences) and nested notes were not in the author's tests. F7 is a GitHub limit, not a parser bug: documented above, not fixed. | PASS |
| #11 | Claude Opus 5.5 | Gemini 4 Neon | 0 / 0 / 3 | 3 of 3 | 3 of 3 | Rare markdown forms (chained HTML comments, an unbalanced "(" on a model line, tab-indented headings, the same human with extra notes). The owner chose not to chase them: the check confirms a review was claimed, not that it happened. Listed under Limits. | PASS |
| #12 | Claude Opus 5.5 | Gemini 4 Neon | 0 / 0 / 3 | 3 of 3 | 3 of 3 | Neon re-ran the fail-on-parent and pass-on-fix runs itself. The tests were looser than they could be: the auth mock ignored `publicRoutes`, `config.matcher` was untested, the redirect's captured `path` and `has` were unchecked, and env stubs were not restored. Tightened in the next PR. | PASS |
| #13 | Claude Opus 5.5 | Gemini 4 Neon | 0 / 0 / 5 | 5 of 5 | 5 of 5 | The migration replay used filename order, missed `IF NOT EXISTS`, only looked at index creations with WHERE, and did not check when the predicate's value was added. The matcher was compiled with "u", unlike Next. Seeded faults showed the old test missing two of them and raising two false alarms. Fixed in the next PR. | PASS |

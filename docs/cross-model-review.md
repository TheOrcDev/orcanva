# Cross-model review

The model that wrote a change never reviews it. A model reviewing its own code looks for what it already expected; a model from a different family has different blind spots and finds different bugs.

## Who reviews whom

- Claude (Opus, Sonnet, Haiku, Fable) writes, so Gemini (Neon, Carbon, Hydrogen) reviews. Gemini writes, so Claude reviews.
- A second session of the same family is not a review. Opus on Opus, or Neon on Carbon, does not count.
- A human-written change may be reviewed by any model. A human may review any model's change.
- One human may review another. Name both, like `human (Alice)` and `human (Bob)`, so it is clear they are different people.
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

- Name one model per line. A note may follow in parentheses and never counts as the model: `Reviewer model: unreviewed (no second model this week)`, `Verdict: PASS (3 findings closed)`.
- The verdict is exactly `PASS`, `NOT PASS` or `pending`, plus an optional note in parentheses. Code or emphasis around it (`` `PASS` ``, `**PASS**`) is fine; anything else is rejected.
- Only the lines under the `## Review` heading count, up to the next heading. Lines in code blocks and HTML comments never count, so a PR can quote the format without tripping the check. One `## Review` section per PR.

The `Cross-model review` workflow (`.github/workflows/review.yml`) runs `scripts/check-review-meta.ts` on the body. It fails when the section or a line is missing, a model name is unknown or ambiguous, both models are from the same family (or two unnamed humans), or the verdict is `pending` or `NOT PASS`. It passes on `PASS`, and on an honest `unreviewed` with a warning. It re-runs when the body is edited or a draft is marked ready. It runs the checker from the base branch with plain Node, so a PR cannot change the checker to pass itself. The parser is `lib/review/meta.ts`; run it locally with `pnpm review:check` (reads `PR_BODY`).

`pnpm review:audit` lists every PR and counts how many carry a cross-model review with a PASS verdict.

## Review ledger

One row per review. Count findings by severity, how many were real, how many the author's own checks missed, and why a test or gate missed them.

| PR | Author | Reviewer | Findings (blocker/major/minor) | Real | Missed by author checks | Why the gates missed it | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
